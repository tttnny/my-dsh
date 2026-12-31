import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'

import { apply, __testing } from '../upstream/index.js'
import { inject } from '../index.js'
import { clearHistoryCache, restoreHistory } from '../upstream/history.js'
import { ArraySessionData } from '@deepseek-ai/dsh-session-data'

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
  sessionData,
  defaultRoute,
  prepareCall,
  listModels,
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
      ...listModels === undefined ? {} : { listModels },
      prepareCall: async (...args) => {
        prepareCalls.push(args)
        return prepareCall(...args)
      },
    },
    sessions: { get: () => session },
    get(service) {
      if (service === 'sessionData') return sessionData
      if (service === 'agentDefaultModel') return { currentSelection: () => defaultRoute }
    },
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
    let streamed = false
    return {
      config: { ...config, ...controls },
      async *stream(request) {
        if (streamed) {
          const error = new Error('prepared call already streamed')
          error.code = 'INVALID_PREPARED_CALL'
          throw error
        }
        streamed = true
        if (capture !== undefined) capture.request = request
        for (const chunk of chunks) yield chunk
      },
    }
  }
}

function scriptedStreamCall(turns, capturedRequests) {
  let index = 0
  return async (config, signal, configure) => {
    const controls = configure === undefined ? {} : configure({}, { reasoning: { efforts: [{ id: 'off' }, { id: 'low' }] } })
    let streamed = false
    return {
      config: { ...config, ...controls },
      async *stream(request) {
        if (streamed) {
          const error = new Error('prepared call already streamed')
          error.code = 'INVALID_PREPARED_CALL'
          throw error
        }
        streamed = true
        capturedRequests.push({
          sessionId: request.sessionId,
          tools: request.tools,
          toolHistory: request.toolHistory,
          stop: request.stop,
          temperature: request.temperature,
          maxTokens: request.maxTokens,
          system: request.system,
          reasoningEffort: request.reasoningEffort,
          messages: structuredClone(request.messages),
        })
        const turn = turns[index] ?? turns.at(-1)
        index += 1
        for (const chunk of turn) yield chunk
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
    config: { provider: 'config-p', model: 'config-m', timeoutMs: 2000, maxOutputTokens: 777, reasoningEffort: 'off' },
    prepareCall: streamCall([
      { type: 'text-delta', text: '<rewritten_prompt>请帮我优化 UI 的整体表现，让交互和排版更清晰自然。' },
      { type: 'text-delta', text: '保持界面简洁。</rewritten_prompt>' },
      { type: 'finish', reason: { kind: 'stop' } },
    ], capture),
  })
  const response = await call(handler, { text: '我想优化一下ui', sessionId: 's1' })
  assert.equal(response.status, 200)
  assert.match(response.headers['content-type'], /^text\/event-stream/)
  assert.deepEqual(sseEvents(response).map((event) => event.type), ['delta', 'delta', 'done'])
  assert.equal(sseEvents(response).at(-1).text, '请帮我优化 UI 的整体表现，让交互和排版更清晰自然。保持界面简洁。')
  assert.equal(prepareCalls[0][0].provider, 'config-p')
  assert.equal(prepareCalls[0][0].model, 'config-m')
  assert.equal(prepareCalls[0][0].maxTokens, 777)
  assert.equal(capture.request.system, SYSTEM_TEMPLATE)
  assert.equal(capture.request.messages.length, 1)
  assert.equal(capture.request.messages[0].role, 'user')
  assert.equal(capture.request.messages[0].content[0].type, 'text')
  assert.match(capture.request.messages[0].content[0].text, /<user_draft>\n我想优化一下ui\n<\/user_draft>$/)
  assert.equal(capture.request.messages[0].content[0].text.includes('{input}'), false)
  assert.equal(capture.request.maxTokens, 777)
  assert.equal(capture.request.reasoningEffort, 'off')
})

test('minimal repair agent retries once with append-only prefix cache when turn 1 fails validation', async () => {
  const requests = []
  const { handler, prepareCalls } = harness({
    config: { provider: 'config-p', model: 'config-m' },
    prepareCall: scriptedStreamCall([
      [
        { type: 'text-delta', text: '调整弹窗不透明并支持拖动' },
        { type: 'finish', reason: { kind: 'stop' } },
      ],
      [
        { type: 'text-delta', text: '<rewritten_prompt>@/Users/tny/demo/ 调整弹窗样式与交互：\n1. 背景设为不透明。\n2. 支持拖动。</rewritten_prompt>' },
        { type: 'finish', reason: { kind: 'stop' } },
      ],
    ], requests),
  })

  const response = await call(handler, { text: '@/Users/tny/demo/ 弹窗不要透明，要能拖动', sessionId: 's1' })
  assert.equal(response.status, 200)
  assert.equal(prepareCalls.length, 2, 'the repair attempt must prepare a fresh call handle')
  assert.deepEqual(prepareCalls[1][0], prepareCalls[0][0])
  assert.equal(requests.length, 2)
  assert.equal(requests[1].system, requests[0].system)
  assert.deepEqual(requests[1].messages[0], requests[0].messages[0])
  assert.equal(requests[1].messages.length, 3)
  assert.equal(requests[1].messages[1].role, 'assistant')
  assert.equal(requests[1].messages[1].content[0].text, '调整弹窗不透明并支持拖动')
  assert.equal(requests[1].messages[2].role, 'user')
  assert.match(requests[1].messages[2].content[0].text, /@\/Users\/tny\/demo\//)
  assert.equal(
    sseEvents(response).at(-1).text,
    '@/Users/tny/demo/ 调整弹窗样式与交互：\n1. 背景设为不透明。\n2. 支持拖动。',
  )
  assert.deepEqual(
    sseEvents(response).map((event) => event.type),
    ['delta', 'reset', 'delta', 'done'],
  )
})

test('a failed prepare for the repair attempt reports an SSE error instead of reusing the call', async () => {
  let calls = 0
  const { handler } = harness({
    config: { provider: 'config-p', model: 'config-m' },
    prepareCall: async (config) => {
      calls += 1
      if (calls > 1) throw new Error('provider temporarily unavailable')
      return {
        config,
        async *stream() {
          yield { type: 'text-delta', text: 'missing wrapper tags' }
          yield { type: 'finish', reason: { kind: 'stop' } }
        },
      }
    },
  })
  const response = await call(handler, { text: '帮我改写这段草稿', sessionId: 's1' })
  assert.equal(response.status, 200)
  assert.equal(calls, 2)
  assert.deepEqual(sseEvents(response).at(-1), { type: 'error', code: 'server' })
  assert.equal(sseEvents(response).some((event) => event.type === 'done'), false)
})

test('local repair fixes punctuation or backticks around tokens without triggering a second turn', async () => {
  const requests = []
  const { handler } = harness({
    config: { provider: 'config-p', model: 'config-m' },
    prepareCall: scriptedStreamCall([
      [
        { type: 'text-delta', text: '<rewritten_prompt>参考 `@/Users/tny/demo/README.md`，写接口说明。</rewritten_prompt>' },
        { type: 'finish', reason: { kind: 'stop' } },
      ],
    ], requests),
  })

  const response = await call(handler, { text: '参考 @/Users/tny/demo/README.md 写接口说明', sessionId: 's1' })
  assert.equal(response.status, 200)
  assert.equal(requests.length, 1)
  assert.equal(sseEvents(response).at(-1).text, '参考 @/Users/tny/demo/README.md ，写接口说明。')
})

test('enhance reuses main session prefix cache and appends instructions without overriding system', async () => {
  const requests = []
  const history = [
    { role: 'system', content: [{ type: 'text', text: 'Main session system.' }] },
    { role: 'user', content: [{ type: 'text', text: '看下 popup 组件' }] },
    { role: 'assistant', content: [{ type: 'text', text: '已查看 popup 组件的透明背景和定位逻辑。' }] },
  ]
  const tools = [{ name: 'read', description: 'Read file', parameters: { type: 'object' } }]
  const toolHistory = { tools: [], updates: [] }
  const session = {
    id: 's1',
    deriveMessages: () => history,
    requestHeader: () => ({
      config: { provider: 'session-p', model: 'session-m', reasoningEffort: 'high', maxTokens: 4096 },
      tools,
    }),
    toolHistory: () => toolHistory,
  }

  const { handler } = harness({
    session,
    prepareCall: scriptedStreamCall([
      [
        { type: 'text-delta', text: '<rewritten_prompt>调整 popup 组件：1. 背景改为不透明。2. 支持拖动。</rewritten_prompt>' },
        { type: 'finish', reason: { kind: 'stop' } },
      ],
    ], requests),
  })

  const response = await call(handler, { text: '弹窗不要透明，要可以拖动', sessionId: 's1' })
  assert.equal(response.status, 200)
  assert.equal(requests.length, 1)
  assert.equal(requests[0].system, undefined)
  assert.deepEqual(requests[0].messages.slice(0, -1), history)
  assert.equal(requests[0].reasoningEffort, 'high')
  assert.equal(requests[0].messages.at(-1).role, 'user')
  assert.equal(requests[0].messages.at(-1).content[0].text.includes(SYSTEM_TEMPLATE), true)
  assert.match(requests[0].messages.at(-1).content[0].text, /<user_draft>\n弹窗不要透明，要可以拖动\n<\/user_draft>/)
  assert.equal(sseEvents(response).at(-1).text, '调整 popup 组件：1. 背景改为不透明。2. 支持拖动。')
})

test('ACP enhancement uses a separate purpose even on a new draft', async () => {
  const capture = {}
  const { handler } = harness({
    defaultRoute: { provider: 'antigravity-acp', model: 'gemini-helium' },
    prepareCall: streamCall([
      { type: 'text-delta', text: '<rewritten_prompt>hello</rewritten_prompt>' },
      { type: 'finish', reason: { kind: 'stop' } },
    ], capture),
  })
  await call(handler, { text: 'hello' })
  assert.equal(capture.request.purpose, 'prompt-enhance')
})

test('ACP output repair preserves the same fork boundary', async () => {
  const config = { provider: 'antigravity-acp', model: 'gemini-helium' }
  const history = [{ role: 'user', content: [{ type: 'text', text: 'original' }] }]
  const session = { id: 's1', requestHeader: () => ({ config }), deriveMessages: () => history }
  const requests = []
  const { handler } = harness({ session, prepareCall: async () => ({
    config,
    async *stream(request) {
      requests.push(request)
      yield { type: 'text-delta', text: requests.length === 1 ? 'bad' : '<rewritten_prompt>ok</rewritten_prompt>' }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }) })
  const response = await call(handler, { sessionId: 's1', text: 'draft' })
  assert.equal(sseEvents(response).at(-1).text, 'ok')
  assert.equal(requests.length, 2)
  for (const request of requests) {
    assert.equal(request.purpose, 'prompt-enhance')
    assert.deepEqual(request.messages.slice(0, -1), history)
  }
  assert.match(requests[1].messages.at(-1).content[0].text, /Previous draft: "bad"/)
})

test('follow mode keeps one header and immutable prefix when repairing output', async () => {
  const config = { provider: 'p', model: 'm', maxTokens: 8192, temperature: 0, reasoningEffort: 'xhigh', stop: ['END'] }
  const messages = [{ role: 'user', content: [{ type: 'text', text: 'input' }] }]
  const tools = [{ name: 'read' }]
  const toolHistory = { tools, updates: [] }
  let header = { config, tools }
  const session = { id: 's1', requestHeader: () => header, deriveMessages: () => messages, toolHistory: () => toolHistory }
  const sent = []
  const { handler, prepareCalls } = harness({ session, prepareCall: async (proposal) => ({
    config: proposal,
    async *stream(request) {
      sent.push(request)
      header = { config: { ...config, reasoningEffort: 'off', maxTokens: 64 } }
      yield { type: 'text-delta', text: sent.length === 1 ? 'bad' : '<rewritten_prompt>ok</rewritten_prompt>' }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }) })
  const response = await call(handler, { sessionId: 's1', text: 'draft' })
  assert.equal(sseEvents(response).at(-1).text, 'ok')
  assert.deepEqual(prepareCalls.map(([proposal]) => proposal), [config, config])
  assert.equal(sent[0].messages.length, 2)
  assert.deepEqual(sent[1].messages.slice(0, 2), sent[0].messages)
  for (const request of sent) {
    assert.equal(request.purpose, 'prompt-enhance')
    assert.equal(request.tools, tools)
    assert.equal(request.toolHistory, toolHistory)
    assert.equal(request.sessionId, 's1')
  }
})

test('follow mode rejects changed resolved controls before streaming', async () => {
  let streamed = false
  const session = {
    id: 's1',
    requestHeader: () => ({ config: { provider: 'p', model: 'm', reasoningEffort: 'high' } }),
    deriveMessages: () => [{ role: 'user', content: [{ type: 'text', text: 'hello' }] }],
    toolHistory: () => ({ tools: [], updates: [] }),
  }
  const { handler } = harness({ session, prepareCall: async config => ({
    config: { ...config, reasoningEffort: 'low' },
    async *stream() { streamed = true },
  }) })
  const result = await call(handler, { sessionId: 's1', text: 'draft' })
  assert.equal(streamed, false)
  assert.equal(result.status, 409)
})

test('stored session read failure reports history-unavailable and never uses a different model', async () => {
  clearHistoryCache()
  const { handler, prepareCalls } = harness({
    sessionData: { async open() { throw new Error('unavailable') } },
    defaultRoute: { provider: 'other', model: 'unrelated' },
  })
  const result = await call(handler, { sessionId: 's1', text: 'draft' })
  assert.equal(prepareCalls.length, 0)
  assert.equal(result.status, 500)
  assert.deepEqual(JSON.parse(result.chunks.join('')), { reason: 'history-unavailable' })
})

test('stored history replays on a detached copy and yields to a live session', async () => {
  const signal = new AbortController().signal
  const events = Object.freeze([{ type: 'turn/end' }])
  const service = { async open(id, options) {
    assert.equal(id, 's1')
    assert.deepEqual(options, { mode: 'read', signal })
    return { header: { id }, inheritedEventCount: 0, readEvents: async () => events }
  } }
  let live
  const ctx = {
    get: name => name === 'sessionData' ? service : undefined,
    sessions: {
      get: () => live,
      prepare(data, options) {
        assert.deepEqual(options, { mode: 'restore' })
        data.events.push({ type: 'session/end-seed' })
        return data
      },
    },
  }
  class MemoryData {
    constructor(log, owner) {
      assert.equal(owner, service)
      Object.assign(this, log)
    }
  }
  clearHistoryCache()
  const replay = await restoreHistory(ctx, 's1', signal, async () => MemoryData)
  assert.equal(replay.header.id, 's1')
  assert.equal(replay.events.length, 2)
  assert.equal(events.length, 1)
  clearHistoryCache()
  const raced = await restoreHistory(ctx, 's1', signal, async () => {
    live = { id: 's1' }
    return MemoryData
  })
  assert.equal(raced, live)
})

test('double follow never dispatches with inaccessible history or incomplete parallel tool results', async () => {
  const pending = {
    id: 's1',
    requestHeader: () => ({ config: { provider: 'p', model: 'm' } }),
    deriveMessages: () => [
      { role: 'assistant', content: [{ type: 'tool-call', id: 'a' }, { type: 'tool-call', id: 'b' }] },
      { role: 'tool', toolCallId: 'a' },
    ],
  }
  clearHistoryCache()
  for (const [session, status, reason] of [
    [undefined, 500, 'history-unavailable'],
    [pending, 409, 'prefix-unavailable'],
  ]) {
    clearHistoryCache()
    const { handler, prepareCalls } = harness({ session, defaultRoute: { provider: 'p', model: 'other' } })
    const result = await call(handler, { sessionId: 's1', text: 'draft' })
    assert.equal(prepareCalls.length, 0)
    assert.equal(result.status, status)
    assert.equal(JSON.parse(result.chunks.join('')).reason, reason)
  }
})

test('double follow still permits an empty session or no session', async () => {
  for (const sessionId of ['', 's1']) {
    const capture = {}
    const { handler } = harness({
      session: { id: 's1', deriveMessages: () => [] },
      defaultRoute: { provider: 'p', model: 'default' },
      prepareCall: streamCall([
        { type: 'text-delta', text: '<rewritten_prompt>ok</rewritten_prompt>' },
        { type: 'finish', reason: { kind: 'stop' } },
      ], capture),
    })
    await call(handler, { sessionId, text: 'draft' })
    assert.equal(capture.request.system, SYSTEM_TEMPLATE)
    assert.equal(capture.request.maxTokens, 1000)
  }
})

test('follow mode keeps the main prefix after an unexpected tool call', async () => {
  const requests = []
  const history = [
    { role: 'system', content: [{ type: 'text', text: 'Main session system.' }] },
    { role: 'user', content: [{ type: 'text', text: 'hello' }] },
    { role: 'assistant', content: [{ type: 'text', text: 'hi' }] },
  ]
  const session = {
    id: 's1',
    deriveMessages: () => history,
    requestHeader: () => ({
      config: { provider: 'session-p', model: 'session-m', maxTokens: 4096 },
      tools: [{ name: 'read', description: 'Read file', parameters: { type: 'object' } }],
    }),
    toolHistory: () => ({ tools: [], updates: [] }),
  }

  const { handler } = harness({
    session,
    prepareCall: scriptedStreamCall([
      [
        { type: 'finish', reason: { kind: 'tool-calls' } },
      ],
      [
        { type: 'text-delta', text: '<rewritten_prompt>请排查登录接口偶发 500 错误的原因。</rewritten_prompt>' },
        { type: 'finish', reason: { kind: 'stop' } },
      ],
    ], requests),
  })

  const response = await call(handler, { text: '看下登录为啥偶尔 500', sessionId: 's1' })
  assert.equal(response.status, 200)
  assert.equal(requests.length, 2)
  assert.equal(requests[0].system, undefined)
  assert.equal(requests[1].system, undefined)
  assert.equal(requests[1].sessionId, 's1')
  assert.deepEqual(requests[1].tools, requests[0].tools)
  assert.deepEqual(requests[1].toolHistory, requests[0].toolHistory)
  assert.deepEqual(requests[1].messages.slice(0, history.length), history)
  assert.ok(requests[1].messages.at(-1).content[0].text.startsWith(requests[0].messages.at(-1).content[0].text))
  assert.equal(sseEvents(response).at(-1).text, '请排查登录接口偶发 500 错误的原因。')
})

test('owner requests strip split <rewritten_prompt> wrapper tags while streaming', async () => {
  const { handler } = harness({
    config: { provider: 'config-p', model: 'config-m' },
    prepareCall: streamCall([
      { type: 'text-delta', text: '<rewri' },
      { type: 'text-delta', text: 'tten_prompt>请把 <div className="popup"> ' },
      { type: 'text-delta', text: '改成不透明</rewrit' },
      { type: 'text-delta', text: 'ten_prompt>\n说明：已优化' },
      { type: 'finish', reason: { kind: 'stop' } },
    ]),
  })
  const response = await call(handler, { text: '弹窗别透明', sessionId: 's1' })
  const events = sseEvents(response)
  const streamed = events.filter((e) => e.type === 'delta').map((e) => e.text).join('')
  assert.equal(streamed, '请把 <div className="popup"> 改成不透明')
  assert.equal(events.at(-1).type, 'done')
  assert.equal(events.at(-1).text, '请把 <div className="popup"> 改成不透明')
})

test('the Session route supplies the model when no pair is configured', async () => {
  const capture = {}
  const session = { requestHeader: () => ({ config: { provider: 'session-p', model: 'session-m', reasoningEffort: 'low' } }) }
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
  assert.equal(capture.request.reasoningEffort, 'low')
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
  const response = await call(handler, { text: 'hello' })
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

  const tooLargeBody = await call(handler, 'x'.repeat(256 * 1024 + 1))
  assert.equal(tooLargeBody.status, 413)
  assert.deepEqual(JSON.parse(tooLargeBody.chunks.join('')), { reason: 'body-too-large' })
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

test('repair keeps the better attempt and restores missing leading @ tokens after retries', async () => {
  const token = '@/Users/tny/Desktop/work/my-dsh/plugins/dsh-creator-run-code/'
  const source = `${token}\n这个插件有没有必要保留`

  const worseRetryRequests = []
  const worseRetry = harness({
    config: { provider: 'config-p', model: 'config-m' },
    prepareCall: scriptedStreamCall([
      [
        { type: 'text-delta', text: `${token} 评估插件必要性` },
        { type: 'finish', reason: { kind: 'stop' } },
      ],
      [
        { type: 'text-delta', text: '评估插件必要性' },
        { type: 'finish', reason: { kind: 'stop' } },
      ],
    ], worseRetryRequests),
  })
  const firstResponse = await call(worseRetry.handler, { text: source, sessionId: 's1' })
  assert.equal(worseRetryRequests.length, 2)
  assert.equal(sseEvents(firstResponse).at(-1).text, `${token} 评估插件必要性`)

  const droppedAllRequests = []
  const droppedAll = harness({
    config: { provider: 'config-p', model: 'config-m' },
    prepareCall: scriptedStreamCall([
      [
        { type: 'text-delta', text: '<rewritten_prompt>评估这个插件是否有保留的必要</rewritten_prompt>' },
        { type: 'finish', reason: { kind: 'stop' } },
      ],
    ], droppedAllRequests),
  })
  const secondResponse = await call(droppedAll.handler, { text: source, sessionId: 's1' })
  assert.equal(droppedAllRequests.length, 2)
  assert.equal(sseEvents(secondResponse).at(-1).text, `${token} 评估这个插件是否有保留的必要`)
})

function historyCtx() {
  clearHistoryCache()
  const state = { seq: 2, inheritedEventCount: 0, events: [{ type: 'turn/end', seq: 2 }], reads: 0, prepares: 0 }
  const service = {
    async open(id) {
      return {
        header: { id },
        inheritedEventCount: state.inheritedEventCount,
        seq: state.seq,
        isEmpty: false,
        readEvents: async () => { state.reads += 1; return state.events },
      }
    },
  }
  const ctx = {
    get: name => name === 'sessionData' ? service : undefined,
    sessions: {
      get: () => undefined,
      prepare(data) {
        state.prepares += 1
        assert.ok(data instanceof ArraySessionData)
        data.events.push({ type: 'session/end-seed' })
        return { id: data.header.id, tag: state.prepares }
      },
    },
  }
  return { ctx, state }
}

test('restoreHistory statically loads ArraySessionData and caches cold replays by seq and inherited cut', async () => {
  const signal = new AbortController().signal
  const { ctx, state } = historyCtx()

  const first = await restoreHistory(ctx, 's1', signal)
  assert.equal(first.tag, 1)
  assert.equal(state.reads, 1)
  assert.equal(await restoreHistory(ctx, 's1', signal), first)
  assert.equal(state.reads, 1)
  assert.equal(state.prepares, 1)

  state.seq = 3
  state.events = [...state.events, { type: 'turn/end', seq: 3 }]
  const advanced = await restoreHistory(ctx, 's1', signal)
  assert.notEqual(advanced, first)
  assert.equal(advanced.tag, 2)
  assert.equal(state.reads, 2)

  state.inheritedEventCount = 1
  await restoreHistory(ctx, 's1', signal)
  assert.equal(state.prepares, 3)

  clearHistoryCache()
  const fresh = historyCtx()
  const a = await restoreHistory(fresh.ctx, 'a', signal)
  await restoreHistory(fresh.ctx, 'b', signal)
  await restoreHistory(fresh.ctx, 'c', signal)
  assert.equal(await restoreHistory(fresh.ctx, 'a', signal), a)
  await restoreHistory(fresh.ctx, 'd', signal)
  assert.equal(fresh.state.prepares, 4)
  assert.equal(await restoreHistory(fresh.ctx, 'a', signal), a)
  assert.equal(fresh.state.prepares, 4)
  await restoreHistory(fresh.ctx, 'b', signal)
  assert.equal(fresh.state.prepares, 5)
})

test('a configured model missing from the catalog returns model-unavailable without dispatching', async () => {
  const { handler, prepareCalls } = harness({
    config: { provider: 'mock', model: 'removed-model' },
    listModels: async () => [{ id: 'still-here' }],
    prepareCall: streamCall([{ type: 'finish', reason: { kind: 'stop' } }]),
  })
  const response = await call(handler, { sessionId: '', text: 'draft' })
  assert.equal(response.status, 409)
  assert.deepEqual(JSON.parse(response.chunks.join('')), { reason: 'model-unavailable' })
  assert.equal(prepareCalls.length, 0)

  const present = harness({
    config: { provider: 'mock', model: 'still-here' },
    listModels: async () => [{ id: 'still-here' }],
    prepareCall: streamCall([
      { type: 'text-delta', text: '<rewritten_prompt>ok</rewritten_prompt>' },
      { type: 'finish', reason: { kind: 'stop' } },
    ]),
  })
  const ok = await call(present.handler, { sessionId: '', text: 'draft' })
  assert.equal(ok.status, 200)
  assert.equal(present.prepareCalls.length, 1)
})

test('classifyFailure recognizes removed models and statusOf maps the new codes', () => {
  const { classifyFailure, statusOf } = __testing
  assert.equal(classifyFailure({ code: 'MODEL_NOT_FOUND', message: 'not found' }), 'model-unavailable')
  assert.equal(classifyFailure({ status: 404, message: 'Model gpt-5 does not exist' }), 'model-unavailable')
  assert.equal(statusOf('model-unavailable'), 409)
  assert.equal(statusOf('history-unavailable'), 500)
})

test('withWebServices injects connection, connection:authentication (used internally by admit) and webServer', async () => {
  const { withWebServices } = await import('../upstream/transport.js')
  const seen = []
  const scope = { connection: {}, webServer: {} }
  withWebServices({ inject(keys, cb) { seen.push(keys); cb(scope) } }, (value) => assert.equal(value, scope))
  assert.deepEqual(seen, [['connection', 'connection:authentication', 'webServer']])
})
