import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'

import { apply, __testing } from '../upstream/index.js'

const { PREDICT_INSTRUCTIONS, normalizeCandidates, buildPredictionRequest, selectPredictEffort, finishFailure } = __testing

const MULTILINE_CANDIDATE = '提交，然后对这次提交进行一下 /code-review 等待审查全部完成后，请自行核验审查结果：\n 1. 识别并剔除其中不正确、过度纠结、完全不必要的条目。\n 2. 对剩余确有必要的条目完成修复，然后提交。'

class TestResponse extends EventEmitter {
  constructor() {
    super()
    this.status = undefined
    this.headers = undefined
    this.chunks = []
    this.headersSent = false
    this.writableEnded = false
    this.destroyed = false
  }

  writeHead(status, headers) {
    this.status = status
    this.headers = headers
    this.headersSent = true
  }

  flushHeaders() {}

  write(chunk) {
    this.chunks.push(String(chunk))
    return true
  }

  end(body) {
    if (body !== undefined) this.chunks.push(String(body))
    this.writableEnded = true
  }
}

function createRequest(body, { method = 'POST', contentType = 'application/json' } = {}) {
  const request = new EventEmitter()
  request.method = method
  request.headers = contentType === null ? {} : { 'content-type': contentType }
  request.resume = () => {}
  request.send = () => {
    if (body !== undefined) {
      request.emit('data', Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)))
    }
    request.emit('end')
  }
  return request
}

function sessionOf(messages, seq = 1, {
  config = { provider: 'mock', model: 'mock-model', reasoningEffort: 'high', maxTokens: 4096 },
  tools = [{ name: 'read', description: 'Read a file', parameters: { type: 'object' } }],
  toolHistory = { tools: [], updates: [] },
} = {}) {
  return {
    id: 's1',
    seq,
    requestHeader: () => ({ config, tools }),
    toolHistory: () => toolHistory,
    deriveMessages: () => messages,
  }
}

function mount({
  config = {},
  session = sessionOf([
    { role: 'user', content: [{ type: 'text', text: 'hello' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'hi there' }] },
  ]),
  prepareCall,
  listModels,
  admission = { peer: { principal: { kind: 'owner' } } },
} = {}) {
  const routes = new Map()
  const listeners = new Map()
  const ctx = {
    effect(fn) {
      const cleanup = fn()
      return typeof cleanup === 'function' ? cleanup : () => {}
    },
    webServer: {
      register(route) {
        routes.set(route.path, route.handler)
        return () => routes.delete(route.path)
      },
    },
    connection: { admit: () => admission },
    llm: { prepareCall, ...listModels === undefined ? {} : { listModels } },
    sessions: { get: () => session },
    get: () => undefined,
    on(event, listener) {
      const list = listeners.get(event) ?? []
      list.push(listener)
      listeners.set(event, list)
      return () => {}
    },
  }
  apply(ctx, config)
  routes.listeners = listeners
  return routes
}

async function call(routes, path, body, options) {
  const request = createRequest(body, options)
  const response = new TestResponse()
  const pending = routes.get(path)(request, response)
  request.send()
  await pending
  return response
}

function emitTurnEnd(routes, session, turn, reason = { kind: 'completed' }) {
  for (const listener of routes.listeners.get('session/event') ?? []) {
    listener(session, { type: 'turn/end', data: { turn, reason } })
  }
}

function emitSessionEvent(routes, session, type, data) {
  const seq = session.seq
  session.seq = seq + 1
  for (const listener of routes.listeners.get('session/event') ?? []) {
    listener(session, { type, seq, time: Date.now(), data })
  }
}

function emitAssistantMessage(routes, session, turn, content = [{ type: 'text', text: 'hi there' }], extra = {}) {
  emitSessionEvent(routes, session, 'assistant/message', {
    turn,
    step: 1,
    message: { role: 'assistant', content },
    stream: [],
    ...extra,
  })
}

function streamCall(text, capture) {
  return async (options) => {
    let streamed = false
    return {
      config: options,
      async *stream(request) {
        if (streamed) {
          const error = new Error('prepared call already streamed')
          error.code = 'INVALID_PREPARED_CALL'
          throw error
        }
        streamed = true
        if (capture !== undefined) capture.request = request
        yield { type: 'text-delta', text }
        yield { type: 'finish', reason: { kind: 'stop' } }
      },
    }
  }
}

async function predictionState(routes, sessionId = 's1') {
  const response = await call(routes, '/enhance-prompt/prediction', { sessionId })
  return JSON.parse(response.chunks.join(''))
}

async function waitForPrediction(routes, sessionId = 's1') {
  const started = Date.now()
  while (Date.now() - started < 500) {
    const state = await predictionState(routes, sessionId)
    if (state.status !== 'waiting' && state.status !== 'pending') return state
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
  throw new Error('prediction did not settle')
}

test('only the state route remains for reading persisted predictions', () => {
  const routes = mount({ prepareCall: streamCall('x\n') })
  assert.deepEqual([...routes.keys()].sort(), [
    '/enhance-prompt/models',
    '/enhance-prompt/prediction',
    '/enhance-prompt/settings',
    '/enhance-prompt/v1',
  ])
  assert.equal(routes.has('/enhance-prompt/predict'), false)
  assert.equal(routes.has('/enhance-prompt/predict/v2'), false)
})

test('ACP prediction keeps the parent id without taking over its chat', async () => {
  const capture = {}
  const session = sessionOf([{ role: 'assistant', content: [{ type: 'text', text: 'hello' }] }], 1, {
    config: { provider: 'antigravity-acp', model: 'gemini-helium' },
  })
  const routes = mount({ session, prepareCall: streamCall('Hello again', capture) })
  emitTurnEnd(routes, session, 1)
  await waitForPrediction(routes)
  assert.equal(capture.request.sessionId, 's1')
  assert.equal(capture.request.purpose, 'prompt-predict')
})

function acpSession() {
  return sessionOf([{ role: 'assistant', content: [{ type: 'text', text: 'answer' }] }], 1, {
    config: { provider: 'antigravity-acp', model: 'gemini-helium' },
  })
}

async function holdReport(routes, sessionId = 's1', purpose = 'timeline-report') {
  const [observe] = routes.listeners.get('llm/stream') ?? [(_request, next) => next()]
  const request = { provider: 'antigravity-acp', sessionId, purpose, messages: [{}, {}] }
  const iterator = observe(request, async function* () { yield { type: 'text-delta', text: 'progress' } })[Symbol.asyncIterator]()
  assert.equal((await iterator.next()).value.text, 'progress')
  return iterator
}

test('ACP prediction gets its full inference deadline after a report and accepts its non-chat event', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const session = acpSession()
  let calls = 0
  const routes = mount({ session, prepareCall: async (options, signal) => {
    calls++
    await new Promise(resolve => setTimeout(resolve, 9200))
    signal.throwIfAborted()
    return streamCall('Follow up')(options)
  } })
  const report = await holdReport(routes)
  emitTurnEnd(routes, session, 1)
  await new Promise(resolve => setImmediate(resolve))
  t.mock.timers.tick(17200)
  assert.equal(calls, 0)
  assert.equal((await predictionState(routes)).status, 'pending')
  await report.return()
  session.seq++
  for (const fn of routes.listeners.get('session/event')) fn(session, { type: 'plugin:timeline/report', seq: 1 })
  await new Promise(resolve => setImmediate(resolve))
  t.mock.timers.tick(9200)
  await new Promise(resolve => setImmediate(resolve))
  assert.deepEqual(await predictionState(routes), { status: 'ready', turn: 1, items: ['Follow up'] })
  assert.equal(calls, 1)
})

test('a new turn discards the queued ACP suggestion without hitting the model', async () => {
  const session = acpSession()
  const capture = {}
  const routes = mount({ session, prepareCall: streamCall('Obsolete', capture) })
  const report = await holdReport(routes)
  emitTurnEnd(routes, session, 1)
  await new Promise(resolve => setImmediate(resolve))
  for (const fn of routes.listeners.get('session/event')) fn(session, { type: 'turn/start', data: { turn: 2 } })
  await report.return()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(capture.request, undefined)
  emitTurnEnd(routes, session, 2)
  assert.equal((await waitForPrediction(routes)).status, 'ready')
})

test('the queue is bounded and a stuck ACP helper never dispatches a late prediction', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const session = acpSession()
  const capture = {}
  const routes = mount({ session, prepareCall: streamCall('Stale', capture) })
  const report = await holdReport(routes)
  emitTurnEnd(routes, session, 1)
  await new Promise(resolve => setImmediate(resolve))
  t.mock.timers.tick(25_001)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal((await predictionState(routes)).status, 'none')
  await report.return()
  assert.equal(capture.request, undefined)
})

test('actual ACP inference timeouts are still errors', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const session = acpSession()
  const routes = mount({ session, prepareCall: (_, signal) => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true })
  }) })
  emitTurnEnd(routes, session, 1)
  await new Promise(resolve => setImmediate(resolve))
  t.mock.timers.tick(20_001)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal((await predictionState(routes)).status, 'pending')
  t.mock.timers.tick(40_000)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal((await predictionState(routes)).status, 'error')
})

test('an enhancement and a report both have to release the session before prediction', async () => {
  const session = acpSession()
  const capture = {}
  const routes = mount({ session, prepareCall: streamCall('Done', capture) })
  const report = await holdReport(routes)
  const enhancement = await holdReport(routes, 's1', 'prompt-enhance')
  emitTurnEnd(routes, session, 1)
  await report.return()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(capture.request, undefined)
  await enhancement.return()
  assert.equal((await waitForPrediction(routes)).status, 'ready')
})

test('other sessions and ordinary models can predict during an ACP report', async () => {
  for (const sameSession of [false, true]) {
    const session = acpSession()
    if (sameSession) session.requestHeader = () => ({ config: { provider: 'mock', model: 'm' } })
    const routes = mount({ session, prepareCall: streamCall('Independent') })
    const report = await holdReport(routes, sameSession ? 's1' : 'other')
    emitTurnEnd(routes, session, 1)
    assert.equal((await waitForPrediction(routes)).status, 'ready')
    await report.return()
  }
})

test('host prediction reuses the session prefix and appends the next-message instruction', async () => {
  let calls = 0
  const capture = {}
  const messages = [
    { role: 'system', content: [{ type: 'text', text: 'You are the main agent.' }] },
    { role: 'user', content: [{ type: 'text', text: 'hello' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'hi there' }] },
  ]
  const session = sessionOf(messages, 4)
  const routes = mount({
    session,
    config: { predict: { maxSuggestions: 2 } },
    prepareCall: (options) => {
      calls += 1
      return streamCall('<candidate>Try this</candidate>\n<candidate>Second idea</candidate>\n', capture)(options)
    },
  })

  emitTurnEnd(routes, session, 2)
  assert.deepEqual(await waitForPrediction(routes), {
    status: 'ready',
    turn: 2,
    items: ['Try this', 'Second idea'],
  })
  assert.deepEqual(await predictionState(routes), {
    status: 'ready',
    turn: 2,
    items: ['Try this', 'Second idea'],
  })
  assert.equal(calls, 1)
  assert.equal(capture.request.system, undefined)
  assert.equal(capture.request.purpose, 'prompt-predict')
  assert.equal(capture.request.provider, 'mock')
  assert.equal(capture.request.model, 'mock-model')
  assert.equal(capture.request.reasoningEffort, 'high')
  assert.equal(capture.request.maxTokens, 4096)
  assert.equal(capture.request.sessionId, 's1')
  assert.deepEqual(capture.request.tools, [{ name: 'read', description: 'Read a file', parameters: { type: 'object' } }])
  assert.deepEqual(capture.request.toolHistory, { tools: [], updates: [] })
  assert.deepEqual(capture.request.messages.slice(0, -1), messages)
  assert.equal(capture.request.messages.length, 4)
  assert.equal(capture.request.messages.at(-1).role, 'user')
  assert.match(capture.request.messages.at(-1).content[0].text, /follow-up suggestion engine/)
  assert.match(capture.request.messages.at(-1).content[0].text, /Predict the user's next message\./)
})

test('follow mode preserves every header control even when the effort catalog changes', async () => {
  const config = { provider: 'p', model: 'm', maxTokens: 3333, temperature: 0, stop: ['A', 'B'], reasoningEffort: 'high' }
  const session = sessionOf([{ role: 'assistant', content: [{ type: 'text', text: 'answer' }] }], 2, { config })
  const capture = {}
  const routes = mount({ session, prepareCall: (options, signal, configure) => {
    const { provider, model, ...controls } = options
    const proposed = configure?.(controls, { reasoning: { efforts: [{ id: 'low' }] } }) ?? controls
    capture.proposal = { provider, model, ...proposed }
    return streamCall('ready', capture)(capture.proposal)
  } })
  emitTurnEnd(routes, session, 1)
  assert.equal((await waitForPrediction(routes)).status, 'ready')
  assert.deepEqual(capture.proposal, config)
})

test('a session advancing during storage cannot lend its prefix to an older prediction', async () => {
  const session = sessionOf([{ role: 'assistant', content: [{ type: 'text', text: 'answer' }] }])
  let calls = 0
  const routes = mount({ session, prepareCall: options => { calls++; return streamCall('wrong')(options) } })
  emitTurnEnd(routes, session, 1)
  session.seq++
  assert.equal((await waitForPrediction(routes)).status, 'none')
  assert.equal(calls, 0)
})

test('a custom prediction route keeps its configured output cap', async () => {
  const capture = {}
  const session = sessionOf([
    { role: 'user', content: [{ type: 'text', text: 'hello' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'hi there' }] },
  ], 4)
  const routes = mount({
    session,
    config: { predict: { provider: 'custom-p', model: 'custom-m', maxOutputTokens: 100 } },
    prepareCall: (options) => streamCall('Custom\n', capture)(options),
  })
  emitTurnEnd(routes, session, 2)
  assert.deepEqual(await waitForPrediction(routes), { status: 'ready', turn: 2, items: ['Custom'] })
  assert.equal(capture.request.provider, 'custom-p')
  assert.equal(capture.request.model, 'custom-m')
  assert.equal(capture.request.maxTokens, 100)
  assert.equal(capture.request.reasoningEffort, undefined)
})

test('a custom prediction model inherits supported session effort unless overridden', async () => {
  for (const [reasoningEffort, supported, expected] of [
    ['', ['low', 'high'], 'high'],
    ['', ['low'], undefined],
    ['low', ['low', 'high'], 'low'],
  ]) {
    const capture = {}
    const session = sessionOf([
      { role: 'user', content: [{ type: 'text', text: 'hello' }] },
      { role: 'assistant', content: [{ type: 'text', text: 'hi' }] },
    ], 4)
    const routes = mount({
      session,
      config: { predict: { provider: 'custom', model: 'other', reasoningEffort } },
      prepareCall: (options, signal, configure) => {
        const controls = configure({}, { reasoning: { efforts: supported.map((id) => ({ id })) } })
        return streamCall('Custom\n', capture)({ ...options, ...controls })
      },
    })
    emitTurnEnd(routes, session, 2)
    assert.equal((await waitForPrediction(routes)).status, 'ready')
    assert.equal(capture.request.reasoningEffort, expected)
  }
})

test('prediction state endpoint validates requests and is owner-only', async () => {
  const routes = mount({ prepareCall: streamCall('x\n') })
  assert.deepEqual(await predictionState(routes, 's1'), { status: 'idle', turn: 0, items: [] })

  const missing = await call(routes, '/enhance-prompt/prediction', {})
  assert.equal(missing.status, 400)
  const wrongType = await call(routes, '/enhance-prompt/prediction', undefined, { contentType: 'text/plain' })
  assert.equal(wrongType.status, 415)
  const wrongMethod = await call(routes, '/enhance-prompt/prediction', { sessionId: 's1' }, { method: 'GET' })
  assert.equal(wrongMethod.status, 405)
  const tooLarge = await call(routes, '/enhance-prompt/prediction', 'x'.repeat(256 * 1024 + 1))
  assert.equal(tooLarge.status, 413)
  assert.equal(JSON.parse(tooLarge.chunks.join('')).reason, 'body-too-large')

  const anonymous = mount({ admission: { rejection: 401 }, prepareCall: streamCall('x\n') })
  const unauthorized = await call(anonymous, '/enhance-prompt/prediction', { sessionId: 's1' })
  assert.equal(unauthorized.status, 401)
  assert.equal(JSON.parse(unauthorized.chunks.join('')).reason, 'unauthorized')

  const guest = mount({ admission: { peer: { principal: { kind: 'guest' } } }, prepareCall: streamCall('x\n') })
  const forbidden = await call(guest, '/enhance-prompt/prediction', { sessionId: 's1' })
  assert.equal(forbidden.status, 403)
  assert.equal(JSON.parse(forbidden.chunks.join('')).reason, 'forbidden')
})

test('an empty Session route settles as none without calling the model', async () => {
  let calls = 0
  const session = sessionOf([
    { role: 'user', content: [{ type: 'text', text: 'hello' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'hi there' }] },
  ], 4, { config: { provider: '', model: '' } })
  const routes = mount({
    session,
    prepareCall: (options) => {
      calls += 1
      return streamCall('x\n')(options)
    },
  })
  emitTurnEnd(routes, session, 1)
  assert.deepEqual(await waitForPrediction(routes), { status: 'none', turn: 1, items: [] })
  assert.equal(calls, 0)
})

test('candidate normalisation keeps messages intact and filters NONE and echoes', () => {
  assert.deepEqual(normalizeCandidates(' 完整消息 ', 1), ['完整消息'])
  assert.deepEqual(normalizeCandidates('NONE', 5), [])
  assert.deepEqual(
    normalizeCandidates('A long assistant reply that is at least forty characters long\n', 5, '', 'A long assistant reply that is at least forty characters long'),
    [],
  )
  assert.deepEqual(normalizeCandidates('first\nsecond\nthird\n', 2), ['first\nsecond\nthird'])
})

test('candidate normalisation keeps complete multiline messages and tagged candidates', () => {
  assert.deepEqual(normalizeCandidates(MULTILINE_CANDIDATE, 1), [MULTILINE_CANDIDATE])
  assert.deepEqual(normalizeCandidates('第一条\n第二条\n第三条', 5), ['第一条\n第二条\n第三条'])
  assert.deepEqual(
    normalizeCandidates(`<candidate>${MULTILINE_CANDIDATE}</candidate>\n<candidate>第二条\n第二行</candidate>`, 5),
    [MULTILINE_CANDIDATE, '第二条\n第二行'],
  )
  assert.deepEqual(normalizeCandidates('<candidate>NONE</candidate><candidate>好</candidate>', 5), ['好'])
  assert.deepEqual(normalizeCandidates('<candidate>被截断的候选', 1), [])
  assert.deepEqual(normalizeCandidates('<candidate>user: 完整消息</candidate>', 1), ['user: 完整消息'])
  assert.deepEqual(normalizeCandidates('<candidate>"完整消息"</candidate>', 1), ['"完整消息"'])
  const echoed = '一'.repeat(20) + '\n' + '二'.repeat(20)
  assert.deepEqual(normalizeCandidates(echoed, 1, '', echoed), [])
  assert.deepEqual(normalizeCandidates('a'.repeat(700), 1), ['a'.repeat(700)])
})

test('the prediction instruction asks for complete messages and drops the word cap', () => {
  assert.match(PREDICT_INSTRUCTIONS, /<candidate>/)
  assert.doesNotMatch(PREDICT_INSTRUCTIONS, /20 words|one per line|At most/i)
})

test('the prediction instruction asks for one next user message and alternative candidates only', () => {
  assert.match(PREDICT_INSTRUCTIONS, /single next message/)
  assert.doesNotMatch(PREDICT_INSTRUCTIONS, /next messages|messages the USER is most likely/)
  assert.match(PREDICT_INSTRUCTIONS, /alternative versions of that one next user message/)
  assert.match(PREDICT_INSTRUCTIONS, /Never write assistant replies, simulated dialogue, or later user turns/)
  assert.doesNotMatch(PREDICT_INSTRUCTIONS, /assistant messages|next assistant/)
  assert.match(PREDICT_INSTRUCTIONS, /Focus on the newest messages first/)
  assert.match(PREDICT_INSTRUCTIONS, /widen backward to earlier recent messages/)
  assert.doesNotMatch(PREDICT_INSTRUCTIONS, /revive an earlier topic/)
})

test('buildPredictionRequest keeps the full prefix and appends the instruction', () => {
  const messages = [
    { role: 'system', content: [{ type: 'text', text: 'You are the main agent.' }] },
    { role: 'user', content: [{ type: 'text', text: 'hello' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'hi there' }] },
  ]
  const tools = [{ name: 'read', description: 'Read a file', parameters: { type: 'object' } }]
  const toolHistory = { tools: [], updates: [] }
  const built = buildPredictionRequest({
    deriveMessages: () => messages,
    requestHeader: () => ({ config: { provider: 'mock', model: 'mock-model' }, tools }),
    toolHistory: () => toolHistory,
  }, { maxSuggestions: 2 })

  assert.equal(built.messages.length, 4)
  assert.deepEqual(built.messages.slice(0, 3), messages)
  assert.equal(built.messages[3].role, 'user')
  assert.match(built.messages[3].content[0].text, /Return up to 2 candidates/)
  assert.match(built.messages[3].content[0].text, /Predict the user's next message\./)
  assert.equal(built.lastAssistant, 'hi there')
  assert.deepEqual(built.tools, tools)
  assert.deepEqual(built.toolHistory, toolHistory)

  assert.equal(buildPredictionRequest({ deriveMessages: () => [{ role: 'user', content: [{ type: 'text', text: 'hello' }] }] }), null)
  assert.equal(buildPredictionRequest({ deriveMessages: () => [{ role: 'assistant', content: [] }] }), null)
  assert.equal(buildPredictionRequest({ deriveMessages: () => [{ role: 'assistant', content: [{ type: 'tool-call', id: '1', name: 'read', arguments: '{}' }] }] }), null)
})

test('prediction effort picks the requested level or the lowest, including xhigh', () => {
  const model = { reasoning: { efforts: [{ id: 'off' }, { id: 'low' }, { id: 'high' }] } }
  assert.equal(selectPredictEffort(model, 'high'), 'high')
  assert.equal(selectPredictEffort(model, '', 'high'), 'high')
  assert.equal(selectPredictEffort(model, ''), undefined)
  assert.equal(selectPredictEffort({}, 'high'), undefined)
  assert.equal(selectPredictEffort({ reasoning: { efforts: [{ id: 'xhigh' }, { id: 'max' }] } }, 'low'), 'xhigh')
  assert.equal(selectPredictEffort({ reasoning: { efforts: [{ id: 'off' }, { id: 'xhigh' }] } }, 'xhigh'), 'xhigh')
  assert.equal(finishFailure(undefined), 'unfinished')
  assert.equal(finishFailure({ kind: 'stop' }), undefined)
  assert.equal(finishFailure({ kind: 'error', failure: { code: 'X', message: 'boom' } }), 'boom')
})

test('the master switch disables predictions on the host', async () => {
  let calls = 0
  const session = sessionOf([
    { role: 'user', content: [{ type: 'text', text: 'hello' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'hi there' }] },
  ], 4)
  const routes = mount({
    session,
    config: { predict: { enabled: false } },
    prepareCall: (options) => {
      calls += 1
      return streamCall('x\n')(options)
    },
  })
  emitTurnEnd(routes, session, 1)
  assert.deepEqual(await predictionState(routes), { status: 'idle', turn: 1, items: [] })
  assert.equal(calls, 0)
})

test('a completed turn triggers exactly one host prediction without any client request', async () => {
  let calls = 0
  const session = sessionOf([
    { role: 'user', content: [{ type: 'text', text: 'hello' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'hi there' }] },
  ], 4)
  const routes = mount({
    session,
    prepareCall: (options) => {
      calls += 1
      return streamCall('Try this\n')(options)
    },
  })

  emitTurnEnd(routes, session, 2)
  emitTurnEnd(routes, session, 2)

  const state = await waitForPrediction(routes)
  assert.deepEqual(state, { status: 'ready', turn: 2, items: ['Try this'] })
  assert.equal(calls, 1)
})

test('host prediction keeps a complete multiline candidate and sends the tagged instruction', async () => {
  const capture = {}
  const session = sessionOf([
    { role: 'user', content: [{ type: 'text', text: 'hello' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'hi there' }] },
  ], 4)
  const full = MULTILINE_CANDIDATE
  const routes = mount({
    session,
    prepareCall: (options) => streamCall(`<candidate>${full}</candidate>\n`, capture)(options),
  })
  emitTurnEnd(routes, session, 2)
  assert.deepEqual(await waitForPrediction(routes), { status: 'ready', turn: 2, items: [full] })
  const instruction = capture.request.messages.at(-1).content[0].text
  assert.match(instruction, /<candidate>/)
  assert.doesNotMatch(instruction, /20 words/)
})

test('a finished assistant message starts one host prediction before turn/end', async () => {
  let calls = 0
  const session = sessionOf([
    { role: 'user', content: [{ type: 'text', text: 'hello' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'hi there' }] },
  ], 4)
  const routes = mount({
    session,
    prepareCall: (options) => {
      calls += 1
      return streamCall('Next step\n')(options)
    },
  })

  emitAssistantMessage(routes, session, 2)
  const state = await waitForPrediction(routes)
  assert.deepEqual(state, { status: 'ready', turn: 2, items: ['Next step'] })
  assert.equal(calls, 1)
})

test('step and turn bookkeeping events after an assistant message do not cancel its prediction', async () => {
  let calls = 0
  const session = sessionOf([
    { role: 'user', content: [{ type: 'text', text: 'hello' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'hi there' }] },
  ], 4)
  const routes = mount({
    session,
    prepareCall: (options) => {
      calls += 1
      return streamCall('After bookkeeping\n')(options)
    },
  })

  emitAssistantMessage(routes, session, 2)
  emitSessionEvent(routes, session, 'step/end', { turn: 2, step: 1 })
  emitSessionEvent(routes, session, 'turn/end', { turn: 2, reason: { kind: 'completed' } })
  assert.deepEqual(await waitForPrediction(routes), { status: 'ready', turn: 2, items: ['After bookkeeping'] })
  assert.equal(calls, 1)
})

test('only a prose assistant message without tool calls can start the turn prediction', () => {
  const eligible = __testing.shouldPredictAssistantMessage
  assert.equal(eligible({ data: { message: { content: [{ type: 'text', text: 'hi' }] } } }), true)
  assert.equal(eligible({ data: { message: { content: [{ type: 'text', text: '  ' }] } } }), false)
  assert.equal(eligible({ data: { message: { content: [{ type: 'tool-call', id: '1', name: 'read', arguments: '{}' }] } } }), false)
  assert.equal(eligible({ data: { message: { content: [{ type: 'text', text: 'hi' }, { type: 'tool-call', id: '1', name: 'read', arguments: '{}' }] } } }), false)
  assert.equal(eligible({ data: { interrupted: true, message: { content: [{ type: 'text', text: 'partial' }] } } }), false)
  assert.equal(eligible({}), false)
})

test('a failed prediction is persisted as an error state', async () => {
  const session = sessionOf([
    { role: 'user', content: [{ type: 'text', text: 'hello' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'hi there' }] },
  ], 4)
  const routes = mount({
    session,
    prepareCall: () => {
      throw new Error('provider exploded')
    },
  })

  emitTurnEnd(routes, session, 1)
  assert.deepEqual(await waitForPrediction(routes), {
    status: 'error', turn: 1, items: [], reason: 'provider exploded',
  })
})

test('non-completed turns persist a settled empty state and never call the model', async () => {
  let calls = 0
  const session = sessionOf([
    { role: 'user', content: [{ type: 'text', text: 'hello' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'hi there' }] },
  ], 4)
  const routes = mount({
    session,
    prepareCall: (options) => {
      calls += 1
      return streamCall('x\n')(options)
    },
  })

  emitTurnEnd(routes, session, 3, { kind: 'aborted', reason: { kind: 'user' } })
  assert.deepEqual(await waitForPrediction(routes), { status: 'none', turn: 3, items: [] })
  assert.equal(calls, 0)
})

test('the state endpoint does not keep old unpredicted turns waiting', async () => {
  const session = sessionOf([
    { role: 'user', content: [{ type: 'text', text: 'hello' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'hi there' }] },
  ], 4)
  session.snapshotEvents = () => [{ type: 'turn/end', data: { turn: 7 }, time: Date.now() - 60_000 }]
  const routes = mount({ session, prepareCall: streamCall('x\n') })
  assert.deepEqual(await predictionState(routes), { status: 'idle', turn: 7, items: [] })
})

test('the state endpoint does not return a prediction whose turn is beyond the current turn', async () => {
  const session = sessionOf([
    { role: 'user', content: [{ type: 'text', text: 'hello' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'hi there' }] },
  ], 4)
  const routes = mount({ session, prepareCall: streamCall('Future suggestion\n') })
  emitAssistantMessage(routes, session, 2)
  assert.deepEqual(await waitForPrediction(routes), {
    status: 'ready', turn: 2, items: ['Future suggestion'],
  })

  emitSessionEvent(routes, session, 'turn/start', { turn: 1 })
  const state = await predictionState(routes)
  assert.equal(state.turn, 1)
  assert.deepEqual(state.items, [])
  assert.ok(state.status === 'waiting' || state.status === 'idle')
})

test('the plugin applies and predicts in a Web-less headless composition', async () => {
  let calls = 0
  const listeners = new Map()
  const session = sessionOf([
    { role: 'user', content: [{ type: 'text', text: 'hello' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'hi there' }] },
  ], 4)
  const ctx = {
    effect(fn) {
      const cleanup = fn()
      return typeof cleanup === 'function' ? cleanup : () => {}
    },
    get: () => undefined,
    llm: {
      prepareCall: (options) => {
        calls += 1
        return streamCall('Headless suggestion\n')(options)
      },
    },
    sessions: { get: () => session },
    on(event, fn) {
      const list = listeners.get(event) ?? []
      list.push(fn)
      listeners.set(event, list)
      return () => {}
    },
  }

  assert.doesNotThrow(() => apply(ctx, {}))
  const stopping = listeners.get('agent/turn-stopping')?.[0]
  assert.equal(typeof stopping, 'function')
  await stopping({ agent: { id: session.id, session }, turn: 1 })
  for (const listener of listeners.get('session/event') ?? []) {
    listener(session, { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } })
  }
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(calls, 1)
})

test('a headless assistant message prediction is awaited by turn-stopping before the run exits', async () => {
  let calls = 0
  const listeners = new Map()
  const session = sessionOf([
    { role: 'user', content: [{ type: 'text', text: 'hello' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'hi there' }] },
  ], 4)
  const ctx = {
    effect(fn) {
      const cleanup = fn()
      return typeof cleanup === 'function' ? cleanup : () => {}
    },
    get: () => undefined,
    llm: {
      prepareCall: (options) => {
        calls += 1
        return streamCall('Headless reply\n')(options)
      },
    },
    sessions: { get: () => session },
    on(event, fn) {
      const list = listeners.get(event) ?? []
      list.push(fn)
      listeners.set(event, list)
      return () => {}
    },
  }

  apply(ctx, {})
  const seq = session.seq
  session.seq = seq + 1
  for (const listener of listeners.get('session/event') ?? []) {
    listener(session, {
      type: 'assistant/message', seq, time: Date.now(),
      data: { turn: 1, step: 1, message: { role: 'assistant', content: [{ type: 'text', text: 'hi there' }] }, stream: [] },
    })
  }
  const stopping = listeners.get('agent/turn-stopping')?.[0]
  await stopping({ agent: { id: session.id, session }, turn: 1 })
  assert.equal(calls, 1)
})

test('session/disposed clears cached lastTurns and lastTurnAt and Maps stay bounded', async () => {
  const session = sessionOf([
    { role: 'user', content: [{ type: 'text', text: 'hello' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'hi there' }] },
  ], 4)
  session.snapshotEvents = () => []
  const routes = mount({ session, config: { predict: { enabled: false } } })

  emitSessionEvent(routes, session, 'turn/start', { turn: 4 })
  assert.deepEqual(await predictionState(routes, 's1'), { status: 'idle', turn: 4, items: [] })

  for (const listener of routes.listeners.get('session/disposed') ?? []) {
    listener({ id: 's1' })
    listener(undefined)
  }
  assert.deepEqual(await predictionState(routes, 's1'), { status: 'idle', turn: 0, items: [] })

  const { LAST_TURN_LIMIT, rememberTurn } = __testing
  const state = { lastTurns: new Map(), lastTurnAt: new Map() }
  for (let index = 0; index < LAST_TURN_LIMIT + 25; index += 1) {
    rememberTurn(state, `s-${index}`, index, 100 + index)
  }
  assert.equal(state.lastTurns.size, LAST_TURN_LIMIT)
  assert.equal(state.lastTurnAt.size, LAST_TURN_LIMIT)
  assert.equal(state.lastTurns.has('s-0'), false)
  assert.equal(state.lastTurnAt.has('s-0'), false)
  assert.equal(state.lastTurns.get(`s-${LAST_TURN_LIMIT + 24}`), LAST_TURN_LIMIT + 24)
})

test('a fixed prediction model missing from the catalog settles as model-unavailable', async () => {
  let calls = 0
  const session = sessionOf([
    { role: 'user', content: [{ type: 'text', text: 'hello' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'hi there' }] },
  ], 4)
  const routes = mount({
    session,
    config: { predict: { provider: 'mock', model: 'removed-model' } },
    listModels: async () => [{ id: 'other-model' }],
    prepareCall: () => { calls += 1; throw new Error('must not dispatch') },
  })
  emitTurnEnd(routes, session, 1)
  assert.deepEqual(await waitForPrediction(routes), {
    status: 'error', turn: 1, items: [], reason: 'model-unavailable',
  })
  assert.equal(calls, 0)
})

test('subagent sessions never trigger or serve prompt predictions', async () => {
  const subagentHeaders = [
    { origin: 'subagent', delegationDepth: 1 },
    { delegationDepth: 2 },
  ]
  for (const header of subagentHeaders) {
    const session = sessionOf([
      { role: 'user', content: [{ type: 'text', text: 'subagent task' }] },
      { role: 'assistant', content: [{ type: 'text', text: 'subagent answer' }] },
    ], 1)
    session.header = header
    let calls = 0
    const routes = mount({
      session,
      prepareCall: async (options) => {
        calls += 1
        return streamCall('<candidate>subagent next</candidate>')(options)
      },
    })

    emitAssistantMessage(routes, session, 1)
    emitTurnEnd(routes, session, 1)
    await new Promise((resolve) => setTimeout(resolve, 50))
    for (const fn of routes.listeners.get('agent/turn-stopping') ?? []) {
      await fn({ agent: { session, id: session.id }, turn: 1 })
    }

    assert.equal(calls, 0)
    const state = await predictionState(routes, session.id)
    assert.equal(state.status, 'idle')
    assert.deepEqual(state.items, [])
  }
})

test('main and rewind sessions still run prompt predictions', async () => {
  for (const header of [{}, { delegationDepth: 0 }, { origin: 'rewind' }]) {
    const session = sessionOf([
      { role: 'user', content: [{ type: 'text', text: 'main request' }] },
      { role: 'assistant', content: [{ type: 'text', text: 'main reply' }] },
    ], 1)
    session.header = header
    let calls = 0
    const routes = mount({
      session,
      prepareCall: async (options) => {
        calls += 1
        return streamCall('<candidate>Continue main work</candidate>')(options)
      },
    })

    emitTurnEnd(routes, session, 1)
    assert.equal((await waitForPrediction(routes, session.id)).status, 'ready')
    assert.equal(calls, 1)
  }
})

test('manual retry replaces an error record and succeeds without breaking turn idempotency', async () => {
  const session = sessionOf([
    { role: 'user', content: [{ type: 'text', text: 'hello' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'hi there' }] },
  ], 4)
  let calls = 0
  let fail = true
  const routes = mount({
    session,
    prepareCall: (options) => {
      calls += 1
      if (fail) throw new Error('provider unavailable')
      return streamCall('<candidate>Retried next message</candidate>')(options)
    },
  })
  emitTurnEnd(routes, session, 1)
  assert.deepEqual(await waitForPrediction(routes), {
    status: 'error', turn: 1, items: [], reason: 'provider unavailable',
  })
  assert.equal(calls, 1)

  fail = false
  const retryResponse = await call(routes, '/enhance-prompt/prediction', { sessionId: 's1', action: 'retry', turn: 1 })
  assert.equal(retryResponse.status, 200)
  assert.deepEqual(JSON.parse(retryResponse.chunks.join('')), { status: 'pending', turn: 1, items: [] })
  assert.deepEqual(await waitForPrediction(routes), {
    status: 'ready', turn: 1, items: ['Retried next message'],
  })
  assert.equal(calls, 2)

  emitTurnEnd(routes, session, 1)
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(calls, 2)
  assert.deepEqual(await predictionState(routes), { status: 'ready', turn: 1, items: ['Retried next message'] })
})

test('manual retry can fail again, deduplicates concurrent requests, and ignores ready turns', async () => {
  const session = sessionOf([
    { role: 'user', content: [{ type: 'text', text: 'hello' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'hi there' }] },
  ], 4)
  let calls = 0
  let releaseGate
  const gate = new Promise((resolve) => { releaseGate = resolve })
  const routes = mount({
    session,
    prepareCall: (options) => {
      calls += 1
      const attempt = calls
      return {
        config: options,
        stream: async function* () {
          if (attempt === 1) throw new Error('boom one')
          await gate
          if (attempt === 2) {
            yield { type: 'finish', reason: { kind: 'error', failure: { message: 'boom two' } } }
            return
          }
          yield { type: 'text-delta', text: 'recovered' }
          yield { type: 'finish', reason: { kind: 'stop' } }
        },
      }
    },
  })
  emitTurnEnd(routes, session, 1)
  assert.equal((await waitForPrediction(routes)).status, 'error')
  assert.equal(calls, 1)

  const first = await call(routes, '/enhance-prompt/prediction', { sessionId: 's1', action: 'retry' })
  assert.deepEqual(JSON.parse(first.chunks.join('')), { status: 'pending', turn: 1, items: [] })
  for (let index = 0; index < 3; index += 1) {
    const concurrent = await call(routes, '/enhance-prompt/prediction', { sessionId: 's1', action: 'retry' })
    assert.equal(JSON.parse(concurrent.chunks.join('')).status, 'pending')
  }
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(calls, 2)
  releaseGate()
  assert.deepEqual(await waitForPrediction(routes), { status: 'error', turn: 1, items: [], reason: 'boom two' })
  assert.equal(calls, 2)

  const readyRoutes = mount({ session, prepareCall: streamCall('Ready item') })
  emitTurnEnd(readyRoutes, session, 2)
  assert.equal((await waitForPrediction(readyRoutes)).status, 'ready')
  const retryReady = await call(readyRoutes, '/enhance-prompt/prediction', { sessionId: 's1', action: 'retry' })
  assert.deepEqual(JSON.parse(retryReady.chunks.join('')), { status: 'ready', turn: 2, items: ['Ready item'] })
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.deepEqual(await predictionState(readyRoutes), { status: 'ready', turn: 2, items: ['Ready item'] })
})

test('headless turn-stopping merges payload signal into prediction, cleans listeners and returns undefined', async () => {
  const session = sessionOf([
    { role: 'user', content: [{ type: 'text', text: 'hello' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'hi there' }] },
  ], 4)
  const listeners = new Map()
  const kvRows = new Map()
  const unit = {
    async loadAll() { return { tables: { turns: {} } } },
    async putRecord(_table, key, value) { kvRows.set(key, value) },
    async deleteRecords(_table, keys) { for (const key of keys) kvRows.delete(key) },
    async close() {},
  }
  const storage = {
    backend: {
      names: () => ['memory'],
      get: () => ({ kv: { open: async () => unit } }),
    },
  }
  let capturedSignal
  const ctx = {
    effect(fn) {
      const cleanup = fn()
      return typeof cleanup === 'function' ? cleanup : () => {}
    },
    get: (name) => (name === 'storage' ? storage : undefined),
    llm: {
      prepareCall: async (options, signal) => ({
        config: options,
        stream: async function* () {
          capturedSignal = signal
          await new Promise((resolve, reject) => {
            const onAbort = () => reject(signal.reason ?? new Error('aborted'))
            if (signal.aborted) onAbort()
            else signal.addEventListener('abort', onAbort, { once: true })
          })
          yield { type: 'text-delta', text: 'never yielded' }
        },
      }),
    },
    sessions: { get: () => session },
    on(event, fn) {
      const list = listeners.get(event) ?? []
      list.push(fn)
      listeners.set(event, list)
      return () => {}
    },
  }
  apply(ctx, { predict: { timeoutMs: 60_000 } })
  const stopping = listeners.get('agent/turn-stopping')?.[0]
  const turnAbort = new AbortController()
  const baseAdd = turnAbort.signal.addEventListener.bind(turnAbort.signal)
  const baseRemove = turnAbort.signal.removeEventListener.bind(turnAbort.signal)
  let listenerBalance = 0
  turnAbort.signal.addEventListener = (type, ...rest) => {
    if (type === 'abort') listenerBalance += 1
    return baseAdd(type, ...rest)
  }
  turnAbort.signal.removeEventListener = (type, ...rest) => {
    if (type === 'abort') listenerBalance -= 1
    return baseRemove(type, ...rest)
  }

  const pending = stopping({ agent: { id: session.id, session }, turn: 1, signal: turnAbort.signal })
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(typeof capturedSignal?.aborted, 'boolean')
  turnAbort.abort(new Error('turn-cancelled'))
  const value = await Promise.race([
    pending,
    new Promise((_, reject) => setTimeout(() => reject(new Error('turn-stopping blocked past cancel')), 500)),
  ])
  assert.equal(value, undefined)
  assert.equal(capturedSignal.aborted, true)
  assert.equal(listenerBalance, 0)
  const row = [...kvRows.values()].find((item) => item.sessionId === 's1' && item.turn === 1)
  assert.equal(row.status, 'none')
});
