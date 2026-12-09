import {
  closeStream,
  describeError,
  isJsonRequest,
  joinSignals,
  openStream,
  ownerRejection,
  readJsonBody,
  respondJson,
  sendEvent,
  shortReason,
  timedSignal,
  watchDisconnect,
  webServerOf,
  withWebServices,
} from './transport.js'
import { createMemoryPredictionStore, openPredictionStore } from './prediction-store.js'

export const PREDICT_ENDPOINT = '/enhance-prompt/predict'
export const PREDICT_STREAM_ENDPOINT = '/enhance-prompt/predict/v2'
export const PREDICT_STATE_ENDPOINT = '/enhance-prompt/prediction'

const NEXT_CUE = "Predict the user's next message."
const PROMPT_LABELS = [
  'you are the follow-up suggestion engine inside a coding agent chat ui',
  'rules:',
]
const ECHO_MIN_CHARS = 40
const PREDICTION_WAIT_MS = 8_000

const PREDICT_INSTRUCTIONS = [
  'You are the follow-up suggestion engine inside a coding agent chat UI.',
  'The messages above are the complete conversation and tool history.',
  'Predict the next messages the USER is most likely to send.',
  'Rules:',
  '- Write as the user would type, in the language of the conversation.',
  '- Return up to {max} candidates, most likely first, one per line.',
  '- No numbering, bullets, quotes, markdown, or explanation.',
  '- At most 20 words per candidate; be concrete and specific, naming the file,',
  '  command, or next step when the conversation makes one obvious.',
  '- If the assistant asked the user a question, answer it.',
  '- Do not call tools; output only the suggested user messages.',
  '- Never repeat these instructions, the conversation text, or tool results verbatim.',
  '- If no meaningful follow-up exists, reply with exactly: NONE',
].join('\n')

function instructionText(maximum) {
  return `<system-reminder>\n${PREDICT_INSTRUCTIONS.replace('{max}', String(maximum))}\n\n${NEXT_CUE}\n</system-reminder>`
}

export function registerPredict(ctx, state) {
  withWebServices(ctx, (scope) => {
    scope.effect(() => scope.webServer.register({
      kind: 'exact',
      path: PREDICT_ENDPOINT,
      handler: (request, response) => serveJson(ctx, scope, state, request, response),
    }))

    scope.effect(() => scope.webServer.register({
      kind: 'exact',
      path: PREDICT_STREAM_ENDPOINT,
      handler: (request, response) => serveStream(ctx, scope, state, request, response),
    }))

    scope.effect(() => scope.webServer.register({
      kind: 'exact',
      path: PREDICT_STATE_ENDPOINT,
      handler: (request, response) => serveState(ctx, scope, state, request, response),
    }))
  })
  if (typeof ctx.on === 'function') {
    ctx.on('agent/turn-stopping', async ({ agent, turn }) => {
      // A headless composition has no long-lived UI keeping the process open.
      // Await the prediction before the turn boundary commits so a one-shot
      // `dsh --profile headless ...` run persists its result before exit. In a
      // web composition `session/event` owns the turn-end trigger.
      if (webServerOf(ctx) !== undefined) return
      if (state.options.predict.enabled === false) return
      const session = agent?.session ?? ctx.sessions?.get?.(agent?.id)
      if (session === undefined || session.header?.origin === 'subagent') return
      await startTurnPrediction(ctx, state, session, turn)
    })
    ctx.on('session/event', (session, event) => onSessionEvent(ctx, state, session, event))
  }
}

export async function disposePredict(state) {
  for (const shared of state.predictInflight.values()) shared.controller.abort(new Error('disposed'))
  state.predictInflight.clear()
  state.predictCache.clear()
  for (const controller of state.predictDispatches ?? []) controller.abort(new Error('disposed'))
  state.predictDispatches?.clear()
  try {
    const store = await state.predictStore
    await store?.close()
  } catch {
  }
}

function onSessionEvent(ctx, state, session, event) {
  if (event.type === 'turn/start' || event.type === 'turn/end') {
    state.lastTurns.set(session.id, event.data.turn)
  }
  if (event.type === 'turn/end') state.lastTurnAt.set(session.id, event.time ?? Date.now())
  if (event.type !== 'turn/end') return
  if (session.header?.origin === 'subagent') return
  if (state.options.predict.enabled === false) return

  const turn = event.data.turn
  if (!shouldPredictTurnEnd(event.data.reason)) {
    void settleSkippedTurn(ctx, state, session.id, turn, event.data.reason?.kind)
    return
  }
  void startTurnPrediction(ctx, state, session, turn)
}

function shouldPredictTurnEnd(reason) {
  return reason?.kind === 'completed' || reason?.kind === 'max-tokens'
}

function ensurePredictionStore(ctx, state) {
  if (state.predictStore === undefined) {
    state.predictStore = openPredictionStore(ctx).catch((error) => {
      ctx.logger?.warn?.('enhance-prompt: prediction persistence unavailable', error)
      return createMemoryPredictionStore()
    })
  }
  return state.predictStore
}

async function settleSkippedTurn(ctx, state, sessionId, turn, reason) {
  try {
    const store = await ensurePredictionStore(ctx, state)
    if (!(await store.begin(sessionId, turn))) return
    await store.finish(sessionId, turn, {
      status: 'none',
      reason: typeof reason === 'string' ? `turn-${reason}` : 'turn-skipped',
    })
  } catch {
  }
}

async function startTurnPrediction(ctx, state, session, turn, onDelta) {
  let store
  try {
    store = await ensurePredictionStore(ctx, state)
    if (!(await store.begin(session.id, turn))) {
      return { record: store.get(session.id, turn), created: false }
    }
  } catch {
    return { record: undefined, created: false }
  }

  const controller = new AbortController()
  state.predictDispatches.add(controller)
  const plan = { sessionId: session.id, session, seq: Number(session.seq) }
  try {
    const result = await runPrediction(ctx, state, state.options.predict, plan, [controller.signal], onDelta)
    const status = result.items.length > 0 ? 'ready' : isBenignReason(result.reason) ? 'none' : 'error'
    const record = await store.finish(session.id, turn, {
      status,
      items: result.items,
      reason: result.reason,
    })
    return { record, created: true }
  } catch (error) {
    if (controller.signal.aborted) return { record: store.get(session.id, turn), created: true }
    const record = await store.finish(session.id, turn, {
      status: 'error',
      items: [],
      reason: describeError(error),
    }).catch(() => undefined)
    return { record, created: true }
  } finally {
    state.predictDispatches.delete(controller)
  }
}

function isBenignReason(reason) {
  return reason === undefined
    || reason === 'disabled'
    || reason === 'session-changed'
    || reason === 'no-route'
    || reason === 'no-conversation'
    || reason === 'empty'
}

async function resolveLegacyPrediction(ctx, state, plan, signal, onDelta) {
  const turn = latestTurnOf(plan.session)
  if (turn <= 0) {
    const result = await runPrediction(ctx, state, state.options.predict, plan, [signal], onDelta)
    return { result, turn }
  }

  const store = await ensurePredictionStore(ctx, state)
  const existing = store.get(plan.sessionId, turn)
  if (existing !== undefined && existing.status !== 'pending') {
    return { record: existing, created: false, turn }
  }
  const { record, created } = await startTurnPrediction(ctx, state, plan.session, turn, onDelta)
  return { record, created, turn }
}

async function serveJson(ctx, requestCtx, state, request, response) {
  try {
    const plan = await planRequest(ctx, requestCtx, request, response)
    if (plan === null) return
    if (plan.error !== undefined) {
      respondJson(response, plan.status, { suggestion: null, suggestions: [], reason: plan.error })
      return
    }

    const disconnect = watchDisconnect(response)
    try {
      const resolved = await resolveLegacyPrediction(ctx, state, plan, disconnect.signal)
      if (disconnect.signal.aborted) return
      if (resolved.result !== undefined) {
        respondJson(response, 200, {
          suggestion: resolved.result.items[0] ?? null,
          suggestions: resolved.result.items,
          reason: resolved.result.reason,
          cached: resolved.result.cached === true,
        })
        return
      }
      if (resolved.record === undefined) {
        respondJson(response, 200, { suggestion: null, suggestions: [], reason: 'no-conversation', cached: false })
        return
      }
      respondJson(response, 200, {
        suggestion: resolved.record.items[0] ?? null,
        suggestions: resolved.record.items,
        reason: resolved.record.status === 'pending' ? 'pending' : resolved.record.reason,
        cached: resolved.created !== true,
      })
    } catch (error) {
      if (disconnect.signal.aborted) return
      respondJson(response, 200, { suggestion: null, suggestions: [], reason: describeError(error) })
    }
  } catch (error) {
    respondJson(response, 500, { suggestion: null, suggestions: [], reason: describeError(error) })
  }
}

async function serveStream(ctx, requestCtx, state, request, response) {
  try {
    const plan = await planRequest(ctx, requestCtx, request, response)
    if (plan === null) return
    if (plan.error !== undefined) {
      respondJson(response, plan.status, { suggestion: null, suggestions: [], reason: plan.error })
      return
    }

    const disconnect = watchDisconnect(response)
    openStream(response)
    try {
      const resolved = await resolveLegacyPrediction(ctx, state, plan, disconnect.signal, (text) => {
        if (!disconnect.signal.aborted) sendEvent(response, { type: 'delta', text })
      })
      if (disconnect.signal.aborted) return
      if (resolved.result !== undefined) {
        if (resolved.result.reason !== undefined && resolved.result.items.length === 0) {
          sendEvent(response, { type: 'error', reason: resolved.result.reason })
        } else {
          sendEvent(response, { type: 'done', items: resolved.result.items, cached: resolved.result.cached === true })
        }
      } else if (resolved.record === undefined) {
        sendEvent(response, { type: 'error', reason: 'no-conversation' })
      } else if (resolved.record.status === 'ready') {
        sendEvent(response, { type: 'done', items: resolved.record.items, cached: resolved.created !== true })
      } else {
        sendEvent(response, { type: 'error', reason: resolved.record.status === 'pending' ? 'pending' : resolved.record.reason ?? 'empty' })
      }
    } catch (error) {
      if (!disconnect.signal.aborted) sendEvent(response, { type: 'error', reason: describeError(error) })
    } finally {
      closeStream(response)
    }
  } catch (error) {
    if (response.headersSent === true) closeStream(response)
    else respondJson(response, 500, { suggestion: null, suggestions: [], reason: describeError(error) })
  }
}

async function serveState(ctx, requestCtx, state, request, response) {
  try {
    const rejection = ownerRejection(requestCtx, request)
    if (rejection !== undefined) {
      respondJson(response, rejection.status, { status: 'idle', turn: 0, items: [], reason: rejection.error })
      return
    }
    if (request.method !== 'POST') {
      respondJson(response, 405, { status: 'idle', turn: 0, items: [], reason: 'method-not-allowed' })
      return
    }
    if (!isJsonRequest(request)) {
      respondJson(response, 415, { status: 'idle', turn: 0, items: [], reason: 'unsupported-media-type' })
      return
    }

    let body
    try {
      body = await readJsonBody(request)
    } catch {
      respondJson(response, 400, { status: 'idle', turn: 0, items: [], reason: 'invalid-body' })
      return
    }
    if (body === null || typeof body !== 'object' || Array.isArray(body)) {
      respondJson(response, 400, { status: 'idle', turn: 0, items: [], reason: 'invalid-body' })
      return
    }
    const sessionId = typeof body.sessionId === 'string' ? body.sessionId : ''
    if (sessionId === '') {
      respondJson(response, 400, { status: 'idle', turn: 0, items: [], reason: 'missing-session' })
      return
    }

    const store = await ensurePredictionStore(ctx, state)
    const record = store.latest(sessionId)
    const live = ctx.sessions.get(sessionId)
    let currentTurn = state.lastTurns.get(sessionId)
    let currentTurnAt = state.lastTurnAt.get(sessionId)
    if (currentTurn === undefined) {
      const latest = live === undefined ? { turn: 0, time: 0 } : latestTurnEndOf(live)
      currentTurn = latest.turn
      currentTurnAt = latest.time
      state.lastTurns.set(sessionId, currentTurn)
      state.lastTurnAt.set(sessionId, currentTurnAt)
    }
    if (record === undefined || currentTurn > record.turn) {
      const fresh = currentTurn > 0 && Date.now() - (currentTurnAt ?? 0) < PREDICTION_WAIT_MS
      respondJson(response, 200, { status: fresh ? 'waiting' : 'idle', turn: currentTurn, items: [] })
      return
    }
    respondJson(response, 200, {
      status: record.status,
      turn: record.turn,
      items: record.status === 'ready' ? record.items : [],
    })
  } catch (error) {
    respondJson(response, 500, { status: 'idle', turn: 0, items: [], reason: describeError(error) })
  }
}

function latestTurnEndOf(session) {
  try {
    const events = session.snapshotEvents()
    for (let index = events.length - 1; index >= 0; index -= 1) {
      const event = events[index]
      if (event?.type === 'turn/end' && Number.isInteger(event.data?.turn)) {
        return { turn: event.data.turn, time: Number.isFinite(event.time) ? event.time : 0 }
      }
    }
  } catch {
  }
  return { turn: 0, time: 0 }
}

function latestTurnOf(session) {
  return latestTurnEndOf(session).turn
}

async function planRequest(ctx, requestCtx, request, response) {
  const rejection = ownerRejection(requestCtx, request)
  if (rejection !== undefined) {
    respondJson(response, rejection.status, { suggestion: null, suggestions: [], reason: rejection.error })
    return null
  }
  if (request.method !== 'POST') {
    respondJson(response, 405, { suggestion: null, suggestions: [], reason: 'method-not-allowed' })
    return null
  }
  if (!isJsonRequest(request)) {
    return { status: 415, error: 'unsupported-media-type' }
  }

  let body
  try {
    body = await readJsonBody(request)
  } catch {
    return { status: 400, error: 'invalid-body' }
  }
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return { status: 400, error: 'invalid-body' }

  const sessionId = typeof body.sessionId === 'string' ? body.sessionId : ''
  if (sessionId === '') return { status: 400, error: 'missing-session' }

  const session = ctx.sessions.get(sessionId)
  if (session === undefined) return { status: 200, error: 'session-not-live' }

  return { sessionId, session, seq: Number(session.seq) }
}

async function runPrediction(ctx, state, options, plan, signals, onDelta) {
  if (options.enabled === false) return { items: [], reason: 'disabled' }
  if (Number(plan.session.seq) !== plan.seq) return { items: [], reason: 'session-changed' }
  const route = resolveRoute(ctx, plan.session, options)
  if (route === undefined) return { items: [], reason: 'no-route' }
  const key = JSON.stringify([
    plan.sessionId,
    plan.seq,
    route.provider,
    route.model,
    options.reasoningEffort,
    options.maxOutputTokens,
  ])
  const remembered = state.predictCache.get(key)
  if (remembered !== undefined) {
    return { items: remembered.items, reason: undefined, cached: true }
  }

  let shared = state.predictInflight.get(key)
  if (shared !== undefined && shared.controller.signal.aborted) shared = undefined
  if (shared === undefined) {
    const controller = new AbortController()
    const created = { controller, listeners: new Set(), text: '', callers: 0 }
    created.promise = predict(ctx, options, plan.session, route, controller.signal, (text) => {
      created.text += text
      for (const listener of created.listeners) listener(text)
    }).then((result) => {
      if (result.items.length > 0 && !controller.signal.aborted) remember(state.predictCache, key, { items: result.items })
      return result
    }).finally(() => {
      if (state.predictInflight.get(key) === created) state.predictInflight.delete(key)
    })
    created.promise.catch(() => {})
    state.predictInflight.set(key, created)
    shared = created
  } else if (onDelta !== undefined && shared.text !== '') {
    onDelta(shared.text)
  }
  return await joinShared(shared, joinSignals(signals), onDelta)
}

function joinShared(shared, signal, onDelta) {
  shared.callers += 1
  if (onDelta !== undefined) shared.listeners.add(onDelta)
  return new Promise((resolve, reject) => {
    let left = false
    const leave = () => {
      if (left) return
      left = true
      signal.removeEventListener('abort', onAbort)
      if (onDelta !== undefined) shared.listeners.delete(onDelta)
      shared.callers -= 1
    }
    const onAbort = () => {
      leave()
      if (shared.callers === 0) shared.controller.abort(signal.reason ?? new Error('aborted'))
      reject(signal.reason ?? new Error('aborted'))
    }
    if (signal.aborted) return onAbort()
    signal.addEventListener('abort', onAbort, { once: true })
    shared.promise.then(
      (result) => { leave(); resolve(result) },
      (error) => { leave(); reject(error) },
    )
  })
}

async function predict(ctx, options, session, route, signal, onDelta) {
  const built = buildPredictionRequest(session, options)
  if (built === null) return { items: [], reason: 'no-conversation' }

  const config = resolveCallConfig(session, route, options)
  const deadline = timedSignal(signal, options.timeoutMs)
  let text = ''
  let finish
  try {
    deadline.signal.throwIfAborted()
    const call = await ctx.llm.prepareCall(
      config,
      deadline.signal,
      (controls, model) => {
        const effort = selectPredictEffort(model, options.reasoningEffort, controls.reasoningEffort)
        return effort === undefined ? controls : { ...controls, reasoningEffort: effort }
      },
    )
    const request = {
      ...call.config,
      messages: built.messages,
      ...built.tools === undefined ? {} : { tools: built.tools },
      ...built.toolHistory === undefined ? {} : { toolHistory: built.toolHistory },
      ...session.id === undefined ? {} : { sessionId: session.id },
      signal: deadline.signal,
    }
    for await (const chunk of call.stream(request)) {
      deadline.signal.throwIfAborted()
      if (chunk.type === 'text-delta') {
        text += chunk.text
        onDelta?.(chunk.text)
      } else if (chunk.type === 'finish') {
        finish = chunk.reason
      }
    }
    deadline.signal.throwIfAborted()
  } finally {
    deadline.dispose()
  }

  const failure = finishFailure(finish)
  if (failure !== undefined) return { items: [], reason: failure }
  if (finish.kind === 'max-tokens') text = text.slice(0, text.lastIndexOf('\n') + 1)

  const items = normalizeCandidates(text, options.maxSuggestions, NEXT_CUE, built.lastAssistant)
  return items.length === 0 ? { items: [], reason: 'empty' } : { items }
}

function finishFailure(finish) {
  if (finish === undefined) return 'unfinished'
  if (finish.kind === 'stop' || finish.kind === 'max-tokens') return undefined
  const failure = finish.failure
  if (typeof failure?.message === 'string' && failure.message !== '') return shortReason(failure.message)
  if (typeof failure?.code === 'string' && failure.code !== '') return failure.code
  return typeof finish.kind === 'string' ? finish.kind : 'unfinished'
}

export function selectPredictEffort(model, requested, fallback = '') {
  const efforts = model?.reasoning?.efforts
  if (!Array.isArray(efforts) || efforts.length === 0) return undefined
  const ids = efforts.map((effort) => effort?.id).filter((id) => typeof id === 'string' && id !== '')
  if (ids.length === 0) return undefined
  if (requested !== '' && ids.includes(requested)) return requested
  if (fallback !== '' && ids.includes(fallback)) return fallback
  if (requested === '' && fallback === '') return undefined
  for (const level of ['off', 'minimal', 'low', 'medium', 'high', 'max']) {
    if (ids.includes(level)) return level
  }
  return ids[0]
}

function remember(cache, key, entry) {
  cache.delete(key)
  cache.set(key, entry)
  if (cache.size <= 200) return
  const oldest = cache.keys().next()
  if (!oldest.done) cache.delete(oldest.value)
}

function resolveRoute(ctx, session, options) {
  if (options.provider !== '' && options.model !== '') {
    return { provider: options.provider, model: options.model }
  }
  const route = session.requestHeader()?.config
  if (isRoute(route)) return route
  const fallback = ctx.get('agentDefaultModel')?.currentSelection()
  if (isRoute(fallback)) return fallback
  return undefined
}

function resolveCallConfig(session, route, options) {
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

function isRoute(value) {
  return typeof value?.provider === 'string'
    && value.provider !== ''
    && typeof value.model === 'string'
    && value.model !== ''
}

export function buildPredictionRequest(session, options = {}) {
  const messages = session.deriveMessages()
  if (!Array.isArray(messages) || messages.length === 0) return null

  const last = messages[messages.length - 1]
  if (last === null || typeof last !== 'object' || last.role !== 'assistant') return null
  const blocks = Array.isArray(last.content) ? last.content : []
  if (blocks.some((block) => block !== null && typeof block === 'object' && block.type === 'tool-call')) return null
  const lastAssistant = plainText(blocks)
  if (lastAssistant === '') return null

  const header = typeof session.requestHeader === 'function' ? session.requestHeader() : undefined
  const tools = Array.isArray(header?.tools) && header.tools.length > 0 ? header.tools : undefined
  const toolHistory = typeof session.toolHistory === 'function' ? session.toolHistory() : undefined
  const instruction = {
    role: 'user',
    content: [{ type: 'text', text: instructionText(options.maxSuggestions ?? 3) }],
  }
  return { messages: [...messages, instruction], lastAssistant, tools, toolHistory }
}

function plainText(blocks) {
  return blocks
    .filter((block) => block !== null && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text)
    .join('\n')
    .trim()
}

export function normalizeCandidates(text, maximum, cue = '', lastAssistant = '') {
  const items = []
  const seen = new Set()
  const cueIdentity = identityOf(cue)
  const echo = lastAssistant.replace(/\s+/gu, ' ').trim()
  const echoIdentity = echo.length >= ECHO_MIN_CHARS ? identityOf(echo) : ''

  for (const raw of text.split(/\r?\n/)) {
    const line = raw
      .replace(/^(?:[-*•]|\d+[.)])\s+/u, '')
      .replace(/^user\s*:\s*/iu, '')
      .trim()
    if (line === '') continue

    const body = line
      .replace(/^["'`\u201c\u201d]+|["'`\u201c\u201d]+$/gu, '')
      .replace(/\s+/gu, ' ')
      .trim()
    if (body === '' || /^none$/iu.test(body)) continue

    const bounded = boundSuggestion(body)
    if (bounded === '') continue

    const identity = identityOf(bounded)
    if (isInstructionEcho(identity, cueIdentity)) continue
    if (echoIdentity !== '' && identity === echoIdentity) continue
    if (seen.has(identity)) continue
    seen.add(identity)
    items.push(bounded)
    if (items.length >= maximum) break
  }
  return items
}

function identityOf(text) {
  return text.replace(/[.:!?]+$/u, '').trim().toLocaleLowerCase()
}

function isInstructionEcho(identity, cueIdentity) {
  if (identity === '') return true
  if (cueIdentity !== '' && (identity === cueIdentity || identity.startsWith(`${cueIdentity} `))) return true
  return PROMPT_LABELS.some((label) => identity === label || identity.startsWith(`${label} `))
}

function boundSuggestion(line) {
  if (line.length <= 240) return line
  const cut = line.slice(0, 240)
  const space = cut.lastIndexOf(' ')
  return space > 120 ? cut.slice(0, space) : cut
}

export const __testing = {
  PREDICT_ENDPOINT,
  PREDICT_STREAM_ENDPOINT,
  PREDICT_STATE_ENDPOINT,
  PREDICT_INSTRUCTIONS,
  buildPredictionRequest,
  normalizeCandidates,
  selectPredictEffort,
  finishFailure,
  shouldPredictTurnEnd,
  isBenignReason,
  latestTurnOf,
}
