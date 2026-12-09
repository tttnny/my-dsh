import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'

import { apply, __testing } from '../upstream/index.js'
import { inject } from '../index.js'

const { SYSTEM_TEMPLATE } = __testing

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

function harness({
  config = {},
  admit = () => ({ peer: { principal: { kind: 'owner' } } }),
  session,
  defaultRoute,
  prepareCall,
} = {}) {
  const routes = new Map()
  const prepareCalls = []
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
    connection: { admit },
    llm: {
      prepareCall: async (...args) => {
        prepareCalls.push(args)
        return prepareCall(...args)
      },
    },
    sessions: { get: () => session },
    get: (service) => (service === 'agentDefaultModel'
      ? { currentSelection: () => defaultRoute }
      : undefined),
  }
  apply(ctx, config)
  assert.ok(routes.has('/enhance-prompt/v1'))
  return { handler: routes.get('/enhance-prompt/v1'), prepareCalls }
}

async function call(handler, body, options) {
  const request = createRequest(body, options)
  const response = new TestResponse()
  const pending = handler(request, response)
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

function streamCall(chunks, capture) {
  return async (config, signal, configure) => {
    const controls = configure === undefined ? {} : configure({}, { reasoning: { efforts: [{ id: 'off' }, { id: 'low' }] } })
    return {
      config: { ...config, ...controls },
      async *stream(request) {
        if (capture !== undefined) capture.request = request
        for (const chunk of chunks) yield chunk
      },
    }
  }
}

test('the root entry hard-requires the services prediction needs', () => {
  assert.deepEqual([...inject].sort(), ['llm', 'sessions', 'storage'])
})

test('anonymous requests are rejected before the model call', async () => {
  const { handler, prepareCalls } = harness({
    admit: () => ({ rejection: 401 }),
    prepareCall: streamCall([{ type: 'finish', reason: { kind: 'stop' } }]),
  })
  const response = await call(handler, { text: 'hello', sessionId: 's1' })
  assert.equal(response.status, 401)
  assert.deepEqual(JSON.parse(response.chunks.join('')), { reason: 'unauthorized' })
  assert.equal(prepareCalls.length, 0)
})

test('non-owner requests are rejected before the model call', async () => {
  const { handler, prepareCalls } = harness({
    admit: () => ({ peer: { principal: { kind: 'remote' } } }),
    prepareCall: streamCall([{ type: 'finish', reason: { kind: 'stop' } }]),
  })
  const response = await call(handler, { text: 'hello', sessionId: 's1' })
  assert.equal(response.status, 403)
  assert.deepEqual(JSON.parse(response.chunks.join('')), { reason: 'forbidden' })
  assert.equal(prepareCalls.length, 0)
})

test('owner requests stream deltas and a finalized prompt', async () => {
  const capture = {}
  const { handler, prepareCalls } = harness({
    config: { provider: 'config-p', model: 'config-m', timeoutMs: 2000, maxOutputTokens: 777 },
    prepareCall: streamCall([
      { type: 'text-delta', text: '  "请帮我优化 UI。' },
      { type: 'text-delta', text: '"  ' },
      { type: 'finish', reason: { kind: 'stop' } },
    ], capture),
  })
  const response = await call(handler, { text: '我想优化一下ui', sessionId: 's1' })
  assert.equal(response.status, 200)
  assert.match(response.headers['content-type'], /^text\/event-stream/)
  assert.deepEqual(sseEvents(response).map((event) => event.type), ['delta', 'delta', 'done'])
  assert.equal(sseEvents(response).at(-1).text, '请帮我优化 UI。')
  assert.equal(prepareCalls[0][0].provider, 'config-p')
  assert.equal(prepareCalls[0][0].model, 'config-m')
  assert.equal(prepareCalls[0][0].maxTokens, 777)
  assert.equal(capture.request.system, SYSTEM_TEMPLATE)
  assert.equal(capture.request.messages.length, 1)
  assert.equal(capture.request.messages[0].role, 'user')
  assert.equal(capture.request.messages[0].content[0].type, 'text')
  assert.match(capture.request.messages[0].content[0].text, /USER INPUT: 我想优化一下ui/)
  assert.equal(capture.request.messages[0].content[0].text.includes('{input}'), false)
  assert.equal(capture.request.maxTokens, 777)
  assert.equal(capture.request.reasoningEffort, 'off')
})

test('the Session route supplies the model when no pair is configured', async () => {
  const capture = {}
  const session = { requestHeader: () => ({ config: { provider: 'session-p', model: 'session-m' } }) }
  const { handler, prepareCalls } = harness({
    session,
    prepareCall: streamCall([
      { type: 'text-delta', text: 'ok' },
      { type: 'finish', reason: { kind: 'stop' } },
    ], capture),
  })
  const response = await call(handler, { text: 'hello', sessionId: 's1' })
  assert.equal(response.status, 200)
  assert.equal(prepareCalls[0][0].provider, 'session-p')
  assert.equal(prepareCalls[0][0].model, 'session-m')
})

test('max-tokens never writes a partial answer', async () => {
  const { handler } = harness({
    config: { provider: 'p', model: 'm' },
    prepareCall: streamCall([
      { type: 'text-delta', text: 'half an answer' },
      { type: 'finish', reason: { kind: 'max-tokens' } },
    ]),
  })
  const response = await call(handler, { text: 'hello', sessionId: 's1' })
  assert.deepEqual(sseEvents(response).at(-1), { type: 'error', code: 'truncated' })
  assert.equal(sseEvents(response).some((event) => event.type === 'done'), false)
})

test('provider failures are classified for the Client', async () => {
  const { handler } = harness({
    config: { provider: 'p', model: 'm' },
    prepareCall: streamCall([
      { type: 'finish', reason: { kind: 'error', failure: { code: 'RATE_LIMIT', message: '429 too many requests' } } },
    ]),
  })
  const response = await call(handler, { text: 'hello', sessionId: 's1' })
  assert.deepEqual(sseEvents(response).at(-1), { type: 'error', code: 'rate-limit' })
})

test('a timed-out stream reports timeout and keeps the draft', async () => {
  const { handler } = harness({
    config: { provider: 'p', model: 'm', timeoutMs: 500 },
    prepareCall: async (config) => ({
      config,
      async *stream({ signal }) {
        await new Promise((resolve) => {
          if (signal.aborted) resolve()
          else signal.addEventListener('abort', resolve, { once: true })
        })
      },
    }),
  })
  const response = await call(handler, { text: 'hello', sessionId: 's1' })
  assert.equal(response.status, 200)
  assert.deepEqual(sseEvents(response).at(-1), { type: 'error', code: 'timeout' })
})

test('a missing model route is reported before opening the stream', async () => {
  const { handler, prepareCalls } = harness({ defaultRoute: undefined })
  const response = await call(handler, { text: 'hello', sessionId: 's1' })
  assert.equal(response.status, 409)
  assert.deepEqual(JSON.parse(response.chunks.join('')), { reason: 'no-model' })
  assert.equal(prepareCalls.length, 0)
})

test('request shape is validated', async () => {
  const { handler } = harness({
    config: { provider: 'p', model: 'm' },
    prepareCall: streamCall([{ type: 'finish', reason: { kind: 'stop' } }]),
  })

  const wrongMethod = await call(handler, { text: 'hello' }, { method: 'GET' })
  assert.equal(wrongMethod.status, 405)

  const wrongType = await call(handler, { text: 'hello' }, { contentType: 'text/plain' })
  assert.equal(wrongType.status, 415)

  const noType = await call(handler, { text: 'hello' }, { contentType: null })
  assert.equal(noType.status, 415)

  const invalidJson = await call(handler, '{')
  assert.equal(invalidJson.status, 400)

  const missingText = await call(handler, { sessionId: 's1' })
  assert.equal(missingText.status, 400)

  const emptyText = await call(handler, { text: '   ', sessionId: 's1' })
  assert.equal(emptyText.status, 400)
  assert.deepEqual(JSON.parse(emptyText.chunks.join('')), { reason: 'too-short' })

  const tooLong = await call(handler, { text: 'x'.repeat(20_001), sessionId: 's1' })
  assert.equal(tooLong.status, 413)
  assert.deepEqual(JSON.parse(tooLong.chunks.join('')), { reason: 'too-long' })

  const longSession = await call(handler, { text: 'hello', sessionId: 's'.repeat(201) })
  assert.equal(longSession.status, 400)
})

test('a closed Client aborts the in-flight model call', async () => {
  let streamSignal
  let markStarted
  const started = new Promise((resolve) => { markStarted = resolve })
  const { handler } = harness({
    config: { provider: 'p', model: 'm', timeoutMs: 5000 },
    prepareCall: async (config) => ({
      config,
      async *stream({ signal }) {
        streamSignal = signal
        markStarted()
        await new Promise((resolve) => {
          if (signal.aborted) resolve()
          else signal.addEventListener('abort', resolve, { once: true })
        })
      },
    }),
  })

  const request = createRequest({ text: 'hello', sessionId: 's1' })
  const response = new TestResponse()
  const pending = handler(request, response)
  request.send()
  await started
  response.destroyed = true
  response.emit('close')
  await pending

  assert.equal(streamSignal.aborted, true)
})
