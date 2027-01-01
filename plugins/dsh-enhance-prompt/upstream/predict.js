import {
  bodyFailureOf,
  describeError,
  isJsonRequest,
  ownerRejection,
  readJsonBody,
  respondJson,
  shortReason,
  timedSignal,
  webServerOf,
  withWebServices,
} from './transport.js'
import {
  REASONING_FALLBACKS,
  configuredModelAvailable,
  followsSession,
  prepareCall,
  resolveCallConfig,
  resolveRoute,
} from './config.js'
import { createMemoryPredictionStore, openPredictionStore } from './prediction-store.js'

export const PREDICT_STATE_ENDPOINT = '/enhance-prompt/prediction'

const NEXT_CUE = "Predict the user's next message."
const PROMPT_LABELS = [
  'you are the follow-up suggestion engine inside a coding agent chat ui',
  'rules:',
]
const ECHO_MIN_CHARS = 40
const PREDICTION_WAIT_MS = 8_000
const ACP_QUEUE_MS = 25_000
const LAST_TURN_LIMIT = 500

function trimTurnMaps(state) {
  while (state.lastTurns.size > LAST_TURN_LIMIT) {
    const oldest = state.lastTurns.keys().next().value
    state.lastTurns.delete(oldest)
    state.lastTurnAt.delete(oldest)
  }
}

function rememberTurn(state, sessionId, turn, at) {
  state.lastTurns.set(sessionId, turn)
  state.lastTurnAt.set(sessionId, at)
  trimTurnMaps(state)
}

async function* trackHelper(active, sessionId, next) {
  const busy = active.get(sessionId) ?? new Set()
  active.set(sessionId, busy)
  let release
  const done = new Promise(resolve => { release = resolve })
  busy.add(done)
  try {
    yield* next()
  } finally {
    busy.delete(done)
    if (!busy.size) active.delete(sessionId)
    release()
  }
}

async function waitForHelpers(active, sessionId, signal) {
  if (!active.has(sessionId)) return true
  const deadline = timedSignal(signal, ACP_QUEUE_MS)
  let cancel
  const stopped = new Promise(resolve => { cancel = resolve })
  deadline.signal.addEventListener('abort', cancel, { once: true })
  try {
    while (active.has(sessionId) && !deadline.signal.aborted) {
      await Promise.race([...active.get(sessionId), stopped])
    }
    signal.throwIfAborted()
    return !deadline.timedOut()
  } finally {
    deadline.signal.removeEventListener('abort', cancel)
    deadline.dispose()
  }
}

const CANDIDATE_TAG = 'candidate'
const CANDIDATE_BLOCK = new RegExp(`<${CANDIDATE_TAG}>([\\s\\S]*?)<\\/${CANDIDATE_TAG}>`, 'gi')
const CANDIDATE_EDGE = new RegExp(`<\\/?${CANDIDATE_TAG}\\b`, 'i')

const PREDICT_INSTRUCTIONS = [
  'You are the follow-up suggestion engine inside a coding agent chat UI.',
  'The messages above are the complete conversation and tool history.',
  'Predict the single next message the USER is most likely to send.',
  'Rules:',
  '- Focus on the newest messages first; if they do not give enough signal for a meaningful prediction, widen backward to earlier recent messages until there is enough context.',
  '- Write as the user would type, in the language of the conversation.',
  '- Return up to {max} candidates, most likely first.',
  '- All candidates are alternative versions of that one next user message,',
  '  not a sequence of consecutive turns.',
  `- Wrap each candidate in <${CANDIDATE_TAG}> and </${CANDIDATE_TAG}> tags.`,
  '- Each candidate is the complete next user message. Keep its line breaks,',
  '  Markdown, lists, and formatting; do not shorten or cut it off.',
  '- Inside each tag put only the user message itself, including any numbering,',
  '  quotes, or Markdown the user would actually send. Add no labels or explanation.',
  '- Never write assistant replies, simulated dialogue, or later user turns',
  '  inside a candidate; each candidate is one user message only.',
  '- If the assistant asked the user a question, answer it.',
  '- Do not call tools; output only the candidate tags.',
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
      path: PREDICT_STATE_ENDPOINT,
      handler: (request, response) => serveState(ctx, scope, state, request, response),
    }))
  })
  if (typeof ctx.on === 'function') {
    ctx.on('llm/stream', (request, next) => {
      if (request.provider !== 'antigravity-acp' || !request.sessionId || request.messages.length < 2
        || !['timeline-report', 'prompt-enhance'].includes(request.purpose)) return next()
      return trackHelper(state.acpHelpers, request.sessionId, next)
    }, { global: true, prepend: true })
    ctx.on('agent/turn-stopping', async (payload) => {
      // A headless composition has no long-lived UI keeping the process open.
      // Await the prediction before the turn boundary commits so a one-shot
      // `dsh --profile headless ...` run persists its result before exit. In a
      // web composition `session/event` already started it at the assistant
      // message; this await joins that same in-flight prediction.
      if (webServerOf(ctx) !== undefined) return
      if (state.options.predict.enabled === false) return
      const { agent, turn, signal } = payload ?? {}
      const session = agent?.session ?? ctx.sessions?.get?.(agent?.id)
      if (session === undefined || isSubagentSession(session)) return
      await launchTurnPrediction(ctx, state, session, turn, { signal })
    })
    ctx.on('session/event', (session, event) => onSessionEvent(ctx, state, session, event))
    ctx.on('session/disposed', (session) => {
      const id = session?.id
      if (typeof id !== 'string') return
      state.lastTurns.delete(id)
      state.lastTurnAt.delete(id)
    })
  }
}

export async function disposePredict(state) {
  for (const { controller } of state.predictDispatches) controller.abort(new Error('disposed'))
  state.predictDispatches?.clear()
  try {
    const store = await state.predictStore
    await store?.close()
  } catch {
  }
}

function isSubagentSession(session) {
  const header = session?.header
  if (!header) return false
  return header.origin === 'subagent' || (Number.isInteger(header.delegationDepth) && header.delegationDepth > 0)
}

function onSessionEvent(ctx, state, session, event) {
  if (isSubagentSession(session)) return
  if (event.type === 'turn/start' || event.type === 'plugin:timeline/report'
    || event.type === 'step/end' || event.type === 'turn/end') {
    for (const plan of state.predictDispatches) {
      if (plan.session.id !== session.id) continue
      if (event.type === 'turn/start') plan.controller.abort(new Error('session-changed'))
      else if (event.seq === plan.seq && session.seq === plan.seq + 1) plan.seq = session.seq
    }
  }
  if (event.type === 'turn/start' || event.type === 'turn/end') {
    state.lastTurns.set(session.id, event.data.turn)
    trimTurnMaps(state)
  }
  if (event.type === 'turn/end') state.lastTurnAt.set(session.id, event.time ?? Date.now())
  if (event.type === 'assistant/message') {
    if (state.options.predict.enabled === false) return
    if (!shouldPredictAssistantMessage(event)) return
    rememberTurn(state, session.id, event.data.turn, event.time ?? Date.now())
    void launchTurnPrediction(ctx, state, session, event.data.turn)
    return
  }
  if (event.type !== 'turn/end') return
  if (state.options.predict.enabled === false) return

  const turn = event.data.turn
  if (!shouldPredictTurnEnd(event.data.reason)) {
    void settleSkippedTurn(ctx, state, session.id, turn, event.data.reason?.kind)
    return
  }
  void launchTurnPrediction(ctx, state, session, turn)
}

function shouldPredictTurnEnd(reason) {
  return reason?.kind === 'completed' || reason?.kind === 'max-tokens'
}

// The assistant message that settles a step is the moment the user can answer
// it. Only a message that carries prose and no tool call is a finished reply:
// a tool-call message continues the same turn and must not claim the turn's
// single prediction record.
function shouldPredictAssistantMessage(event) {
  const data = event?.data
  if (data?.interrupted === true) return false
  const blocks = data?.message?.content
  if (!Array.isArray(blocks)) return false
  if (blocks.some(block => block !== null && typeof block === 'object' && block.type === 'tool-call')) return false
  return blocks.some(block => block !== null && typeof block === 'object' && block.type === 'text'
    && typeof block.text === 'string' && block.text.trim() !== '')
}

function launchTurnPrediction(ctx, state, session, turn, { retry = false, signal } = {}) {
  if (isSubagentSession(session)) return Promise.resolve({ skipped: 'subagent' })
  if (!(state.predictRuns instanceof Map)) state.predictRuns = new Map()
  const key = `${session.id}\u0000${turn}`
  const running = state.predictRuns.get(key)
  if (running !== undefined) return running
  const run = startTurnPrediction(ctx, state, session, turn, { retry, signal })
  state.predictRuns.set(key, run)
  const settle = () => {
    if (state.predictRuns.get(key) === run) state.predictRuns.delete(key)
  }
  run.then(settle, settle)
  return run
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

async function startTurnPrediction(ctx, state, session, turn, { retry = false, signal: externalSignal } = {}) {
  if (isSubagentSession(session)) return { skipped: 'subagent' }
  const controller = new AbortController()
  const linkedSignal = externalSignal && typeof externalSignal.addEventListener === 'function'
    ? externalSignal
    : undefined
  const onExternalAbort = () => {
    if (!controller.signal.aborted) controller.abort(linkedSignal.reason ?? new Error('aborted'))
  }
  if (linkedSignal !== undefined) {
    if (linkedSignal.aborted) onExternalAbort()
    else linkedSignal.addEventListener('abort', onExternalAbort, { once: true })
  }
  const plan = { session, seq: session.seq, controller, active: state.acpHelpers, modelCache: state.modelCache }
  state.predictDispatches.add(plan)
  let store
  let created = false
  try {
    store = await ensurePredictionStore(ctx, state)
    controller.signal.throwIfAborted()
    created = retry
      ? await store.retry(session.id, turn)
      : await store.begin(session.id, turn)
    if (!created) return { record: store.get(session.id, turn), created }
    controller.signal.throwIfAborted()
    const result = await runPrediction(ctx, state.options.predict, plan, controller.signal)
    controller.signal.throwIfAborted()
    const status = result.items.length > 0 ? 'ready' : isBenignReason(result.reason) ? 'none' : 'error'
    const record = await store.finish(session.id, turn, { status, items: result.items, reason: result.reason })
    return { record, created }
  } catch (error) {
    if (!created) return { record: undefined, created }
    if (controller.signal.reason?.message === 'disposed') return { record: store.get(session.id, turn), created }
    const record = await store.finish(session.id, turn, {
      status: controller.signal.aborted ? 'none' : 'error',
      items: [],
      reason: describeError(controller.signal.reason ?? error),
    }).catch(() => undefined)
    return { record, created }
  } finally {
    linkedSignal?.removeEventListener('abort', onExternalAbort)
    state.predictDispatches.delete(plan)
  }
}

function isBenignReason(reason) {
  return reason === undefined
    || reason === 'disabled'
    || reason === 'session-changed'
    || reason === 'queue-timeout'
    || reason === 'no-route'
    || reason === 'no-conversation'
    || reason === 'empty'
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
    } catch (error) {
      const failure = bodyFailureOf(error)
      respondJson(response, failure.status, { status: 'idle', turn: 0, items: [], reason: failure.reason })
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

    const live = ctx.sessions.get(sessionId)
    if (isSubagentSession(live)) {
      respondJson(response, 200, { status: 'idle', turn: 0, items: [] })
      return
    }
    const store = await ensurePredictionStore(ctx, state)
    const record = store.latest(sessionId)
    let currentTurn = state.lastTurns.get(sessionId)
    let currentTurnAt = state.lastTurnAt.get(sessionId)
    if (currentTurn === undefined) {
      const latest = live === undefined ? { turn: 0, time: 0 } : latestTurnEndOf(live)
      currentTurn = latest.turn
      currentTurnAt = latest.time
      rememberTurn(state, sessionId, currentTurn, currentTurnAt)
    }
    if (state.options.predict.enabled === false) {
      respondJson(response, 200, { status: 'idle', turn: currentTurn, items: [] })
      return
    }
    if (body.action === 'retry') {
      const targetTurn = Number.isInteger(body.turn) ? body.turn : currentTurn
      const existing = store.get(sessionId, currentTurn)
      const running = state.predictRuns instanceof Map && state.predictRuns.has(`${sessionId}\u0000${currentTurn}`)
      if (live !== undefined && targetTurn === currentTurn && currentTurn > 0
        && (existing?.status === 'error' || running)) {
        void launchTurnPrediction(ctx, state, live, currentTurn, { retry: true })
        respondJson(response, 200, { status: 'pending', turn: currentTurn, items: [] })
        return
      }
    }
    if (record === undefined || currentTurn <= 0 || record.turn !== currentTurn) {
      const fresh = currentTurn > 0 && Date.now() - (currentTurnAt ?? 0) < PREDICTION_WAIT_MS
      respondJson(response, 200, { status: fresh ? 'waiting' : 'idle', turn: currentTurn, items: [] })
      return
    }
    respondJson(response, 200, {
      status: record.status,
      turn: record.turn,
      items: record.status === 'ready' ? record.items : [],
      ...record.status === 'error' && record.reason ? { reason: record.reason } : {},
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

async function runPrediction(ctx, options, plan, signal) {
  if (options.enabled === false) return { items: [], reason: 'disabled' }
  const { session } = plan
  if (isSubagentSession(session)) return { items: [], reason: 'disabled' }
  if (session.seq !== plan.seq) return { items: [], reason: 'session-changed' }
  const header = session.requestHeader()
  const current = header?.config
  if (followsSession(options) && (!current?.provider || !current.model)) return { items: [], reason: 'no-route' }
  const route = resolveRoute(ctx, current, options)
  if (route === undefined) return { items: [], reason: 'no-route' }
  if (!await configuredModelAvailable(ctx, plan.modelCache, options)) return { items: [], reason: 'model-unavailable' }
  if (session.seq !== plan.seq) return { items: [], reason: 'session-changed' }
  if (route.provider === 'antigravity-acp' && plan.active.has(session.id)) {
    if (!await waitForHelpers(plan.active, session.id, signal)) return { items: [], reason: 'queue-timeout' }
    if (session.seq !== plan.seq) return { items: [], reason: 'session-changed' }
  }
  const built = buildPredictionRequest(session, options, header)
  if (built === null) return { items: [], reason: 'no-conversation' }

  const callPlan = resolveCallConfig(current, route, options)
  const deadline = timedSignal(signal, options.timeoutMs)
  let text = ''
  let finish
  try {
    deadline.signal.throwIfAborted()
    const call = await prepareCall(ctx.llm, deadline.signal, callPlan, selectPredictEffort)
    if (session.seq !== plan.seq) return { items: [], reason: 'session-changed' }
    const request = {
      ...call.config,
      purpose: 'prompt-predict',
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
  for (const level of REASONING_FALLBACKS) {
    if (ids.includes(level)) return level
  }
  return ids[0]
}

export function buildPredictionRequest(session, options = {}, header = session.requestHeader?.()) {
  const messages = session.deriveMessages()
  if (!Array.isArray(messages) || messages.length === 0) return null

  const last = messages[messages.length - 1]
  if (last === null || typeof last !== 'object' || last.role !== 'assistant') return null
  const blocks = Array.isArray(last.content) ? last.content : []
  if (blocks.some((block) => block !== null && typeof block === 'object' && block.type === 'tool-call')) return null
  const lastAssistant = plainText(blocks)
  if (lastAssistant === '') return null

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

function candidateTexts(text) {
  const tagged = [...text.matchAll(CANDIDATE_BLOCK)].map((match) => match[1])
  if (tagged.length > 0) return tagged
  // An opening tag without a closing one is a truncated response, not a candidate.
  return CANDIDATE_EDGE.test(text) ? [] : [text]
}

export function normalizeCandidates(text, maximum, cue = '', lastAssistant = '') {
  const items = []
  const seen = new Set()
  const cueIdentity = identityOf(cue)
  const echo = lastAssistant.replace(/\s+/gu, ' ').trim()
  const echoIdentity = echo.length >= ECHO_MIN_CHARS ? identityOf(echo) : ''

  for (const raw of candidateTexts(text)) {
    if (items.length >= maximum) break
    const body = raw.trim()
    if (body === '' || /^none$/iu.test(body)) continue

    const identity = identityOf(body)
    if (isInstructionEcho(identity, cueIdentity)) continue
    if (echoIdentity !== '' && identity === echoIdentity) continue
    if (seen.has(identity)) continue
    seen.add(identity)
    items.push(body)
  }
  return items
}

function identityOf(text) {
  return text.replace(/\s+/gu, ' ').replace(/[.:!?]+$/u, '').trim().toLocaleLowerCase()
}

function isInstructionEcho(identity, cueIdentity) {
  if (identity === '') return true
  if (cueIdentity !== '' && (identity === cueIdentity || identity.startsWith(`${cueIdentity} `))) return true
  return PROMPT_LABELS.some((label) => identity === label || identity.startsWith(`${label} `))
}

export const __testing = {
  isSubagentSession,
  PREDICT_STATE_ENDPOINT,
  LAST_TURN_LIMIT,
  rememberTurn,
  trimTurnMaps,
  PREDICT_INSTRUCTIONS,
  buildPredictionRequest,
  normalizeCandidates,
  selectPredictEffort,
  finishFailure,
  shouldPredictTurnEnd,
  shouldPredictAssistantMessage,
  isBenignReason,
}
