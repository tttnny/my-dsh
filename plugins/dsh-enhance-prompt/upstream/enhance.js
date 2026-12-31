import { readFileSync } from 'node:fs'

import {
  REASONING_FALLBACKS,
  configuredModelAvailable,
  followsSession,
  prepareCall,
  resolveCallConfig,
  resolveRoute,
} from './config.js'
import { restoreHistory } from './history.js'
import {
  bodyFailureOf,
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
  'model-unavailable': 409,
  'history-unavailable': 500,
  'session-config-changed': 409,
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

  let body
  try {
    body = await readJsonBody(request)
  } catch (error) {
    const failure = bodyFailureOf(error)
    respondJson(response, failure.status, { reason: failure.reason })
    return
  }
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
    let session = sessionId === '' ? undefined : ctx.sessions.get(sessionId)
    const follow = followsSession(options)
    if (follow && sessionId && !session) {
      try {
        session = await restoreHistory(ctx, sessionId, deadline.signal)
      } catch (error) {
        if (deadline.signal.aborted || response.destroyed) throw error
        respondJson(response, 500, { reason: 'history-unavailable' })
        return
      }
    }
    deadline.signal.throwIfAborted()
    const header = session?.requestHeader?.()
    const current = header?.config
    const built = buildEnhanceRequest(session, text, header)
    if (follow && (built.pending || (built.usesPrefix && (!current?.provider || !current.model)))) {
      respondJson(response, 409, { reason: 'prefix-unavailable' })
      return
    }
    const route = resolveRoute(ctx, current, options)
    if (route === undefined) {
      respondJson(response, 409, { reason: 'no-model' })
      return
    }
    if (!await configuredModelAvailable(ctx, state.modelCache, options)) {
      respondJson(response, 409, { reason: 'model-unavailable' })
      return
    }
    const plan = resolveCallConfig(current, route, options, built.usesPrefix)
    let bestText = ''
    let bestErrorCount = Number.POSITIVE_INFINITY
    let messages = built.messages

    for (let attempt = 0; attempt <= MAX_REPAIR_ATTEMPTS; attempt += 1) {
      let call
      try {
        call = await prepareCall(ctx.llm, deadline.signal, plan, selectEffort)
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
        purpose: 'prompt-enhance',
        messages,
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
        // Discard the unexecuted tool call. Extend only our own instruction.
        const instruction = messages.at(-1).content[0].text
        messages = [...messages.slice(0, -1), {
          role: 'user',
          content: [{ type: 'text', text: `${instruction}\nReturn only <rewritten_prompt> text. Do NOT call tools.` }],
        }]
        continue
      }
      if (finish.kind !== 'stop') {
        sendEvent(response, { type: 'error', code: 'default' })
        return
      }

      const tail = streamFilter.flush()
      if (tail !== '') sendEvent(response, { type: 'delta', text: tail })

      const check = validateAndRepairOutput(answer, text)
      if (check.text !== '' && check.errors.length < bestErrorCount) {
        bestText = check.text
        bestErrorCount = check.errors.length
      }
      if (check.ok || attempt === MAX_REPAIR_ATTEMPTS) break

      // ACP 每次从同一母会话分叉，修复信息只追加到本次指令。
      if (route.provider === 'antigravity-acp') {
        const repair = buildRepairPrompt(check.errors, { forbidTools: true })
        const text = `${built.messages.at(-1).content[0].text}\nPrevious draft: ${JSON.stringify(answer)}\n${repair}`
        messages = [...built.messages.slice(0, -1), { role: 'user', content: [{ type: 'text', text }] }]
        continue
      }
      messages = [
        ...messages,
        { role: 'assistant', content: [{ type: 'text', text: answer }] },
        { role: 'user', content: [{ type: 'text', text: buildRepairPrompt(check.errors, { forbidTools: built.usesPrefix }) }] },
      ]
    }

    if (bestText === '') {
      sendEvent(response, { type: 'error', code: 'empty' })
      return
    }
    bestText = restoreMissingLeadingTokens(bestText, text)
    sendEvent(response, { type: 'done', text: bestText })
  } catch (error) {
    if (response.destroyed) return
    if (opened) sendEvent(response, { type: 'error', code: errorCode(error, deadline, controller) })
    else if (deadline.signal.aborted) {
      const code = errorCode(error, deadline, controller)
      respondJson(response, statusOf(code), { reason: code })
    } else respondJson(response, 409, { reason: 'prefix-unavailable' })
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
  let prompt = USER_TEMPLATE.split(INPUT_PLACEHOLDER).join(text)
  const tokens = extractPreservedTokens(text)
  if (tokens.length > 0) {
    prompt += `\n\nKeep these token(s) verbatim (do not drop '@', '/', or parent directories): ${tokens.join(' ')}`
  }
  return prompt
}

export function buildPrefixedEnhancePrompt(text) {
  return `<system-reminder>\n${PREFIX_COMPAT_NOTE}\n\n${SYSTEM_TEMPLATE}\n\n${buildUserPrompt(text)}\n</system-reminder>`
}

function hasPendingToolCall(messages) {
  let index = messages.length - 1
  const completed = new Set()
  while (messages[index]?.role === 'tool') completed.add(messages[index--].toolCallId)
  const message = messages[index]
  return message?.role === 'assistant' && Array.isArray(message.content)
    && message.content.some(block => block?.type === 'tool-call' && !completed.has(block.id))
}

export function buildEnhanceRequest(session, text, header = session?.requestHeader?.()) {
  const derived = typeof session?.deriveMessages === 'function' ? session.deriveMessages() : undefined
  const pending = Array.isArray(derived) && hasPendingToolCall(derived)
  if (Array.isArray(derived) && derived.length > 0 && !pending) {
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
    pending,
    messages: [{ role: 'user', content: [{ type: 'text', text: buildUserPrompt(text) }] }],
    system: SYSTEM_TEMPLATE,
    tools: undefined,
    toolHistory: undefined,
    sessionId: undefined,
  }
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

const INVISIBLE_EDGE_PATTERN = /^[\s\u200B-\u200D\u2060\uFEFF\uFFFC]+|[\s\u200B-\u200D\u2060\uFEFF\uFFFC]+$/g
const SLASH_COMMAND_PATTERN = /^(\/[^\s/]+)(?=\s|$)/
const AT_TOKEN_CHAR_CLASS = `[^\\s，。；：、！？,;:!?'"“”‘’\`()[\\]{}（）\\u200B-\\u200D\\u2060\\uFEFF\\uFFFC]+`
const LEADING_AT_PATTERN = new RegExp(`^(@${AT_TOKEN_CHAR_CLASS})`)
const INLINE_AT_PATTERN = new RegExp(`(?<![\\p{L}\\p{N}_.])(@${AT_TOKEN_CHAR_CLASS})`, 'gu')
const TOKEN_LEFT_BOUNDARY = `(?<=^|[\\s，。；：、！？,;:!?'"“”‘’\`()[\\]{}（）])`
const TOKEN_RIGHT_BOUNDARY = `(?=$|[\\s，。；：、！？,;:!?'"“”‘’\`()[\\]{}（）]|\\.(?!\\w))`

function normalizeEdge(source) {
  return source.replace(INVISIBLE_EDGE_PATTERN, '')
}

function cleanToken(token) {
  return token.replace(/\.+$/, '')
}

export function extractLeadingPreservedTokens(source) {
  const tokens = []
  let rest = normalizeEdge(source)

  while (rest) {
    const slash = rest.match(SLASH_COMMAND_PATTERN)
    if (slash) {
      tokens.push(cleanToken(slash[1]))
      rest = normalizeEdge(rest.slice(slash[1].length))
      continue
    }
    const at = rest.match(LEADING_AT_PATTERN)
    if (at) {
      tokens.push(cleanToken(at[1]))
      rest = normalizeEdge(rest.slice(at[1].length))
      continue
    }
    break
  }

  return tokens
}

export function extractPreservedTokens(source) {
  const tokens = []
  const seen = new Set()
  const add = (token) => {
    const cleaned = cleanToken(token)
    if (!cleaned || seen.has(cleaned)) return
    seen.add(cleaned)
    tokens.push(cleaned)
  }

  for (const token of extractLeadingPreservedTokens(source)) {
    add(token)
  }

  const trimmed = normalizeEdge(source)
  for (const match of trimmed.matchAll(INLINE_AT_PATTERN)) {
    add(match[1])
  }
  return tokens
}

function buildPathSuffixes(token) {
  if (!token.startsWith('@') || !token.includes('/')) return []
  const bare = token.slice(1)
  const trailingSlash = bare.endsWith('/') ? '/' : ''
  const stripped = trailingSlash ? bare.slice(0, -1) : bare
  const parts = stripped.split('/').filter(Boolean)
  const suffixes = []
  for (let i = 1; i < parts.length; i += 1) {
    const suffix = parts.slice(i).join('/') + trailingSlash
    if (suffix && suffix !== bare && suffix !== '/') {
      suffixes.push(suffix)
    }
  }
  return suffixes
}

function replaceFirstWrappedOrStandalone(text, candidate, replacement) {
  const escaped = escapeRegExp(candidate)
  const wrapped = new RegExp(`[\`'"“”‘’]${escaped}[\`'"“”‘’]`)
  if (wrapped.test(text)) {
    return text.replace(wrapped, () => replacement)
  }
  const standalone = new RegExp(`${TOKEN_LEFT_BOUNDARY}${escaped}${TOKEN_RIGHT_BOUNDARY}`)
  return text.replace(standalone, () => replacement)
}

function isSafeStandaloneSuffix(suffix) {
  const withoutTrailing = suffix.endsWith('/') ? suffix.slice(0, -1) : suffix
  if (withoutTrailing.includes('/')) return true
  if (suffix.endsWith('/') && withoutTrailing.length >= 4) return true
  if (/\.[A-Za-z0-9]{1,10}$/.test(withoutTrailing) && withoutTrailing.length >= 4) return true
  return false
}

export function repairPreservedTokensLocally(text, tokens, leadingTokens = []) {
  const leadingSet = new Set(leadingTokens)
  let next = text

  for (const token of tokens) {
    const escaped = escapeRegExp(token)
    next = next.replace(new RegExp(`[\`'"“”‘’]${escaped}[\`'"“”‘’]`, 'g'), () => token)

    if (!next.includes(token) && token.startsWith('@')) {
      const bare = token.slice(1)
      const isLeading = leadingSet.has(token)

      if (bare.includes('/') || bare.length >= 2) {
        const replaced = replaceFirstWrappedOrStandalone(next, bare, token)
        if (replaced !== next && replaced.includes(token)) {
          next = replaced
        }
      }

      if (!next.includes(token) && bare.includes('/')) {
        const suffixes = buildPathSuffixes(token)
        for (const suffix of suffixes) {
          const withAt = `@${suffix}`
          const replacedAt = replaceFirstWrappedOrStandalone(next, withAt, token)
          if (replacedAt !== next && replacedAt.includes(token)) {
            next = replacedAt
            break
          }

          if (isLeading) {
            const leadingCandidates = [suffix]
            if (suffix.endsWith('/') && suffix.length >= 5) {
              leadingCandidates.push(suffix.slice(0, -1))
            }
            let matched = false
            for (const candidate of leadingCandidates) {
              const leadingRe = new RegExp(`^[\`'"“”‘’]?${escapeRegExp(candidate)}[\`'"“”‘’]?${TOKEN_RIGHT_BOUNDARY}`)
              if (leadingRe.test(next)) {
                next = next.replace(leadingRe, () => token)
                matched = true
                break
              }
            }
            if (matched) break
          }

          if (isSafeStandaloneSuffix(suffix)) {
            const replacedSuffix = replaceFirstWrappedOrStandalone(next, suffix, token)
            if (replacedSuffix !== next && replacedSuffix.includes(token)) {
              next = replacedSuffix
              break
            }
          }
        }
      }
    }

    next = next.replace(new RegExp(`(${escaped})([，。；：、！？,;:!?]|\\.(?!\\w))`, 'g'), '$1 $2')
  }

  return { text: next, changed: next !== text }
}

export function restoreMissingLeadingTokens(text, source) {
  const leading = extractLeadingPreservedTokens(source)
  if (leading.length === 0) return text

  const missing = leading.filter((token) => !text.includes(token))
  if (missing.length === 0) return text

  const prefix = missing.join(' ')
  if (!text) return prefix
  const separator = /^\d+[.)]\s/.test(text) ? '\n' : ' '
  return `${prefix}${separator}${text}`
}

export function validateAndRepairOutput(raw, source) {
  const openIndex = raw.indexOf(OPEN_TAG)
  const closeIndex = openIndex === -1 ? -1 : raw.lastIndexOf(CLOSE_TAG)
  const hasCompleteTags = openIndex !== -1 && closeIndex !== -1 && closeIndex >= openIndex + OPEN_TAG.length

  const baseText = finalizeText(raw)
  const leadingTokens = extractLeadingPreservedTokens(source)
  const tokens = extractPreservedTokens(source)
  const repaired = repairPreservedTokensLocally(baseText, tokens, leadingTokens)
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
  if (failure?.message === 'session-config-changed') return 'session-config-changed'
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
  if (/model_not_found|model-not-found|model not found|no such model|unknown model/.test(text)
    || /model[^.]{0,60}does not exist/.test(text)
    || (status === 404 && /model/.test(text))) return 'model-unavailable'
  if (/timeout|timed out|deadline/.test(text)) return 'timeout'
  if (/network|econn|fetch failed|socket|dns|connection reset/.test(text)) return 'network'
  if (/context|maximum.*token|too long|max.*token|window/.test(text)) return 'too-long'
  if (status >= 500 || /5xx|\b5\d\d\b|server|unavailable|overloaded|internal/.test(text)) return 'server'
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
  extractLeadingPreservedTokens,
  extractPreservedTokens,
  repairPreservedTokensLocally,
  restoreMissingLeadingTokens,
  validateAndRepairOutput,
  buildRepairPrompt,
  finalizeText,
  selectEffort,
  classifyFailure,
  statusOf,
  resolveRoute,
}
