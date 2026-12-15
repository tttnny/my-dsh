import { readFileSync } from 'node:fs'

import { REASONING_FALLBACKS } from './config.js'
import {
  closeStream,
  isJsonRequest,
  openStream,
  ownerRejection,
  readJsonBody,
  respondJson,
  sendEvent,
  timedSignal,
  withWebServices,
} from './transport.js'

export const ENHANCE_ENDPOINT = '/enhance-prompt/v1'

const MAX_INPUT_CHARS = 20_000
const MAX_REPAIR_ATTEMPTS = 1
const INPUT_PLACEHOLDER = '{input}'
const OPEN_TAG = '<rewritten_prompt>'
const CLOSE_TAG = '</rewritten_prompt>'
const PREFIX_COMPAT_NOTE = [
  'The messages above are the conversation and tool history provided ONLY as read-only background context (e.g., to understand referenced files, symbols, or prior decisions).',
  'Do NOT continue the conversation, do NOT answer the messages above, and do NOT call any tools.',
].join('\n')
const QUOTE_EDGE = /^["'\u201C\u201D\u2018\u2019]|["'\u201C\u201D\u2018\u2019]$/g
const ERROR_STATUS = {
  'no-model': 409,
  'too-short': 400,
  'too-long': 413,
  'rate-limit': 429,
  unauthorized: 401,
  timeout: 504,
  network: 502,
  server: 502,
  truncated: 502,
  empty: 502,
  cancelled: 499,
  default: 500,
}

const SYSTEM_TEMPLATE = readFileSync(
  new URL('../templates/enhance-prompt-system.txt', import.meta.url),
  'utf8',
)
const USER_TEMPLATE = readFileSync(
  new URL('../templates/enhance-prompt-user.txt', import.meta.url),
  'utf8',
)

export function registerEnhance(ctx, state) {
  withWebServices(ctx, (scope) => {
    scope.effect(() => scope.webServer.register({
      kind: 'exact',
      path: ENHANCE_ENDPOINT,
      handler: (request, response) => serveEnhance(ctx, scope, state, request, response),
    }))
  })
}

export function disposeEnhance(state) {
  for (const controller of state.enhanceInflight.values()) controller.abort(new Error('disposed'))
  state.enhanceInflight.clear()
}

async function serveEnhance(ctx, requestCtx, state, request, response) {
  const options = state.options.enhance
  const rejection = ownerRejection(requestCtx, request)
  if (rejection !== undefined) {
    respondJson(response, rejection.status, { reason: rejection.error })
    return
  }
  if (request.method !== 'POST') {
    respondJson(response, 405, { reason: 'method-not-allowed' })
    return
  }
  if (!isJsonRequest(request)) {
    respondJson(response, 415, { reason: 'unsupported-media-type' })
    return
  }

  const body = await readJsonBody(request).catch(() => null)
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    respondJson(response, 400, { reason: 'invalid-body' })
    return
  }
  if (typeof body.text !== 'string') {
    respondJson(response, 400, { reason: 'invalid-body' })
    return
  }

  const text = body.text.trim()
  if (text.length < options.minTextLength) {
    respondJson(response, 400, { reason: 'too-short' })
    return
  }
  if (text.length > MAX_INPUT_CHARS) {
    respondJson(response, 413, { reason: 'too-long' })
    return
  }

  const sessionId = typeof body.sessionId === 'string' ? body.sessionId : ''
  if (sessionId.length > 200) {
    respondJson(response, 400, { reason: 'invalid-body' })
    return
  }

  const route = resolveRoute(ctx, sessionId, options)
  if (route === undefined) {
    respondJson(response, 409, { reason: 'no-model' })
    return
  }

  const key = sessionId === '' ? `request:${requestId()}` : sessionId
  const controller = new AbortController()
  const previous = state.enhanceInflight.get(key)
  if (previous !== undefined) previous.abort(new Error('superseded'))
  state.enhanceInflight.set(key, controller)

  const onClose = () => {
    if (!response.writableEnded) controller.abort(new Error('client-closed'))
  }
  response.on('close', onClose)

  const deadline = timedSignal(controller.signal, options.timeoutMs)
  let opened = false

  try {
    const session = sessionId === '' ? undefined : ctx.sessions.get(sessionId)
    let built = buildEnhanceRequest(session, text)
    let bestText = ''

    for (let attempt = 0; attempt <= MAX_REPAIR_ATTEMPTS; attempt += 1) {
      const callConfig = resolveCallConfig(session, route, options, built.usesPrefix)
      let call
      try {
        call = await ctx.llm.prepareCall(
          callConfig,
          deadline.signal,
          (controls, model) => {
            const effort = selectEffort(model, options.reasoningEffort, controls.reasoningEffort)
            return effort === undefined ? controls : { ...controls, reasoningEffort: effort }
          },
        )
      } catch (error) {
        if (response.destroyed) return
        const code = errorCode(error, deadline, controller)
        if (opened) sendEvent(response, { type: 'error', code })
        else respondJson(response, statusOf(code), { reason: code })
        return
      }

      if (response.destroyed) return
      if (!opened) {
        openStream(response)
        opened = true
      } else {
        sendEvent(response, { type: 'reset' })
      }

      const streamFilter = createRewrittenPromptStreamFilter()
      let answer = ''
      let finish

      const streamRequest = {
        ...call.config,
        messages: built.messages,
        ...built.system === undefined ? {} : { system: built.system },
        ...built.tools === undefined ? {} : { tools: built.tools },
        ...built.toolHistory === undefined ? {} : { toolHistory: built.toolHistory },
        ...built.sessionId === undefined ? {} : { sessionId: built.sessionId },
        signal: deadline.signal,
      }

      try {
        for await (const chunk of call.stream(streamRequest)) {
          if (deadline.signal.aborted) break
          if (chunk.type === 'text-delta') {
            answer += chunk.text
            const visible = streamFilter.push(chunk.text)
            if (visible !== '') sendEvent(response, { type: 'delta', text: visible })
          } else if (chunk.type === 'finish') {
            finish = chunk.reason
          }
        }
      } catch (error) {
        if (!response.destroyed) sendEvent(response, { type: 'error', code: errorCode(error, deadline, controller) })
        return
      }

      if (response.destroyed) return
      if (deadline.signal.aborted) {
        sendEvent(response, { type: 'error', code: errorCode(undefined, deadline, controller) })
        return
      }
      if (finish === undefined) {
        sendEvent(response, { type: 'error', code: 'default' })
        return
      }
      if (finish.kind === 'max-tokens') {
        sendEvent(response, { type: 'error', code: 'truncated' })
        return
      }
      if (finish.kind === 'aborted') {
        const code = errorCode(finish.failure, deadline, controller)
        sendEvent(response, { type: 'error', code: code === 'default' ? 'cancelled' : code })
        return
      }
      if (finish.kind === 'error') {
        sendEvent(response, { type: 'error', code: errorCode(finish.failure, deadline, controller) })
        return
      }
      if (finish.kind === 'tool-calls' && built.usesPrefix && attempt < MAX_REPAIR_ATTEMPTS) {
        built = buildEnhanceRequest(undefined, text)
        continue
      }
      if (finish.kind !== 'stop') {
        sendEvent(response, { type: 'error', code: 'default' })
        return
      }

      const tail = streamFilter.flush()
      if (tail !== '') sendEvent(response, { type: 'delta', text: tail })

      const check = validateAndRepairOutput(answer, text)
      if (check.text !== '') bestText = check.text
      if (check.ok || attempt === MAX_REPAIR_ATTEMPTS) break

      built.messages.push(
        { role: 'assistant', content: [{ type: 'text', text: answer }] },
        { role: 'user', content: [{ type: 'text', text: buildRepairPrompt(check.errors, { forbidTools: built.usesPrefix }) }] },
      )
    }

    if (bestText === '') {
      sendEvent(response, { type: 'error', code: 'empty' })
      return
    }
    sendEvent(response, { type: 'done', text: bestText })
  } finally {
    deadline.dispose()
    response.off('close', onClose)
    if (state.enhanceInflight.get(key) === controller) state.enhanceInflight.delete(key)
    if (opened) closeStream(response)
  }
}

let requestSequence = 0

function requestId() {
  requestSequence += 1
  return requestSequence
}

export function buildUserPrompt(text) {
  return USER_TEMPLATE.split(INPUT_PLACEHOLDER).join(text)
}

export function buildPrefixedEnhancePrompt(text) {
  return `<system-reminder>\n${PREFIX_COMPAT_NOTE}\n\n${SYSTEM_TEMPLATE}\n\n${buildUserPrompt(text)}\n</system-reminder>`
}

function hasPendingToolCall(message) {
  if (message === null || typeof message !== 'object' || message.role !== 'assistant') return false
  const blocks = Array.isArray(message.content) ? message.content : []
  return blocks.some((block) => block !== null && typeof block === 'object' && block.type === 'tool-call')
}

export function buildEnhanceRequest(session, text) {
  const derived = typeof session?.deriveMessages === 'function' ? session.deriveMessages() : undefined
  if (Array.isArray(derived) && derived.length > 0 && !hasPendingToolCall(derived[derived.length - 1])) {
    const header = typeof session.requestHeader === 'function' ? session.requestHeader() : undefined
    const tools = Array.isArray(header?.tools) && header.tools.length > 0 ? header.tools : undefined
    const toolHistory = typeof session.toolHistory === 'function' ? session.toolHistory() : undefined
    const instruction = {
      role: 'user',
      content: [{ type: 'text', text: buildPrefixedEnhancePrompt(text) }],
    }
    return {
      usesPrefix: true,
      messages: [...derived, instruction],
      system: undefined,
      tools,
      toolHistory,
      sessionId: session.id,
    }
  }

  return {
    usesPrefix: false,
    messages: [{ role: 'user', content: [{ type: 'text', text: buildUserPrompt(text) }] }],
    system: SYSTEM_TEMPLATE,
    tools: undefined,
    toolHistory: undefined,
    sessionId: undefined,
  }
}

export function resolveCallConfig(session, route, options, usesPrefix) {
  if (!usesPrefix || typeof session?.requestHeader !== 'function') {
    return { provider: route.provider, model: route.model, maxTokens: options.maxOutputTokens }
  }
  const header = session.requestHeader()
  const followsSession = header?.config?.provider === route.provider && header?.config?.model === route.model
  if (!followsSession) {
    return { provider: route.provider, model: route.model, maxTokens: options.maxOutputTokens }
  }
  const config = { provider: route.provider, model: route.model }
  if (typeof header.config.reasoningEffort === 'string' && header.config.reasoningEffort !== '') {
    config.reasoningEffort = header.config.reasoningEffort
  }
  if (Number.isInteger(header.config.maxTokens)) config.maxTokens = header.config.maxTokens
  if (typeof header.config.temperature === 'number') config.temperature = header.config.temperature
  return config
}

export function extractRewrittenPrompt(text) {
  const openIndex = text.indexOf(OPEN_TAG)
  if (openIndex === -1) return text
  const contentStart = openIndex + OPEN_TAG.length
  const closeIndex = text.lastIndexOf(CLOSE_TAG)
  if (closeIndex !== -1 && closeIndex >= contentStart) {
    return text.slice(contentStart, closeIndex)
  }
  return text.slice(contentStart)
}

export function createRewrittenPromptStreamFilter() {
  let mode = 'seeking'
  let pending = ''

  const drainStreaming = () => {
    const closeIndex = pending.indexOf(CLOSE_TAG)
    if (closeIndex !== -1) {
      const out = pending.slice(0, closeIndex)
      pending = ''
      mode = 'closed'
      return out
    }
    const safeLen = pending.length - (CLOSE_TAG.length - 1)
    if (safeLen <= 0) return ''
    const out = pending.slice(0, safeLen)
    pending = pending.slice(safeLen)
    return out
  }

  return {
    push(chunk) {
      if (chunk === '' || mode === 'closed') return ''
      if (mode === 'passthrough') return chunk
      pending += chunk
      if (mode === 'seeking') {
        const openIndex = pending.indexOf(OPEN_TAG)
        if (openIndex !== -1) {
          pending = pending.slice(openIndex + OPEN_TAG.length)
          mode = 'streaming'
          return drainStreaming()
        }
        const trimmed = pending.trimStart()
        if (trimmed === '') return ''
        if (OPEN_TAG.startsWith(trimmed)) return ''
        const out = pending
        pending = ''
        mode = 'passthrough'
        return out
      }
      return drainStreaming()
    },
    flush() {
      if (mode === 'closed' || pending === '') return ''
      const out = mode === 'streaming'
        ? (pending.includes(CLOSE_TAG) ? pending.slice(0, pending.indexOf(CLOSE_TAG)) : pending)
        : pending
      pending = ''
      mode = 'closed'
      return out
    },
  }
}

export function finalizeText(text) {
  return extractRewrittenPrompt(text).trim().replace(QUOTE_EDGE, '')
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function extractPreservedTokens(source) {
  const tokens = []
  const seen = new Set()
  const add = (token) => {
    if (!token || seen.has(token)) return
    seen.add(token)
    tokens.push(token)
  }

  const trimmed = source.trim()
  const leadingSlash = trimmed.match(/^(\/[^\s/]+)/)
  if (leadingSlash) add(leadingSlash[1])

  const atRefPattern = /(?:^|\s)(@[^\s，。；：、！？,;:!?'"`()[\]{}]+)/g
  for (const match of trimmed.matchAll(atRefPattern)) {
    add(match[1].replace(/\.+$/, ''))
  }
  return tokens
}

export function repairPreservedTokensLocally(text, tokens) {
  let next = text
  for (const token of tokens) {
    const escaped = escapeRegExp(token)
    next = next.replace(new RegExp('`' + escaped + '`', 'g'), token)
    next = next.replace(new RegExp(`(${escaped})([，。；：、！？,;:!?]|\\.(?!\\w))`, 'g'), '$1 $2')
  }
  return { text: next, changed: next !== text }
}

export function validateAndRepairOutput(raw, source) {
  const openIndex = raw.indexOf(OPEN_TAG)
  const closeIndex = openIndex === -1 ? -1 : raw.lastIndexOf(CLOSE_TAG)
  const hasCompleteTags = openIndex !== -1 && closeIndex !== -1 && closeIndex >= openIndex + OPEN_TAG.length

  const baseText = finalizeText(raw)
  const tokens = extractPreservedTokens(source)
  const repaired = repairPreservedTokensLocally(baseText, tokens)
  const text = repaired.text

  const errors = []
  if (!hasCompleteTags) {
    errors.push(
      openIndex === -1
        ? `Missing ${OPEN_TAG}...${CLOSE_TAG} wrapper tags.`
        : `Missing closing ${CLOSE_TAG} tag.`,
    )
  }
  if (text === '') {
    errors.push('Rewritten prompt is empty.')
  }
  if (/<\/?(?:rewritten_prompt|user_draft)>/i.test(text)) {
    errors.push('Output still contains leaked wrapper tags (<rewritten_prompt> or <user_draft>).')
  }
  const missingTokens = tokens.filter((token) => !text.includes(token))
  if (missingTokens.length > 0) {
    errors.push(
      `Missing required verbatim token(s): ${missingTokens.join(', ')}. Copy each token character-for-character without shortening or dropping prefixes/slashes.`,
    )
  }

  return {
    ok: errors.length === 0,
    text,
    repairedLocally: repaired.changed,
    errors,
  }
}

export function buildRepairPrompt(errors, options = {}) {
  const toolGuard = options.forbidTools ? ' Do NOT call any tools.' : ''
  return [
    'Your previous output failed validation:',
    ...errors.map((err, index) => `${index + 1}. ${err}`),
    `Please retry and output ONLY a valid ${OPEN_TAG}...${CLOSE_TAG} block that fixes all issues above, strictly in the original draft's language.${toolGuard}`,
  ].join('\n')
}

function resolveRoute(ctx, sessionId, options) {
  if (options.provider !== '' && options.model !== '') {
    return { provider: options.provider, model: options.model }
  }
  if (sessionId !== '') {
    const route = ctx.sessions.get(sessionId)?.requestHeader?.()?.config
    if (isRoute(route)) return { provider: route.provider, model: route.model }
  }
  const fallback = ctx.get('agentDefaultModel')?.currentSelection?.()
  if (isRoute(fallback)) return { provider: fallback.provider, model: fallback.model }
  return undefined
}

function isRoute(value) {
  return typeof value?.provider === 'string'
    && value.provider !== ''
    && typeof value.model === 'string'
    && value.model !== ''
}

export function selectEffort(model, requested, fallback = '') {
  if (requested === '' && fallback === '') return undefined
  const efforts = model?.reasoning?.efforts
  if (!Array.isArray(efforts) || efforts.length === 0) return undefined
  const ids = efforts
    .map((effort) => (typeof effort?.id === 'string' ? effort.id : ''))
    .filter((id) => id !== '')
  if (ids.length === 0) return undefined
  if (requested !== '' && ids.includes(requested)) return requested
  if (fallback !== '' && ids.includes(fallback)) return fallback
  for (const level of REASONING_FALLBACKS) {
    if (ids.includes(level)) return level
  }
  return ids[0]
}

function errorCode(failure, deadline, controller) {
  if (deadline.timedOut()) return 'timeout'
  if (controller.signal.aborted) return 'cancelled'
  return classifyFailure(failure)
}

export function classifyFailure(failure) {
  const status = typeof failure?.status === 'number' ? failure.status : 0
  const code = String(failure?.code ?? '').toLowerCase()
  const message = String(failure?.message ?? '').toLowerCase()
  const text = `${code} ${message}`

  if (status === 401 || status === 403 || /unauthor|forbidden|api.?key|credential|sign.?in/.test(text)) {
    return 'unauthorized'
  }
  if (status === 429 || /rate.?limit|too many|429/.test(text)) return 'rate-limit'
  if (/timeout|timed out|deadline/.test(text)) return 'timeout'
  if (/network|econn|fetch failed|socket|dns|connection reset/.test(text)) return 'network'
  if (/context|maximum.*token|too long|max.*token|window/.test(text)) return 'too-long'
  if (status >= 500 || /5\d\d|server|unavailable|overloaded|internal/.test(text)) return 'server'
  return 'default'
}

export function statusOf(code) {
  return ERROR_STATUS[code] ?? 500
}

export const __testing = {
  ENHANCE_ENDPOINT,
  SYSTEM_TEMPLATE,
  USER_TEMPLATE,
  buildUserPrompt,
  buildPrefixedEnhancePrompt,
  buildEnhanceRequest,
  resolveCallConfig,
  extractRewrittenPrompt,
  createRewrittenPromptStreamFilter,
  extractPreservedTokens,
  repairPreservedTokensLocally,
  validateAndRepairOutput,
  buildRepairPrompt,
  finalizeText,
  selectEffort,
  classifyFailure,
  statusOf,
  resolveRoute,
}
