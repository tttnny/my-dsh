import assert from 'node:assert/strict'
import { mock } from 'node:test'
import { setImmediate } from 'node:timers/promises'
import { Context } from '@deepseek-ai/cordis'
import { apply as applyConnection } from '@deepseek-ai/dsh-client-connection'

import { ACCOUNT_FACTS_PATH } from '../src/account-model-facts.ts'
import { apply as applyHost } from '../src/index.ts'
import { createFactsSource, readAccountModels } from '../src/client/facts-source.ts'
import {
  buildModelFacts,
  formatContextWindow,
  metaSegments,
} from '../src/client/model-facts.ts'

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

const providers = [
  { provider: 'magpie', settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'magpie'] },
  { provider: 'a6api', settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'a6api'] },
  { provider: 'deepseek-official', settingsNs: 'llm-deepseek', settingsPath: [] },
  { provider: 'deepseek-account', settingsNs: 'llm-deepseek-account', settingsPath: [] },
  { provider: 'kimi-coding', settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'kimi-coding'] },
]

const namespaces = [
  {
    ns: 'llm-pi-ai',
    value: {
      providers: {
        magpie: {
          displayName: 'Magpie',
          defaultContextWindow: 262144,
          defaultInput: ['text', 'image'],
          models: [
            { id: 'deepseek/deepseek-flash', name: 'DeepSeek-V4.1-Flash · DeepSeek', contextWindow: 1000000, input: ['text', 'image'] },
            { id: 'd1api/deepseek-v4.1-flash', name: 'DeepSeek V4.1 Flash · d1api', contextWindow: 1048576, input: ['text', 'image'] },
            { id: 'codex/gpt-6-luna', name: 'GPT-6-Luna · Codex', contextWindow: 272000, input: ['text', 'image'] },
            { id: 'no-window', name: 'No window', input: ['text', 'image'] },
          ],
        },
        a6api: {
          displayName: 'A6api',
          defaultContextWindow: 262144,
          defaultInput: ['text'],
          models: [
            { id: 'kimi-k3', name: 'Kimi K3 · A6api', contextWindow: 1048576, input: ['text', 'image'] },
            { id: 'qwen3.8-max', name: 'Qwen3.8 Max · A6api', input: [] },
          ],
        },
      },
    },
  },
  {
    ns: 'llm-deepseek',
    value: {
      defaultContextWindow: 1000000,
      models: [
        { id: 'deepseek-v4-pro', name: 'DeepSeek V4 Pro', contextWindow: 1000000, inputModalities: ['text'] },
        { id: 'deepseek-v4-vision', name: 'DeepSeek V4 Vision', contextWindow: 1000000, inputModalities: ['text', 'image'] },
        { id: 'quiet-vision', name: 'Deepseek quiet', contextWindow: 500000 },
      ],
    },
  },
  { ns: 'llm-deepseek-account', value: { modelOverrides: {} } },
]

const accountModels = [
  { id: 'deepseek-flash', contextWindow: 786432, inputModalities: ['text', 'image'] },
  { id: 'deepseek-v4-pro', contextWindow: 524288, inputModalities: ['text'] },
  { id: 'future-model', contextWindow: 262144 },
]
const facts = buildModelFacts(providers, namespaces, accountModels)

await test('a model that declares a context window reports it', () => {
  assert.deepEqual(facts('magpie', 'deepseek/deepseek-flash'), { contextWindow: 1000000, images: 'yes' })
})

await test('a model without a context window reports none, not the route default', () => {
  assert.equal(facts('magpie', 'no-window').contextWindow, undefined)
})

await test('an empty pi-ai input list falls back to the route default', () => {
  assert.equal(facts('a6api', 'qwen3.8-max').images, 'no')
})

await test('a route default that names images answers yes for a model that stays quiet', () => {
  assert.equal(facts('magpie', 'no-window').images, 'yes')
})

await test('a declared text-only model answers no', () => {
  assert.equal(facts('deepseek-official', 'deepseek-v4-pro').images, 'no')
})

await test('a declared image model answers yes', () => {
  assert.equal(facts('deepseek-official', 'deepseek-v4-vision').images, 'yes')
})

await test('an omitted modality list in the Messages family means text only', () => {
  assert.equal(facts('deepseek-official', 'quiet-vision').images, 'no')
})

await test('a provider the settings document never lists answers unknown on both', () => {
  assert.deepEqual(facts('deepseek-account', 'whatever'), { contextWindow: undefined, images: 'unknown' })
  assert.deepEqual(facts('kimi-coding', 'kimi-k3'), { contextWindow: undefined, images: 'unknown' })
})

await test('an account provider uses host facts and leaves missing fields unknown', () => {
  assert.deepEqual(facts('deepseek-account', 'deepseek-flash'), { contextWindow: 786432, images: 'yes' })
  assert.deepEqual(facts('deepseek-account', 'deepseek-v4-pro'), { contextWindow: 524288, images: 'no' })
  assert.deepEqual(facts('deepseek-account', 'future-model'), { contextWindow: 262144, images: 'unknown' })
  assert.deepEqual(buildModelFacts(providers, namespaces)('deepseek-account', 'deepseek-flash'), {
    contextWindow: undefined, images: 'unknown',
  })
})

await test('a model absent from the host metadata answers unknown', () => {
  assert.deepEqual(facts('deepseek-account', 'some-future-model'), { contextWindow: undefined, images: 'unknown' })
})

await test('each account model override preserves the untouched host field', () => {
  const withOverride = buildModelFacts(providers, [
    ...namespaces,
    {
      ns: 'llm-deepseek-account',
      value: {
        modelOverrides: {
          'deepseek-flash': { contextWindow: 2000000 },
          'deepseek-v4-pro': { inputModalities: ['text', 'image'] },
        },
      },
    },
  ], accountModels)
  assert.deepEqual(withOverride('deepseek-account', 'deepseek-flash'), { contextWindow: 2000000, images: 'yes' })
  assert.deepEqual(withOverride('deepseek-account', 'deepseek-v4-pro'), { contextWindow: 524288, images: 'yes' })
})

function describeMirror(initialNamespaces) {
  let view = { namespaces: initialNamespaces }
  const listeners = new Set()
  return {
    getSnapshot: () => ({ view }),
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    ensure: async () => {},
    replace(namespaces = view.namespaces) {
      view = { namespaces }
      for (const listener of listeners) listener()
    },
  }
}

for (const firstFailure of ['rejection', 'non-ok']) {
  await test(`provider metadata resumes after a directory ${firstFailure}`, async () => {
    const describe = describeMirror(namespaces)
    let reads = 0
    const facts = createFactsSource({
      describe,
      async listProviders() {
        if (++reads === 1) {
          if (firstFailure === 'rejection') throw new Error('temporarily disconnected')
          return { ok: false }
        }
        return { ok: true, value: providers }
      },
    })
    const stop = facts.start()
    try {
      await setImmediate()
      assert.equal(reads, 1)
      assert.equal(facts.source.getSnapshot()('magpie', 'codex/gpt-6-luna').contextWindow, undefined)
      describe.replace()
      await setImmediate()
      assert.equal(reads, 2)
      assert.equal(facts.source.getSnapshot()('magpie', 'codex/gpt-6-luna').contextWindow, 272000)
    } finally { stop() }
  })
}

await test('settings refresh rereads the provider address', async () => {
  let directory = providers
  const describe = describeMirror(namespaces)
  const facts = createFactsSource({ describe, listProviders: async () => ({ ok: true, value: directory }) })
  const stop = facts.start()
  try {
    await setImmediate()
    assert.equal(facts.source.getSnapshot()('magpie', 'codex/gpt-6-luna').contextWindow, 272000)
    directory = [{ provider: 'magpie', settingsNs: 'new-magpie', settingsPath: ['profile'] }]
    describe.replace([{ ns: 'new-magpie', value: { profile: { models: [{ id: 'codex/gpt-6-luna', contextWindow: 700000 }] } } }])
    await setImmediate()
    assert.equal(facts.source.getSnapshot()('magpie', 'codex/gpt-6-luna').contextWindow, 700000)
  } finally { stop() }
})

await test('reconnect and concurrent settings changes refresh once after the stale directory read', async () => {
  const describe = describeMirror(namespaces)
  const first = Promise.withResolvers()
  const next = Promise.withResolvers()
  let reconnect
  let directoryReads = 0
  const facts = createFactsSource({
    describe,
    listProviders: () => (++directoryReads === 1 ? first.promise : next.promise),
    subscribeInvalidation(listener) {
      reconnect = listener
      return () => { reconnect = undefined }
    },
  })
  const stop = facts.start()
  try {
    describe.replace()
    reconnect()
    describe.replace()
    assert.equal(directoryReads, 1)
    first.resolve({ ok: true, value: providers })
    await setImmediate()
    assert.equal(directoryReads, 2)
    assert.equal(facts.source.getSnapshot()('magpie', 'codex/gpt-6-luna').contextWindow, undefined)
    next.resolve({ ok: true, value: providers })
    await setImmediate()
    assert.equal(directoryReads, 2)
    assert.equal(facts.source.getSnapshot()('magpie', 'codex/gpt-6-luna').contextWindow, 272000)
  } finally { stop() }
  assert.equal(reconnect, undefined)
})

await test('overlapping picker loads share pending detail reads', async () => {
  const account = Promise.withResolvers()
  let providerReads = 0
  let accountReads = 0
  const facts = createFactsSource({
    describe: describeMirror(namespaces),
    async listProviders() {
      providerReads += 1
      return { ok: true, value: providers }
    },
    loadAccountModels() {
      accountReads += 1
      return account.promise
    },
  })
  const stop = facts.start()
  try {
    facts.refresh()
    facts.refresh()
    account.resolve(accountModels)
    await setImmediate()
    assert.deepEqual({ providerReads, accountReads }, { providerReads: 1, accountReads: 1 })
    assert.deepEqual(facts.source.getSnapshot()('deepseek-account', 'deepseek-flash'), {
      contextWindow: 786432, images: 'yes',
    })
  } finally { stop() }
})

await test('disposal prevents a late directory response from publishing', async () => {
  const describe = describeMirror(namespaces)
  const pending = Promise.withResolvers()
  const facts = createFactsSource({ describe, listProviders: () => pending.promise })
  const stop = facts.start()
  await setImmediate()
  const before = facts.source.getSnapshot()
  stop()
  pending.resolve({ ok: true, value: providers })
  await setImmediate()
  assert.equal(facts.source.getSnapshot(), before)
})

await test('a later read publishes updated host account defaults without a settings mirror', async () => {
  let defaults = accountModels
  const describe = describeMirror([])
  const facts = createFactsSource({
    describe,
    listProviders: async () => ({ ok: true, value: [] }),
    loadAccountModels: async () => defaults,
  })
  const stop = facts.start()
  try {
    facts.refresh()
    await setImmediate()
    assert.deepEqual(facts.source.getSnapshot()('deepseek-account', 'deepseek-flash'), {
      contextWindow: 786432, images: 'yes',
    })
    defaults = [{ id: 'deepseek-flash', contextWindow: 400000, inputModalities: ['text'] }]
    facts.refresh()
    await setImmediate()
    assert.deepEqual(facts.source.getSnapshot()('deepseek-account', 'deepseek-flash'), {
      contextWindow: 400000, images: 'no',
    })
  } finally { stop() }
})

await test('the authenticated host route serves current account facts and is withdrawn on unload', async () => {
  const ctx = new Context()
  const registered = []
  ctx.provide('webServer', { register(route) { registered.push(route); return () => {} } })
  const transport = ctx.plugin(applyConnection)
  await setImmediate()
  assert.equal(registered.find((route) => route.path === '/api')?.auth, 'required')
  const connection = ctx.get('connection')
  const authentication = ctx.get('connection.authentication')
  const guestPeer = connection.createPeer({ principal: { kind: 'other' } })
  const unregister = authentication.register({ authenticate: ({ headers }) => {
    if (headers.authorization === 'owner') return connection.browserPeer
    if (headers.authorization === 'guest') return guestPeer
    return undefined
  } })
  let reads = 0
  let models = accountModels
  ctx.provide('llm', {
    listProviders: () => [{ id: 'deepseek-account' }, { id: 'another-provider' }],
    async listModels(provider) {
      assert.equal(provider, 'deepseek-account')
      reads += 1
      return [...models, { id: 'unavailable' }]
    },
    async resolveModelInfo(provider, id, signal) {
      assert.equal(provider, 'deepseek-account')
      assert.ok(signal instanceof AbortSignal)
      const model = models.find((entry) => entry.id === id)
      if (model === undefined) throw new Error('model no longer available')
      return {
        context: model.contextWindow === undefined ? undefined : { contextWindow: model.contextWindow },
        inputModalities: model.inputModalities,
        other: 'ignored',
      }
    },
  })
  const host = ctx.plugin(applyHost)
  await setImmediate()
  const handler = connection.createSharedFetchHandler('/api')
  const request = (path = ACCOUNT_FACTS_PATH, init) => new Request(`http://localhost${path}`, init)
  const owner = authentication.authenticate({ headers: { authorization: 'owner' } }).peer
  const guest = authentication.authenticate({ headers: { authorization: 'guest' } }).peer
  const fetch = mock.method(globalThis, 'fetch', (path, init) => handler.fetch(request(path, init), owner))
  try {
    assert.equal(authentication.authenticate({ headers: {} }).rejection, 401)
    assert.equal((await handler.fetch(request(), guest)).status, 403)
    assert.equal(reads, 0)
    const signal = new AbortController().signal
    assert.deepEqual(await readAccountModels(signal), accountModels)
    models = [{ id: 'deepseek-flash', contextWindow: 400000, inputModalities: ['text'] }]
    assert.deepEqual(await readAccountModels(signal), models)
    assert.equal(reads, 2)
    await host.dispose()
    assert.equal((await handler.fetch(request(), owner)).status, 404)
    assert.equal(reads, 2)
  } finally {
    fetch.mock.restore()
    await host.dispose()
    await unregister()
    await guestPeer.dispose()
    await transport.dispose()
  }
})

await test('a model missing from a configured provider answers unknown', () => {
  assert.deepEqual(facts('magpie', 'not-in-catalog'), { contextWindow: undefined, images: 'unknown' })
})

await test('a malformed settings answer answers unknown instead of throwing', () => {
  const broken = buildModelFacts(providers, [
    { ns: 'llm-pi-ai', value: { providers: { magpie: 'not an object' } } },
    { ns: 'llm-deepseek', value: 'not an object' },
  ])
  assert.deepEqual(broken('magpie', 'anything'), { contextWindow: undefined, images: 'unknown' })
  assert.deepEqual(broken('deepseek-official', 'anything'), { contextWindow: undefined, images: 'unknown' })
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
