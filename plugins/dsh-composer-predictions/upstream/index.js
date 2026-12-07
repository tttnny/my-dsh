/**
 * Host half of composer predictions.
 *
 * Two same-origin endpoints share one prediction engine:
 * - `POST /composer-prediction`      JSON: one suggestion plus the full list.
 * - `POST /composer-prediction/v2`   SSE: text deltas, then the final list.
 *
 * The Client asks in two modes. `next` runs once a turn has settled and the
 * composer is empty; `continue` runs when the user pauses mid-draft, and the
 * suggestions are continuations of the text before the caret. Each request is
 * one small auxiliary model call over the Session tail plus recent tool
 * activity; nothing is written back to the Session.
 */

export const name = 'composer-predictions'

export const inject = ['connection', 'llm', 'sessions', 'webServer']

/** Same-origin endpoint the Client half posts to (JSON, kept for compatibility). */
const ENDPOINT = '/composer-prediction'

/** Streaming endpoint: SSE events `meta`, `delta`, `done`, `error`. */
const STREAM_ENDPOINT = '/composer-prediction/v2'
const SETTINGS_ENDPOINT = '/composer-prediction/settings'
const MODELS_ENDPOINT = '/composer-prediction/models'
const DEFAULT_DELAY_SECONDS = 1

function validDelay(value) {
  return Number.isInteger(value) && value >= 1 && value <= 60
}

/** One request carries a session id, a mode, and a bounded draft. */
const MAX_BODY_BYTES = 64 * 1024

/** Upper bound for the draft the Client may send for continuation mode. */
const MAX_DRAFT_CHARS = 4_000

const DEFAULTS = {
  maxOutputTokens: 220,
  timeoutMs: 20_000,
  maxMessages: 10,
  maxChars: 8_000,
  maxSuggestions: 3,
  maxToolNotes: 6,
}

const REASONING_EFFORTS = new Set(['off', 'low', 'high', 'max'])

/** Closing task line of each prompt; the model sometimes echoes it. */
const NEXT_CUE = "Predict the user's next message."
const CONTINUE_CUE = 'Write only the continuation text.'

/** Prompt labels that must never surface as suggestions. */
const PROMPT_LABELS = ['conversation tail (oldest first)', 'recent tool activity (oldest first)', 'draft text ending at the caret']

/** Shortest agent reply that a candidate may not quote back verbatim. */
const ECHO_MIN_CHARS = 40

const NEXT_SYSTEM_PROMPT = [
  'You are the follow-up suggestion engine inside a coding agent chat UI.',
  'You receive the tail of a conversation between a USER and an AI coding agent,',
  'plus a short list of the tools the agent ran recently.',
  'Predict the next messages the USER is most likely to send.',
  'Rules:',
  '- Write as the user would type, in the language of the conversation.',
  '- Return up to {max} candidates, most likely first, one per line.',
  '- No numbering, bullets, quotes, markdown, or explanation.',
  '- At most 20 words per candidate; be concrete and specific, naming the file,',
  '  command, or next step when the conversation makes one obvious.',
  '- If the assistant asked the user a question, answer it.',
  '- Never repeat these instructions, the labels above, or the conversation text verbatim.',
  '- If no meaningful follow-up exists, reply with exactly: NONE',
].join('\n')

const CONTINUE_SYSTEM_PROMPT = [
  'You complete the message a USER is drafting in a coding agent chat UI.',
  'You receive the tail of the conversation, recent tool activity, and the exact',
  'draft text that ends at the caret.',
  'Write what should come next, as the user would type it.',
  'Rules:',
  '- Return up to {max} alternative continuations, most likely first, one per line.',
  '- Write in the language of the conversation and of the draft; never switch to another language.',
  '- Continue from the end of the draft; never repeat text the draft already contains.',
  '- Start with a space only when the draft needs one before the next word.',
  '- No numbering, bullets, quotes, markdown, or explanation.',
  '- At most 25 words per continuation; finish the thought rather than restating it.',
  '- Never repeat these instructions, the labels above, or the draft itself.',
  '- If the draft is already complete, reply with exactly: NONE',
].join('\n')

/**
 * Register prediction, settings and model catalog endpoints.
 * @param ctx - Harness plugin context.
 * @param config - optional prediction route, typing delay and generation limits.
 */
export function apply(ctx, config) {
  const options = resolveOptions(config)
  const cache = new Map()
  /** Identical requests still running share one model call: key -> shared call. */
  const inflight = new Map()

  ctx.effect(() => () => {
    for (const shared of inflight.values()) shared.controller.abort()
    inflight.clear()
    cache.clear()
  })

  ctx.effect(() =>
    ctx.webServer.register({
      kind: 'exact',
      path: ENDPOINT,
      handler: (request, response) => serveJson(ctx, options, cache, inflight, request, response),
    }),
  )

  ctx.effect(() =>
    ctx.webServer.register({
      kind: 'exact',
      path: STREAM_ENDPOINT,
      handler: (request, response) => serveStream(ctx, options, cache, inflight, request, response),
    }),
  )

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: SETTINGS_ENDPOINT,
    handler: (request, response) => serveSettings(ctx, options, request, response),
  }))

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: MODELS_ENDPOINT,
    handler: (request, response) => serveModels(ctx, request, response),
  }))
}

function predictionSettings({ delaySeconds, provider, model }) {
  return { delaySeconds, provider, model }
}

async function serveSettings(ctx, options, request, response) {
  const rejection = ownerRejection(ctx, request)
  if (rejection) return respond(response, rejection.status, { reason: rejection.error })
  if (request.method === 'GET') return respond(response, 200, predictionSettings(options))
  if (request.method !== 'POST') return respond(response, 405, { reason: 'method-not-allowed' })
  if (!isJsonRequest(request)) return respond(response, 415, { reason: 'unsupported-media-type' })

  const body = await readJsonBody(request).catch(() => null)
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return respond(response, 400, { reason: 'invalid-body' })
  }
  const changes = {}
  if (Object.hasOwn(body, 'delaySeconds')) {
    if (!validDelay(body.delaySeconds)) return respond(response, 400, { reason: 'invalid-delay' })
    changes.delaySeconds = body.delaySeconds
  }
  if (Object.hasOwn(body, 'provider') || Object.hasOwn(body, 'model')) {
    const { provider, model } = body
    const followsSession = provider === '' && model === ''
    if (!followsSession) {
      if (!textOption(provider, 200) || !textOption(model, 200)) {
        return respond(response, 400, { reason: 'invalid-model' })
      }
      if (!ctx.llm.listProviders().some((item) => item.id === provider)) {
        return respond(response, 400, { reason: 'invalid-model' })
      }
      const models = await ctx.llm.listModels(provider).catch(() => null)
      if (models === null) return respond(response, 503, { reason: 'models-unavailable' })
      if (!models.some((item) => item.id === model)) return respond(response, 400, { reason: 'invalid-model' })
    }
    Object.assign(changes, { provider, model })
  }
  if (Object.keys(changes).length === 0) return respond(response, 400, { reason: 'invalid-body' })

  const editor = ctx.get('configEditor')
  const entry = ctx.fiber.entry
  if (editor === undefined || entry === undefined) {
    return respond(response, 503, { reason: 'settings-unavailable' })
  }
  let written
  try {
    await editor.edit(entry, (current) => {
      written = { ...current, ...changes }
      return written
    })
  } catch {
    return respond(response, 500, { reason: 'save-failed' })
  }
  // Apply the saved values now. A Harness that re-applies the plugin on a config
  // edit starts fresh anyway; one that does not must not keep the old route.
  Object.assign(options, resolveOptions(written))
  return respond(response, 200, predictionSettings(options))
}

async function serveModels(ctx, request, response) {
  const rejection = ownerRejection(ctx, request)
  if (rejection) return respond(response, rejection.status, { reason: rejection.error })
  if (request.method !== 'GET') return respond(response, 405, { reason: 'method-not-allowed' })
  const catalog = await Promise.allSettled(ctx.llm.listProviders().map(async ({ id, name }) => {
    const models = await ctx.llm.listModels(id)
    return { id, name, models: models.map((model) => ({ id: model.id, name: model.name })) }
  }))
  if (catalog.length > 0 && catalog.every((item) => item.status === 'rejected')) {
    return respond(response, 503, { reason: 'models-unavailable' })
  }
  const groups = catalog.flatMap((item) => item.status === 'fulfilled' && item.value.models.length ? [item.value] : [])
  return respond(response, 200, groups)
}

function resolveOptions(config) {
  const source = config !== null && typeof config === 'object' ? config : {}
  const option = (key, minimum, maximum) => {
    const value = source[key]
    return Number.isInteger(value) && value >= minimum && value <= maximum ? value : DEFAULTS[key]
  }
  const provider = textOption(source.provider, 200)
  const model = textOption(source.model, 200)
  return {
    maxOutputTokens: option('maxOutputTokens', 16, 4_096),
    timeoutMs: option('timeoutMs', 1_000, 120_000),
    maxMessages: option('maxMessages', 2, 40),
    maxChars: option('maxChars', 500, 40_000),
    maxSuggestions: option('maxSuggestions', 1, 5),
    maxToolNotes: option('maxToolNotes', 0, 20),
    delaySeconds: validDelay(source.delaySeconds) ? source.delaySeconds : DEFAULT_DELAY_SECONDS,
    // A route override is a pair; half a pair is ignored and the Session route wins.
    provider: provider !== '' && model !== '' ? provider : '',
    model: provider !== '' && model !== '' ? model : '',
    reasoningEffort:
      typeof source.reasoningEffort === 'string' && REASONING_EFFORTS.has(source.reasoningEffort)
        ? source.reasoningEffort
        : '',
  }
}

function textOption(value, maximum) {
  return typeof value === 'string' && value.length <= maximum ? value.trim() : ''
}

async function serveJson(ctx, options, cache, inflight, request, response) {
  try {
    const plan = await planRequest(ctx, request, response)
    if (plan === null) return
    if (plan.error !== undefined) {
      respond(response, plan.status, { suggestion: null, suggestions: [], reason: plan.error })
      return
    }

    const disconnect = watchDisconnect(response)
    try {
      const result = await runPrediction(ctx, options, cache, inflight, plan, [disconnect.signal])
      if (disconnect.signal.aborted) return
      respond(response, 200, {
        suggestion: result.items[0] ?? null,
        suggestions: result.items,
        reason: result.reason,
        cached: result.cached === true,
      })
    } catch (error) {
      if (disconnect.signal.aborted) return
      respond(response, 200, { suggestion: null, suggestions: [], reason: describeError(error) })
    }
  } catch (error) {
    respond(response, 500, { suggestion: null, suggestions: [], reason: describeError(error) })
  }
}

async function serveStream(ctx, options, cache, inflight, request, response) {
  try {
    const plan = await planRequest(ctx, request, response)
    if (plan === null) return
    if (plan.error !== undefined) {
      respond(response, plan.status, { suggestion: null, suggestions: [], reason: plan.error })
      return
    }

    const disconnect = watchDisconnect(response)
    openStream(response)
    try {
      sendEvent(response, { type: 'meta', mode: plan.mode })
      const result = await runPrediction(ctx, options, cache, inflight, plan, [disconnect.signal], (text) => {
        if (!disconnect.signal.aborted) sendEvent(response, { type: 'delta', text })
      })
      if (disconnect.signal.aborted) return
      if (result.reason !== undefined && result.items.length === 0) {
        sendEvent(response, { type: 'error', reason: result.reason })
      } else {
        sendEvent(response, { type: 'done', items: result.items, cached: result.cached === true })
      }
    } catch (error) {
      if (disconnect.signal.aborted) return
      sendEvent(response, { type: 'error', reason: describeError(error) })
    } finally {
      closeStream(response)
    }
  } catch (error) {
    if (response.headersSent === true) closeStream(response)
    else respond(response, 500, { suggestion: null, suggestions: [], reason: describeError(error) })
  }
}

/** Short, safe reason text for a client that only displays nothing. */
function describeError(error) {
  const message = error instanceof Error ? error.message : String(error)
  return message.length > 120 ? `${message.slice(0, 120)}…` : message
}

function ownerRejection(ctx, request) {
  const admission = ctx.connection.admit(request)
  if ('rejection' in admission) {
    return { status: admission.rejection, error: admission.rejection === 401 ? 'unauthorized' : 'forbidden' }
  }
  // Predictions read the owner's sessions and spend the owner's model tokens.
  if (admission.peer.principal.kind !== 'owner') return { status: 403, error: 'forbidden' }
  return null
}

function isJsonRequest(request) {
  return request.headers['content-type']?.split(';', 1)[0].trim().toLowerCase() === 'application/json'
}

/**
 * Read and validate one request body, resolving the live Session it names.
 * @returns `null` when the response was already written, a plan, or an error.
 */
async function planRequest(ctx, request, response) {
  const rejection = ownerRejection(ctx, request)
  if (rejection) return rejection

  if (request.method !== 'POST') {
    respond(response, 405, { suggestion: null, suggestions: [], reason: 'method-not-allowed' })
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
  if (body.mode !== undefined && body.mode !== 'next' && body.mode !== 'continue') return { status: 400, error: 'invalid-mode' }

  const sessionId = typeof body?.sessionId === 'string' ? body.sessionId : ''
  if (sessionId === '') return { status: 400, error: 'missing-session' }

  const session = ctx.sessions.get(sessionId)
  if (session === undefined) return { status: 200, error: 'session-not-live' }

  const mode = body?.mode === 'continue' ? 'continue' : 'next'
  const draft = mode === 'continue' && typeof body?.draft === 'string' ? body.draft.slice(-MAX_DRAFT_CHARS) : ''
  if (mode === 'continue' && draft.trim() === '') return { status: 200, error: 'no-draft' }

  const seq = Number(session.seq)
  return { sessionId, session, mode, draft, seq }
}

/**
 * Run one prediction, serving from or filling the bounded result cache.
 * @returns `{ items, reason }`.
 */
async function runPrediction(ctx, options, cache, inflight, plan, signals, onDelta) {
  const route = resolveRoute(ctx, plan.session, options)
  if (route === undefined) return { items: [], reason: 'no-route' }
  const key = JSON.stringify([plan.sessionId, plan.seq, plan.mode, plan.draft, route.provider, route.model])
  const remembered = cache.get(key)
  if (remembered !== undefined) {
    return { items: remembered.items, reason: undefined, cached: true }
  }

  // Identical requests share one model call. Each caller owns its own
  // cancellation: leaving drops only that caller, and the shared call is
  // aborted once nobody is left waiting for it.
  let shared = inflight.get(key)
  // A call everyone left is already cancelled; a new request starts afresh.
  if (shared !== undefined && shared.controller.signal.aborted) shared = undefined
  if (shared === undefined) {
    const controller = new AbortController()
    const created = { controller, listeners: new Set(), text: '', callers: 0 }
    created.promise = predict(ctx, options, plan.session, plan.mode, plan.draft, route, controller.signal, (text) => {
      created.text += text
      for (const listener of created.listeners) listener(text)
    }).then((result) => {
      if (result.items.length > 0 && !controller.signal.aborted) remember(cache, key, { items: result.items })
      return result
    }).finally(() => {
      if (inflight.get(key) === created) inflight.delete(key)
    })
    // Every caller may leave before it settles; its outcome is then unobserved.
    created.promise.catch(() => {})
    inflight.set(key, created)
    shared = created
  } else if (onDelta !== undefined && shared.text !== '') {
    // A late joiner first catches up on what has streamed so far.
    onDelta(shared.text)
  }
  return await joinShared(shared, joinSignals(signals), onDelta)
}

/** Wait for a shared call on behalf of one caller until it settles or that caller leaves. */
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
      if (shared.callers === 0) shared.controller.abort()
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

/**
 * Run one auxiliary model call over the transcript tail and tool activity.
 * @returns `{ items }` on success or `{ items: [], reason }` when none is usable.
 */
async function predict(ctx, options, session, mode, draft, route, signal, onDelta) {
  const built = buildPrompt(session, options, mode, draft)
  if (built === null) return { items: [], reason: 'no-conversation' }

  const system = (mode === 'continue' ? CONTINUE_SYSTEM_PROMPT : NEXT_SYSTEM_PROMPT).replace(
    '{max}',
    String(options.maxSuggestions),
  )
  const deadline = timedSignal(signal, options.timeoutMs)
  let text = ''
  let finish
  try {
    deadline.signal.throwIfAborted()
    const call = await ctx.llm.prepareCall(
      { provider: route.provider, model: route.model, maxTokens: options.maxOutputTokens },
      deadline.signal,
      (controls, model) => {
        const effort = selectEffort(model, options.reasoningEffort)
        return effort === undefined ? controls : { ...controls, reasoningEffort: effort }
      },
    )
    const messages = [{ role: 'user', content: [{ type: 'text', text: built.prompt }] }]
    for await (const chunk of call.stream({ ...call.config, messages, system, signal: deadline.signal })) {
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

  // A truncated answer still carries usable whole lines; every other terminal
  // outcome reports its own failure instead of looking like a missing stream.
  const failure = finishFailure(finish)
  if (failure !== undefined) return { items: [], reason: failure }
  if (finish.kind === 'max-tokens') text = text.slice(0, text.lastIndexOf('\n') + 1)

  const cue = mode === 'continue' ? CONTINUE_CUE : NEXT_CUE
  const items = normalizeCandidates(
    text,
    options.maxSuggestions,
    mode === 'continue' ? draft : '',
    cue,
    built.lastAssistant,
  )
  return items.length === 0 ? { items: [], reason: 'empty' } : { items }
}

/**
 * The llm service ends a failed or cancelled stream with a `finish` chunk whose
 * reason carries the normalized failure; only a missing terminal chunk is
 * genuinely "unfinished".
 */
function finishFailure(finish) {
  if (finish === undefined) return 'unfinished'
  if (finish.kind === 'stop' || finish.kind === 'max-tokens') return undefined
  const failure = finish.failure
  if (typeof failure?.message === 'string' && failure.message !== '') return shortReason(failure.message)
  if (typeof failure?.code === 'string' && failure.code !== '') return failure.code
  return typeof finish.kind === 'string' ? finish.kind : 'unfinished'
}

function shortReason(text) {
  return text.length > 200 ? `${text.slice(0, 200)}…` : text
}

/** Pick the requested effort when the model advertises it, else its lowest. */
function selectEffort(model, requested) {
  const efforts = model?.reasoning?.efforts
  if (!Array.isArray(efforts) || efforts.length === 0) return undefined
  const ids = efforts.map((effort) => effort?.id).filter((id) => typeof id === 'string' && id !== '')
  if (ids.length === 0) return undefined
  return requested !== '' && ids.includes(requested) ? requested : ids[0]
}

function remember(cache, key, entry) {
  cache.delete(key)
  cache.set(key, entry)
  if (cache.size <= 200) return
  const oldest = cache.keys().next()
  if (!oldest.done) cache.delete(oldest.value)
}

/** Prefer the route the Session already used, unless a fixed route is configured. */
function resolveRoute(ctx, session, options) {
  if (options.provider !== '' && options.model !== '') {
    return { provider: options.provider, model: options.model }
  }
  const route = session.requestHeader()?.config
  if (typeof route?.provider === 'string' && typeof route.model === 'string') return route
  const fallback = ctx.get('agentDefaultModel')?.currentSelection()
  if (typeof fallback?.provider === 'string' && typeof fallback.model === 'string') return fallback
  return undefined
}

/**
 * Render the conversation tail, recent tool activity, and (in continuation
 * mode) the draft as one bounded prompt.
 * @returns `null` when `next` mode has no completed assistant reply to follow,
 *   else `{ prompt, lastAssistant }`; `lastAssistant` is the agent's latest
 *   reply, so candidates that merely quote it back can be dropped.
 */
function buildPrompt(session, options, mode, draft) {
  const picked = []
  const notes = []
  const callsById = new Map()

  for (const message of session.deriveMessages()) {
    if (message === null || typeof message !== 'object') continue
    const blocks = Array.isArray(message.content) ? message.content : []

    if (message.role === 'user' || message.role === 'assistant') {
      const text = plainText(blocks)
      if (text !== '') {
        picked.push({ role: message.role, text: clip(text, 1_500) })
      }
      if (message.role === 'assistant' && options.maxToolNotes > 0) {
        for (const block of blocks) {
          if (block === null || typeof block !== 'object' || block.type !== 'tool-call') continue
          const note = {
            name: typeof block.name === 'string' ? block.name : 'tool',
            input: clip(typeof block.arguments === 'string' ? block.arguments : '', 400),
            result: '',
            failed: false,
          }
          notes.push(note)
          if (typeof block.id === 'string') callsById.set(block.id, note)
        }
      }
      continue
    }

    if (message.role === 'tool' && options.maxToolNotes > 0) {
      const text = clip(plainText(blocks), 500)
      const callId = typeof message.toolCallId === 'string' ? message.toolCallId : ''
      const note = callId !== '' ? callsById.get(callId) : undefined
      if (note !== undefined) {
        note.result = text
        note.failed = message.isError === true
      } else {
        notes.push({ name: 'tool', input: '', result: text, failed: message.isError === true })
      }
    }
  }

  // The next-message prediction follows the agent's latest reply; a trailing user
  // message (even when a tool-call-only assistant message follows it) means the
  // turn never produced a reply to follow up on.
  if (mode === 'next' && (picked.length === 0 || picked.at(-1)?.role !== 'assistant')) return null

  const tail = picked.slice(-options.maxMessages)
  const kept = []
  let budget = options.maxChars
  for (let index = tail.length - 1; index >= 0; index -= 1) {
    const message = tail[index]
    if (message.text.length > budget) {
      if (budget > 200) kept.unshift({ role: message.role, text: `…${message.text.slice(-budget)}` })
      break
    }
    budget -= message.text.length
    kept.unshift(message)
  }

  const lines = ['Conversation tail (oldest first):', JSON.stringify(kept)]
  const recent = options.maxToolNotes > 0 ? notes.slice(-options.maxToolNotes) : []
  if (recent.length > 0) {
    lines.push('', 'Recent tool activity (oldest first):')
    for (const note of recent) {
      const status = note.failed ? 'failed' : 'ok'
      const result = note.result === '' ? '' : ` result=${JSON.stringify(clip(note.result, 320))}`
      lines.push(`- ${note.name}(${clip(note.input, 320)}) -> ${status}${result}`)
    }
  }

  if (mode === 'continue') {
    lines.push('', 'Draft text ending at the caret:', JSON.stringify(draft), '', CONTINUE_CUE)
  } else {
    lines.push('', NEXT_CUE)
  }
  const lastAssistant = picked.filter((message) => message.role === 'assistant').at(-1)?.text ?? ''
  return { prompt: lines.join('\n'), lastAssistant }
}

function plainText(blocks) {
  return blocks
    .filter((block) => block !== null && typeof block === 'object' && block.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text)
    .join('\n')
    .trim()
}

function clip(text, maximum) {
  return text.length > maximum ? `${text.slice(0, maximum)}…` : text
}

/** Split model output into clean, de-duplicated, bounded candidates. */
function normalizeCandidates(text, maximum, draft, cue = '', lastAssistant = '') {
  const items = []
  const seen = new Set()
  const prefix = draft === '' ? '' : draft.trimEnd()
  const prefixLower = prefix.toLocaleLowerCase()
  const cueIdentity = identityOf(cue)
  // A long earlier reply is worth rejecting when the model copies it instead of
  // writing a new line; short replies like "Done" stay valid user messages.
  const echo = lastAssistant.replace(/\s+/gu, ' ').trim()
  const echoIdentity = echo.length >= ECHO_MIN_CHARS ? identityOf(echo) : ''

  for (const raw of text.split(/\r?\n/)) {
    // Keep whether the line began with whitespace: for a continuation the model
    // uses a leading space to say "the draft needs a separator here".
    const hadLeadingSpace = /^\s/u.test(raw)
    const line = raw
      .replace(/^(?:[-*•]|\d+[.)])\s+/u, '')
      .replace(/^user\s*:\s*/iu, '')
      .trim()
    if (line === '') continue

    let body = line
      .replace(/^["'`\u201c\u201d]+|["'`\u201c\u201d]+$/gu, '')
      .replace(/\s+/gu, ' ')
    if (body === '' || /^none$/iu.test(body)) continue

    if (prefixLower !== '' && body.toLocaleLowerCase().startsWith(prefixLower)) {
      // The model sometimes restates the draft before continuing it.
      body = body.slice(prefix.length).replace(/^\s+/u, ' ')
    } else if (draft !== '' && hadLeadingSpace && !/^\s/u.test(body)) {
      body = ` ${body}`
    }

    body = draft === '' ? body.trim() : body.replace(/\s+$/u, '')
    if (body.trim() === '') continue
    body = boundSuggestion(body)
    if (body === '') continue

    const identity = identityOf(body)
    if (isInstructionEcho(identity, cueIdentity)) continue
    if (echoIdentity !== '' && identity === echoIdentity) continue
    if (seen.has(identity)) continue
    seen.add(identity)
    items.push(body)
    if (items.length >= maximum) break
  }
  return items
}

/** Normalize a line for echo comparison: lowercase, no trailing punctuation. */
function identityOf(text) {
  return text.replace(/[.:!?]+$/u, '').trim().toLocaleLowerCase()
}

/** Drop the prompt's own labels and task line when the model echoes them. */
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

function readJsonBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    let settled = false
    const fail = (error) => {
      if (settled) return
      settled = true
      // Stop reading but leave the socket able to carry the error response.
      request.resume?.()
      reject(error)
    }
    request.on('data', (chunk) => {
      if (settled) return
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        fail(new Error('body-too-large'))
        return
      }
      chunks.push(chunk)
    })
    request.on('end', () => {
      if (settled) return
      settled = true
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch (error) {
        reject(error)
      }
    })
    request.on('error', fail)
    request.on('aborted', () => fail(new Error('request-aborted')))
    request.on('close', () => fail(new Error('request-closed')))
  })
}

function openStream(response) {
  response.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-store, no-transform',
    'x-accel-buffering': 'no',
  })
  response.flushHeaders?.()
}

function sendEvent(response, event) {
  if (response.writableEnded || response.destroyed) return
  response.write(`data: ${JSON.stringify(event)}\n\n`)
}

function closeStream(response) {
  if (response.writableEnded || response.destroyed) return
  response.end()
}

function watchDisconnect(response) {
  const controller = new AbortController()
  response.on('close', () => {
    if (!response.writableEnded) controller.abort()
  })
  return controller
}

function respond(response, status, payload) {
  if (response.writableEnded || response.headersSent === true) return
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  response.end(JSON.stringify(payload))
}

function joinSignals(signals) {
  if (typeof AbortSignal.any === 'function') return AbortSignal.any(signals)
  const controller = new AbortController()
  for (const signal of signals) {
    if (signal.aborted) {
      controller.abort()
      break
    }
    signal.addEventListener('abort', () => controller.abort(), { once: true })
  }
  return controller.signal
}

function timedSignal(signal, timeoutMs) {
  const controller = new AbortController()
  const abort = () => controller.abort()
  if (signal.aborted) controller.abort()
  else signal.addEventListener('abort', abort, { once: true })
  const timer = setTimeout(abort, timeoutMs)
  return {
    signal: controller.signal,
    dispose() {
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
    },
  }
}
