import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'

import { apply, __testing } from '../upstream/index.js'

const { normalizeCandidates, buildPrompt, selectPredictEffort, finishFailure } = __testing

const JSON_ENDPOINT = '/enhance-prompt/predict'
const STREAM_ENDPOINT = '/enhance-prompt/predict/v2'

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

function sessionOf(messages, seq = 1) {
  return {
    seq,
    requestHeader: () => ({ config: { provider: 'mock', model: 'mock-model' } }),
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
  admission = { peer: { principal: { kind: 'owner' } } },
} = {}) {
  const routes = new Map()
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
    llm: { prepareCall },
    sessions: { get: () => session },
    get: () => undefined,
  }
  apply(ctx, config)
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

function sseEvents(response) {
  return response.chunks
    .join('')
    .split('\n\n')
    .filter((frame) => frame !== '')
    .map((frame) => JSON.parse(frame.slice(6)))
}

function streamCall(text, capture) {
  return async (options) => ({
    config: options,
    async *stream(request) {
      if (capture !== undefined) capture.request = request
      yield { type: 'text-delta', text }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  })
}

test('next suggestions come back as JSON and are cached', async () => {
  let calls = 0
  const capture = {}
  const routes = mount({
    prepareCall: (options) => {
      calls += 1
      return streamCall('Try this\nSecond idea\n', capture)(options)
    },
    session: sessionOf([
      { role: 'user', content: [{ type: 'text', text: 'hello' }] },
      { role: 'assistant', content: [{ type: 'text', text: 'hi there' }] },
    ], 4),
  })
  const first = await call(routes, JSON_ENDPOINT, { sessionId: 's1', mode: 'next' })
  assert.equal(first.status, 200)
  assert.deepEqual(JSON.parse(first.chunks.join('')), {
    suggestion: 'Try this',
    suggestions: ['Try this', 'Second idea'],
    cached: false,
  })
  const second = await call(routes, JSON_ENDPOINT, { sessionId: 's1', mode: 'next' })
  assert.deepEqual(JSON.parse(second.chunks.join('')), {
    suggestion: 'Try this',
    suggestions: ['Try this', 'Second idea'],
    cached: true,
  })
  assert.equal(calls, 1)
  assert.match(capture.request.system, /follow-up suggestion engine/)
  assert.match(capture.request.messages[0].content[0].text, /Conversation tail/)
})

test('continue suggestions stream over SSE', async () => {
  const routes = mount({
    prepareCall: streamCall('more detail\nanother path\n'),
  })
  const response = await call(routes, STREAM_ENDPOINT, { sessionId: 's1', mode: 'continue', draft: 'write the tests' })
  assert.equal(response.status, 200)
  const events = sseEvents(response)
  assert.deepEqual(events[0], { type: 'meta', mode: 'continue' })
  assert.equal(events.filter((event) => event.type === 'delta').length, 1)
  assert.deepEqual(events.at(-1), { type: 'done', items: ['more detail', 'another path'], cached: false })
})

test('a missing Session and a missing route report their reasons', async () => {
  const routes = new Map()
  const ctx = {
    effect: (fn) => fn(),
    webServer: { register: (route) => { routes.set(route.path, route.handler); return () => {} } },
    connection: { admit: () => ({ peer: { principal: { kind: 'owner' } } }) },
    llm: { prepareCall: streamCall('x\n') },
    sessions: { get: () => undefined },
    get: () => undefined,
  }
  apply(ctx, {})
  const missing = await call(routes, JSON_ENDPOINT, { sessionId: 'gone', mode: 'next' })
  assert.deepEqual(JSON.parse(missing.chunks.join('')), { suggestion: null, suggestions: [], reason: 'session-not-live' })

  const noRoute = mount({
    prepareCall: streamCall('x\n'),
    session: {
      seq: 1,
      requestHeader: () => ({ config: {} }),
      deriveMessages: () => [{ role: 'assistant', content: [{ type: 'text', text: 'hi' }] }],
    },
  })
  const noRouteResponse = await call(noRoute, JSON_ENDPOINT, { sessionId: 's1', mode: 'next' })
  assert.deepEqual(JSON.parse(noRouteResponse.chunks.join('')), { suggestion: null, suggestions: [], reason: 'no-route', cached: false })
})

test('prediction routes refuse anonymous and non-owner callers before the model call', async () => {
  let calls = 0
  const prepareCall = (options) => {
    calls += 1
    return streamCall('x\n')(options)
  }
  const anonymous = mount({ admission: { rejection: 401 }, prepareCall })
  const unauthorized = await call(anonymous, JSON_ENDPOINT, { sessionId: 's1', mode: 'next' })
  assert.equal(unauthorized.status, 401)
  assert.deepEqual(JSON.parse(unauthorized.chunks.join('')), { suggestion: null, suggestions: [], reason: 'unauthorized' })

  const guest = mount({ admission: { peer: { principal: { kind: 'guest' } } }, prepareCall })
  const forbidden = await call(guest, JSON_ENDPOINT, { sessionId: 's1', mode: 'next' })
  assert.equal(forbidden.status, 403)
  assert.deepEqual(JSON.parse(forbidden.chunks.join('')), { suggestion: null, suggestions: [], reason: 'forbidden' })
  const forbiddenStream = await call(guest, STREAM_ENDPOINT, { sessionId: 's1', mode: 'continue', draft: 'x' })
  assert.equal(forbiddenStream.status, 403)
  assert.deepEqual(JSON.parse(forbiddenStream.chunks.join('')), { suggestion: null, suggestions: [], reason: 'forbidden' })
  assert.equal(calls, 0)
})

test('prediction request shape is validated', async () => {
  const routes = mount({ prepareCall: streamCall('x\n') })
  const noSessionId = await call(routes, JSON_ENDPOINT, { mode: 'next' })
  assert.equal(noSessionId.status, 400)
  const badMode = await call(routes, JSON_ENDPOINT, { sessionId: 's1', mode: 'other' })
  assert.equal(badMode.status, 400)
  const noDraft = await call(routes, STREAM_ENDPOINT, { sessionId: 's1', mode: 'continue', draft: '  ' })
  assert.deepEqual(JSON.parse(noDraft.chunks.join('')), { suggestion: null, suggestions: [], reason: 'no-draft' })
})

test('candidate normalisation handles bullets, quotes, NONE, draft prefixes and echoes', () => {
  assert.deepEqual(
    normalizeCandidates('- "Try this"\n2) Another idea\nNONE\n', 5, ''),
    ['Try this', 'Another idea'],
  )
  assert.deepEqual(
    normalizeCandidates('write the tests and run them\nanother attempt\n', 5, 'write the tests'),
    [' and run them', 'another attempt'],
  )
  assert.deepEqual(
    normalizeCandidates('A long assistant reply that is at least forty characters long\n', 5, '', '', 'A long assistant reply that is at least forty characters long'),
    [],
  )
  assert.deepEqual(normalizeCandidates('first\nsecond\nthird\n', 2, ''), ['first', 'second'])
})

test('buildPrompt needs an assistant reply for next mode and bounds the tail', () => {
  const userOnly = sessionOf([{ role: 'user', content: [{ type: 'text', text: 'hello' }] }])
  assert.equal(buildPrompt(userOnly, { maxMessages: 10, maxChars: 8000, maxToolNotes: 6 }, 'next', ''), null)
  const session = sessionOf([
    { role: 'user', content: [{ type: 'text', text: 'u'.repeat(500) }] },
    { role: 'assistant', content: [{ type: 'text', text: 'a'.repeat(500) }] },
  ])
  const built = buildPrompt(session, { maxMessages: 10, maxChars: 500, maxToolNotes: 6 }, 'next', '')
  assert.match(built.prompt, /Conversation tail/)
  assert.ok(built.prompt.length < 1500)
  assert.equal(built.lastAssistant.length, 500)
})

test('prediction effort picks the requested level or the lowest', () => {
  const model = { reasoning: { efforts: [{ id: 'off' }, { id: 'low' }, { id: 'high' }] } }
  assert.equal(selectPredictEffort(model, 'high'), 'high')
  assert.equal(selectPredictEffort(model, ''), 'off')
  assert.equal(selectPredictEffort({}, 'high'), undefined)
  assert.equal(finishFailure(undefined), 'unfinished')
  assert.equal(finishFailure({ kind: 'stop' }), undefined)
  assert.equal(finishFailure({ kind: 'error', failure: { code: 'X', message: 'boom' } }), 'boom')
})

test('disabled prediction modes never call the model', async () => {
  let calls = 0
  const routes = mount({
    config: { predict: { nextEnabled: false, continueEnabled: false } },
    prepareCall: (options) => {
      calls += 1
      return streamCall('x\n')(options)
    },
  })
  const next = await call(routes, JSON_ENDPOINT, { sessionId: 's1', mode: 'next' })
  assert.deepEqual(JSON.parse(next.chunks.join('')), {
    suggestion: null,
    suggestions: [],
    reason: 'disabled',
    cached: false,
  })
  const continued = await call(routes, STREAM_ENDPOINT, { sessionId: 's1', mode: 'continue', draft: 'write the' })
  assert.deepEqual(sseEvents(continued).at(-1), { type: 'error', reason: 'disabled' })
  assert.equal(calls, 0)
})

test('the master switch disables predictions on the host', async () => {
  let calls = 0
  const routes = mount({
    config: { predict: { enabled: false } },
    prepareCall: (options) => {
      calls += 1
      return streamCall('x\n')(options)
    },
  })
  const next = await call(routes, JSON_ENDPOINT, { sessionId: 's1', mode: 'next' })
  assert.deepEqual(JSON.parse(next.chunks.join('')), {
    suggestion: null,
    suggestions: [],
    reason: 'disabled',
    cached: false,
  })
  const continued = await call(routes, STREAM_ENDPOINT, { sessionId: 's1', mode: 'continue', draft: 'write the' })
  assert.deepEqual(sseEvents(continued).at(-1), { type: 'error', reason: 'disabled' })
  assert.equal(calls, 0)
})

test('an empty Session route is not a usable prediction route', async () => {
  let calls = 0
  const routes = mount({
    session: {
      seq: 1,
      requestHeader: () => ({ config: { provider: '', model: '' } }),
      deriveMessages: () => [{ role: 'assistant', content: [{ type: 'text', text: 'hi' }] }],
    },
    prepareCall: (options) => {
      calls += 1
      return streamCall('x\n')(options)
    },
  })
  const response = await call(routes, JSON_ENDPOINT, { sessionId: 's1', mode: 'next' })
  assert.deepEqual(JSON.parse(response.chunks.join('')), {
    suggestion: null,
    suggestions: [],
    reason: 'no-route',
    cached: false,
  })
  assert.equal(calls, 0)
})
