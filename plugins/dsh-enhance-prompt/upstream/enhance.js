import { readFileSync } from 'node:fs'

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
const INPUT_PLACEHOLDER = '{input}'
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
    let call
    try {
      call = await ctx.llm.prepareCall(
        { provider: route.provider, model: route.model, maxTokens: options.maxOutputTokens },
        deadline.signal,
        (controls, model) => {
          const effort = selectEffort(model, options.reasoningEffort)
          return effort === undefined ? controls : { ...controls, reasoningEffort: effort }
        },
      )
    } catch (error) {
      if (response.destroyed) return
      const code = errorCode(error, deadline, controller)
      respondJson(response, statusOf(code), { reason: code })
      return
    }

    if (response.destroyed) return
    openStream(response)
    opened = true

    const userMessage = buildUserPrompt(text)
    const messages = [{ role: 'user', content: [{ type: 'text', text: userMessage }] }]
    let answer = ''
    let finish

    try {
      for await (const chunk of call.stream({
        ...call.config,
        messages,
        system: SYSTEM_TEMPLATE,
        signal: deadline.signal,
      })) {
        if (deadline.signal.aborted) break
        if (chunk.type === 'text-delta') {
          answer += chunk.text
          sendEvent(response, { type: 'delta', text: chunk.text })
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
    if (finish.kind !== 'stop') {
      sendEvent(response, { type: 'error', code: 'default' })
      return
    }

    const enhanced = finalizeText(answer)
    if (enhanced === '') {
      sendEvent(response, { type: 'error', code: 'empty' })
      return
    }
    sendEvent(response, { type: 'done', text: enhanced })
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

export function finalizeText(text) {
  return text.trim().replace(QUOTE_EDGE, '')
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

export function selectEffort(model, requested) {
  if (requested === '') return undefined
  const efforts = model?.reasoning?.efforts
  if (!Array.isArray(efforts) || efforts.length === 0) return undefined
  const ids = efforts
    .map((effort) => (typeof effort?.id === 'string' ? effort.id : ''))
    .filter((id) => id !== '')
  if (ids.length === 0) return undefined
  if (ids.includes(requested)) return requested
  for (const fallback of ['off', 'minimal', 'low', 'medium', 'high', 'max']) {
    if (ids.includes(fallback)) return fallback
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
  finalizeText,
  selectEffort,
  classifyFailure,
  statusOf,
  resolveRoute,
}
