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
} from './transport.js'

export const PREDICT_ENDPOINT = '/enhance-prompt/predict'
export const PREDICT_STREAM_ENDPOINT = '/enhance-prompt/predict/v2'

const MAX_DRAFT_CHARS = 4_000
const NEXT_CUE = "Predict the user's next message."
const CONTINUE_CUE = 'Write only the continuation text.'
const PROMPT_LABELS = [
  'conversation tail (oldest first)',
  'recent tool activity (oldest first)',
  'draft text ending at the caret',
]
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

export function registerPredict(ctx, state) {
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: PREDICT_ENDPOINT,
    handler: (request, response) => serveJson(ctx, state, request, response),
  }))

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: PREDICT_STREAM_ENDPOINT,
    handler: (request, response) => serveStream(ctx, state, request, response),
  }))
}

export function disposePredict(state) {
  for (const shared of state.predictInflight.values()) shared.controller.abort(new Error('disposed'))
  state.predictInflight.clear()
  state.predictCache.clear()
}

async function serveJson(ctx, state, request, response) {
  const options = state.options.predict
  try {
    const plan = await planRequest(ctx, request, response)
    if (plan === null) return
    if (plan.error !== undefined) {
      respondJson(response, plan.status, { suggestion: null, suggestions: [], reason: plan.error })
      return
    }

    const disconnect = watchDisconnect(response)
    try {
      const result = await runPrediction(ctx, state, options, plan, [disconnect.signal])
      if (disconnect.signal.aborted) return
      respondJson(response, 200, {
        suggestion: result.items[0] ?? null,
        suggestions: result.items,
        reason: result.reason,
        cached: result.cached === true,
      })
    } catch (error) {
      if (disconnect.signal.aborted) return
      respondJson(response, 200, { suggestion: null, suggestions: [], reason: describeError(error) })
    }
  } catch (error) {
    respondJson(response, 500, { suggestion: null, suggestions: [], reason: describeError(error) })
  }
}

async function serveStream(ctx, state, request, response) {
  const options = state.options.predict
  try {
    const plan = await planRequest(ctx, request, response)
    if (plan === null) return
    if (plan.error !== undefined) {
      respondJson(response, plan.status, { suggestion: null, suggestions: [], reason: plan.error })
      return
    }

    const disconnect = watchDisconnect(response)
    openStream(response)
    try {
      sendEvent(response, { type: 'meta', mode: plan.mode })
      const result = await runPrediction(ctx, state, options, plan, [disconnect.signal], (text) => {
        if (!disconnect.signal.aborted) sendEvent(response, { type: 'delta', text })
      })
      if (disconnect.signal.aborted) return
      if (result.reason !== undefined && result.items.length === 0) {
        sendEvent(response, { type: 'error', reason: result.reason })
      } else {
        sendEvent(response, { type: 'done', items: result.items, cached: result.cached === true })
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

async function planRequest(ctx, request, response) {
  const rejection = ownerRejection(ctx, request)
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
  if (body.mode !== undefined && body.mode !== 'next' && body.mode !== 'continue') {
    return { status: 400, error: 'invalid-mode' }
  }

  const sessionId = typeof body.sessionId === 'string' ? body.sessionId : ''
  if (sessionId === '') return { status: 400, error: 'missing-session' }

  const session = ctx.sessions.get(sessionId)
  if (session === undefined) return { status: 200, error: 'session-not-live' }

  const mode = body.mode === 'continue' ? 'continue' : 'next'
  const draft = mode === 'continue' && typeof body.draft === 'string' ? body.draft.slice(-MAX_DRAFT_CHARS) : ''
  if (mode === 'continue' && draft.trim() === '') return { status: 200, error: 'no-draft' }

  return { sessionId, session, mode, draft, seq: Number(session.seq) }
}

async function runPrediction(ctx, state, options, plan, signals, onDelta) {
  if (options.enabled === false) return { items: [], reason: 'disabled' }
  if (plan.mode === 'next' && options.nextEnabled === false) return { items: [], reason: 'disabled' }
  if (plan.mode === 'continue' && options.continueEnabled === false) return { items: [], reason: 'disabled' }
  const route = resolveRoute(ctx, plan.session, options)
  if (route === undefined) return { items: [], reason: 'no-route' }
  const key = JSON.stringify([plan.sessionId, plan.seq, plan.mode, plan.draft, route.provider, route.model])
  const remembered = state.predictCache.get(key)
  if (remembered !== undefined) {
    return { items: remembered.items, reason: undefined, cached: true }
  }

  let shared = state.predictInflight.get(key)
  if (shared !== undefined && shared.controller.signal.aborted) shared = undefined
  if (shared === undefined) {
    const controller = new AbortController()
    const created = { controller, listeners: new Set(), text: '', callers: 0 }
    created.promise = predict(ctx, options, plan.session, plan.mode, plan.draft, route, controller.signal, (text) => {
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
        const effort = selectPredictEffort(model, options.reasoningEffort)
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

function finishFailure(finish) {
  if (finish === undefined) return 'unfinished'
  if (finish.kind === 'stop' || finish.kind === 'max-tokens') return undefined
  const failure = finish.failure
  if (typeof failure?.message === 'string' && failure.message !== '') return shortReason(failure.message)
  if (typeof failure?.code === 'string' && failure.code !== '') return failure.code
  return typeof finish.kind === 'string' ? finish.kind : 'unfinished'
}

export function selectPredictEffort(model, requested) {
  const efforts = model?.reasoning?.efforts
  if (!Array.isArray(efforts) || efforts.length === 0) return undefined
  const ids = efforts.map((effort) => effort?.id).filter((id) => typeof id === 'string' && id !== '')
  if (ids.length === 0) return undefined
  if (requested !== '' && ids.includes(requested)) return requested
  for (const fallback of ['off', 'minimal', 'low', 'medium', 'high', 'max']) {
    if (ids.includes(fallback)) return fallback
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

function isRoute(value) {
  return typeof value?.provider === 'string'
    && value.provider !== ''
    && typeof value.model === 'string'
    && value.model !== ''
}

export function buildPrompt(session, options, mode, draft) {
  const picked = []
  const notes = []
  const callsById = new Map()

  for (const message of session.deriveMessages()) {
    if (message === null || typeof message !== 'object') continue
    const blocks = Array.isArray(message.content) ? message.content : []

    if (message.role === 'user' || message.role === 'assistant') {
      const text = plainText(blocks)
      if (text !== '') picked.push({ role: message.role, text: clip(text, 1_500) })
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

export function normalizeCandidates(text, maximum, draft, cue = '', lastAssistant = '') {
  const items = []
  const seen = new Set()
  const prefix = draft === '' ? '' : draft.trimEnd()
  const prefixLower = prefix.toLocaleLowerCase()
  const cueIdentity = identityOf(cue)
  const echo = lastAssistant.replace(/\s+/gu, ' ').trim()
  const echoIdentity = echo.length >= ECHO_MIN_CHARS ? identityOf(echo) : ''

  for (const raw of text.split(/\r?\n/)) {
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
  NEXT_SYSTEM_PROMPT,
  CONTINUE_SYSTEM_PROMPT,
  buildPrompt,
  normalizeCandidates,
  selectPredictEffort,
  finishFailure,
}
