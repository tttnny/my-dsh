import assert from 'node:assert/strict'
import { mock } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { Context } from '@deepseek-ai/cordis'
import { apply as applyConnection } from '@deepseek-ai/dsh-client-connection'

import { MODEL_FACTS_PATH } from '../src/model-facts-protocol.ts'
import { apply as applyHost } from '../src/index.ts'
import { createFactsSource, readModelFacts } from '../src/client/facts-source.ts'
import { factsFromRows, formatContextWindow, metaSegments } from '../src/client/model-facts.ts'

let passed = 0
let total = 0
async function test(label, fn) {
  total += 1
  try {
    await fn()
    passed += 1
    console.log(`  ok   ${label}`)
  } catch (error) {
    console.error(`  FAIL ${label}: ${error.message}`)
    throw error
  }
}

const modelInfos = {
  'magpie/a': { context: { contextWindow: 1000000 }, inputModalities: ['text', 'image'] },
  'magpie/b': {},
  'a6api/kimi': { context: { contextWindow: 1048576 }, inputModalities: ['text'] },
}

function fakeLlm(overrides = {}) {
  return {
    listProviders: () => [{ id: 'magpie', name: 'Magpie' }, { id: 'a6api', name: 'A6api' }],
    async listModels(provider) {
      return provider === 'magpie' ? [{ id: 'a' }, { id: 'b' }] : [{ id: 'kimi' }]
    },
    async resolveModelInfo(provider, id, signal) {
      assert.ok(signal instanceof AbortSignal)
      const info = modelInfos[`${provider}/${id}`]
      if (info === undefined) throw new Error('no such model')
      return info
    },
    ...overrides,
  }
}

async function bootHost(llm = fakeLlm()) {
  const ctx = new Context()
  const registered = []
  ctx.provide('webServer', { register(route) { registered.push(route); return () => {} } })
  const transport = ctx.plugin(applyConnection)
  await setImmediate()
  const connection = ctx.get('connection')
  const authentication = ctx.get('connection:authentication')
  const unregister = authentication.register({ authenticate: ({ headers }) => {
    if (headers.authorization === 'owner') return connection.browserPeer
    return undefined
  } })
  ctx.provide('llm', llm)
  const host = ctx.plugin(applyHost)
  await setImmediate()
  const handler = connection.createSharedFetchHandler('/api')
  const owner = authentication.authenticate({ headers: { authorization: 'owner' } }).peer
  return {
    ctx,
    connection,
    handler,
    owner,
    authentication,
    async dispose() {
      await host.dispose()
      await unregister()
      await transport.dispose()
    },
  }
}

await test('the host route resolves context and modalities for every provider model through llm.resolveModelInfo', async () => {
  const llm = fakeLlm()
  const boot = await bootHost(llm)
  try {
    const response = await boot.handler.fetch(new Request(`http://localhost${MODEL_FACTS_PATH}`), boot.owner)
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), [
      { provider: 'magpie', model: 'a', contextWindow: 1000000, inputModalities: ['text', 'image'] },
      { provider: 'magpie', model: 'b' },
      { provider: 'a6api', model: 'kimi', contextWindow: 1048576, inputModalities: ['text'] },
    ])
  } finally { await boot.dispose() }
})

await test('the route omits unknown fields instead of guessing them', async () => {
  const boot = await bootHost(fakeLlm({
    async resolveModelInfo(provider, id) {
      if (id === 'a') return { context: { contextWindow: 1000000 }, inputModalities: ['text', 'image'] }
      return {}
    },
  }))
  try {
    const response = await boot.handler.fetch(new Request(`http://localhost${MODEL_FACTS_PATH}`), boot.owner)
    assert.deepEqual(await response.json(), [
      { provider: 'magpie', model: 'a', contextWindow: 1000000, inputModalities: ['text', 'image'] },
      { provider: 'magpie', model: 'b' },
      { provider: 'a6api', model: 'kimi' },
    ])
  } finally { await boot.dispose() }
})

await test('a provider whose listModels fails is skipped without hiding the rest', async () => {
  const llm = fakeLlm({
    async listModels(provider) {
      if (provider === 'a6api') throw new Error('provider offline')
      return [{ id: 'a' }]
    },
  })
  const boot = await bootHost(llm)
  try {
    const response = await boot.handler.fetch(new Request(`http://localhost${MODEL_FACTS_PATH}`), boot.owner)
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), [
      { provider: 'magpie', model: 'a', contextWindow: 1000000, inputModalities: ['text', 'image'] },
    ])
  } finally { await boot.dispose() }
})

await test('a model whose resolveModelInfo rejects is dropped and the rest survive', async () => {
  const boot = await bootHost(fakeLlm({
    async resolveModelInfo(provider, id) {
      if (id === 'b') throw new Error('cannot resolve')
      return modelInfos[`${provider}/${id}`]
    },
  }))
  try {
    const response = await boot.handler.fetch(new Request(`http://localhost${MODEL_FACTS_PATH}`), boot.owner)
    assert.deepEqual(await response.json(), [
      { provider: 'magpie', model: 'a', contextWindow: 1000000, inputModalities: ['text', 'image'] },
      { provider: 'a6api', model: 'kimi', contextWindow: 1048576, inputModalities: ['text'] },
    ])
  } finally { await boot.dispose() }
})

await test('the route answers 503 when the provider list itself throws', async () => {
  const boot = await bootHost(fakeLlm({ listProviders: () => { throw new Error('no llm') } }))
  try {
    const response = await boot.handler.fetch(new Request(`http://localhost${MODEL_FACTS_PATH}`), boot.owner)
    assert.equal(response.status, 503)
  } finally { await boot.dispose() }
})

await test('listModels inputModalities fill in when resolveModelInfo omits them', async () => {
  const boot = await bootHost(fakeLlm({
    async listModels() { return [{ id: 'a', inputModalities: ['text'] }] },
    async resolveModelInfo() { return { context: { contextWindow: 1234 } } },
  }))
  try {
    const response = await boot.handler.fetch(new Request(`http://localhost${MODEL_FACTS_PATH}`), boot.owner)
    const rows = await response.json()
    assert.ok(rows.every((row) => row.inputModalities?.join(',') === 'text'))
  } finally { await boot.dispose() }
})

await test('host caches facts across requests, coalesces concurrent misses, and invalidates on llm events', async () => {
  const gate = Promise.withResolvers()
  let resolves = 0
  let listCalls = 0
  const boot = await bootHost(fakeLlm({
    async listModels(provider) {
      listCalls += 1
      return provider === 'magpie' ? [{ id: 'a' }, { id: 'b' }] : [{ id: 'kimi' }]
    },
    async resolveModelInfo(provider, id, signal) {
      resolves += 1
      assert.ok(signal instanceof AbortSignal)
      await gate.promise
      return modelInfos[`${provider}/${id}`]
    },
  }))
  const get = () => boot.handler.fetch(new Request(`http://localhost${MODEL_FACTS_PATH}`), boot.owner)
  try {
    const pending = Promise.all([get(), get(), get(), get(), get()])
    await setImmediate()
    assert.equal(resolves, 3, '供应商并发拉取后 3 个模型一起进入解析且共享同一轮扫描')
    gate.resolve()
    for (const response of await pending) {
      assert.equal(response.status, 200)
      assert.equal((await response.json()).length, 3)
    }
    assert.equal(resolves, 3, '5 个并发请求共享同一次扫描，总解析数只算一轮')
    assert.equal(listCalls, 2)
    assert.equal((await (await get()).json()).length, 3)
    assert.equal(resolves, 3, 'TTL 内再次请求命中服务端缓存')
    assert.equal(listCalls, 2)

    boot.ctx.emit('llm/models-updated', 'magpie')
    assert.equal((await (await get()).json()).length, 3)
    assert.equal(resolves, 6, 'llm/models-updated 使缓存失效')

    boot.ctx.emit('llm/adapters-updated')
    assert.equal((await (await get()).json()).length, 3)
    assert.equal(resolves, 9, 'llm/adapters-updated 使缓存失效')
  } finally { await boot.dispose() }
})

await test('listModels across providers runs concurrently instead of serially', async () => {
  const magpieCalled = Promise.withResolvers()
  const a6apiCalled = Promise.withResolvers()
  const gate = Promise.withResolvers()
  const boot = await bootHost(fakeLlm({
    async listModels(provider) {
      if (provider === 'magpie') {
        magpieCalled.resolve()
        await gate.promise
      } else {
        a6apiCalled.resolve()
      }
      return provider === 'magpie' ? [{ id: 'a' }, { id: 'b' }] : [{ id: 'kimi' }]
    },
  }))
  let timer
  try {
    const responsePromise = boot.handler.fetch(new Request(`http://localhost${MODEL_FACTS_PATH}`), boot.owner)
    await Promise.race([
      Promise.all([magpieCalled.promise, a6apiCalled.promise]),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('listModels ran serially')), 300) }),
    ])
    clearTimeout(timer)
    gate.resolve()
    const response = await responsePromise
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), [
      { provider: 'magpie', model: 'a', contextWindow: 1000000, inputModalities: ['text', 'image'] },
      { provider: 'magpie', model: 'b' },
      { provider: 'a6api', model: 'kimi', contextWindow: 1048576, inputModalities: ['text'] },
    ])
  } finally {
    clearTimeout(timer)
    gate.resolve()
    await boot.dispose()
  }
})

await test('partial listModels failure is not cached so a later request can retry the failed provider', async () => {
  let fail = true
  let resolves = 0
  const boot = await bootHost(fakeLlm({
    async listModels(provider) {
      if (provider === 'a6api' && fail) throw new Error('provider offline')
      return provider === 'magpie' ? [{ id: 'a' }, { id: 'b' }] : [{ id: 'kimi' }]
    },
    async resolveModelInfo(provider, id) {
      resolves += 1
      return modelInfos[`${provider}/${id}`]
    },
  }))
  const get = () => boot.handler.fetch(new Request(`http://localhost${MODEL_FACTS_PATH}`), boot.owner)
  try {
    assert.equal((await (await get()).json()).length, 2)
    fail = false
    assert.equal((await (await get()).json()).length, 3, '上次不完整结果未入缓存，下次立即补拉成功供应商')
    assert.equal(resolves, 5)
    assert.equal((await (await get()).json()).length, 3)
    assert.equal(resolves, 5, '完整结果随后正常缓存')
  } finally { await boot.dispose() }
})

await test('the authenticated host route is owner-only and is withdrawn on unload', async () => {
  const boot = await bootHost()
  const request = () => new Request(`http://localhost${MODEL_FACTS_PATH}`)
  try {
    assert.equal(boot.authentication.authenticate({ headers: {} }).rejection, 401)
    const stranger = boot.connection.createPeer({ principal: { kind: 'other' } })
    assert.equal((await boot.handler.fetch(request(), stranger)).status, 403)
    await stranger.dispose()
    assert.equal((await boot.handler.fetch(request(), boot.owner)).status, 200)
  } finally { await boot.dispose() }
  assert.equal((await boot.handler.fetch(request(), boot.owner)).status, 404)
})

await test('readModelFacts reads the host route and rejects a non-ok answer', async () => {
  const boot = await bootHost()
  const fetchMock = mock.method(globalThis, 'fetch', (path, init) => {
    assert.equal(path, MODEL_FACTS_PATH)
    assert.ok(init.signal instanceof AbortSignal)
    return boot.handler.fetch(new Request(`http://localhost${path}`), boot.owner)
  })
  try {
    const rows = await readModelFacts(new AbortController().signal)
    assert.deepEqual(rows, [
      { provider: 'magpie', model: 'a', contextWindow: 1000000, inputModalities: ['text', 'image'] },
      { provider: 'magpie', model: 'b' },
      { provider: 'a6api', model: 'kimi', contextWindow: 1048576, inputModalities: ['text'] },
    ])
  } finally {
    fetchMock.mock.restore()
    await boot.dispose()
  }
  mock.method(globalThis, 'fetch', async () => new Response(null, { status: 503 }))
  try {
    await assert.rejects(() => readModelFacts(new AbortController().signal), /503/)
  } finally {
    mock.restoreAll()
  }
})

await test('factsFromRows answers known facts and keeps missing fields unknown', () => {
  const facts = factsFromRows([
    { provider: 'magpie', model: 'a', contextWindow: 1000000, inputModalities: ['text', 'image'] },
    { provider: 'magpie', model: 'b', contextWindow: 272000 },
    { provider: 'a6api', model: 'kimi', inputModalities: ['text'] },
  ])
  assert.deepEqual(facts('magpie', 'a'), { contextWindow: 1000000, images: 'yes' })
  assert.deepEqual(facts('magpie', 'b'), { contextWindow: 272000, images: 'unknown' })
  assert.deepEqual(facts('a6api', 'kimi'), { contextWindow: undefined, images: 'no' })
  assert.deepEqual(facts('missing', 'x'), { contextWindow: undefined, images: 'unknown' })
  assert.deepEqual(factsFromRows([])('magpie', 'a'), { contextWindow: undefined, images: 'unknown' })
  assert.deepEqual(factsFromRows([{ provider: 'x', model: 'y', contextWindow: 0 }])('x', 'y'), {
    contextWindow: undefined, images: 'unknown',
  })
})

await test('createFactsSource is lazy at start and reads on refresh', async () => {
  let reads = 0
  const facts = createFactsSource({
    loadFacts: async () => { reads += 1; return [{ provider: 'magpie', model: 'a', contextWindow: 1000000 }] },
  })
  const stop = facts.start()
  try {
    await setImmediate()
    assert.equal(reads, 0, 'start 只订阅失效事件，不预拉全量模型元数据')
    facts.source.refresh()
    await setImmediate()
    assert.equal(reads, 1)
    assert.deepEqual(facts.source.getSnapshot()('magpie', 'a'), { contextWindow: 1000000, images: 'unknown' })
    facts.refresh()
    await setImmediate()
    assert.equal(reads, 2)
  } finally { stop() }
})

await test('invalidation rereads facts and overlapping reads coalesce into one follow-up', async () => {
  const first = Promise.withResolvers()
  const next = Promise.withResolvers()
  let reads = 0
  let invalidate
  const facts = createFactsSource({
    loadFacts: () => (++reads === 1 ? first.promise : next.promise),
    subscribeInvalidation(listener) { invalidate = listener; return () => { invalidate = undefined } },
  })
  const stop = facts.start()
  try {
    invalidate()
    await setImmediate()
    assert.equal(reads, 0, '首次打开弹窗前的失效事件不触发预拉')
    facts.refresh()
    await setImmediate()
    assert.equal(reads, 1)
    invalidate()
    assert.equal(reads, 1)
    first.resolve([{ provider: 'magpie', model: 'a', contextWindow: 1000000 }])
    await setImmediate()
    assert.equal(reads, 2)
    assert.equal(facts.source.getSnapshot()('magpie', 'a').contextWindow, undefined)
    next.resolve([{ provider: 'magpie', model: 'a', contextWindow: 272000 }])
    await setImmediate()
    assert.equal(reads, 2)
    assert.equal(facts.source.getSnapshot()('magpie', 'a').contextWindow, 272000)
  } finally { stop() }
  assert.equal(invalidate, undefined)
})

await test('disposal prevents a late facts response from publishing', async () => {
  const pending = Promise.withResolvers()
  const facts = createFactsSource({ loadFacts: () => pending.promise })
  const stop = facts.start()
  facts.refresh()
  await setImmediate()
  const before = facts.source.getSnapshot()
  stop()
  pending.resolve([{ provider: 'magpie', model: 'a', contextWindow: 1000000 }])
  await setImmediate()
  assert.equal(facts.source.getSnapshot(), before)
})

await test('a failed facts read leaves the previous lookup in place', async () => {
  let fail = false
  const facts = createFactsSource({
    loadFacts: async () => {
      if (fail) throw new Error('offline')
      return [{ provider: 'magpie', model: 'a', contextWindow: 1000000 }]
    },
  })
  const stop = facts.start()
  try {
    facts.refresh()
    await setImmediate()
    fail = true
    facts.refresh()
    await setImmediate()
    assert.equal(facts.source.getSnapshot()('magpie', 'a').contextWindow, 1000000)
  } finally { stop() }
})

await test('context windows abbreviate to one number and one unit', () => {
  assert.equal(formatContextWindow(1000000), '1M ctx')
  assert.equal(formatContextWindow(1048576), '1M ctx')
  assert.equal(formatContextWindow(1500000), '1.5M ctx')
  assert.equal(formatContextWindow(977000), '977k ctx')
  assert.equal(formatContextWindow(272000), '272k ctx')
  assert.equal(formatContextWindow(393216), '393k ctx')
  assert.equal(formatContextWindow(512), '512 ctx')
})

await test('the metadata line lists what the document answers, in order', () => {
  assert.deepEqual(
    metaSegments({
      providerName: 'Magpie',
      facts: { contextWindow: 1000000, images: 'yes' },
      thinks: true,
      effortLabel: '思考',
      imageLabel: '图片输入',
    }),
    ['Magpie', '1M ctx', '思考', '图片输入'],
  )
})

await test('the metadata line omits the provider, the image answer, and thinking when absent', () => {
  assert.deepEqual(
    metaSegments({
      facts: { contextWindow: undefined, images: 'unknown' },
      thinks: false,
      effortLabel: '思考',
      imageLabel: '图片输入',
    }),
    [],
  )
  assert.deepEqual(
    metaSegments({
      facts: { contextWindow: 272000, images: 'no' },
      thinks: false,
      effortLabel: '思考',
      imageLabel: '图片输入',
    }),
    ['272k ctx'],
  )
})

await test('a definite no-image answer is omitted like an unknown one', () => {
  assert.deepEqual(
    metaSegments({
      facts: { contextWindow: 1000000, images: 'no' },
      thinks: true,
      effortLabel: '思考',
      imageLabel: '图片输入',
    }),
    ['1M ctx', '思考'],
  )
})

console.log(passed === total ? `\nfacts: PASS (${passed}/${total})` : `\nfacts: FAIL (${total - passed} of ${total})`)
process.exit(passed === total ? 0 : 1)
