import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'

import { apply, __testing } from '../upstream/index.js'

const SETTINGS = __testing.SETTINGS_ENDPOINT
const MODELS = __testing.MODELS_ENDPOINT
const OWNED = { peer: { principal: { kind: 'owner' } } }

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

function catalog({ failModels = false, models = [{ id: 'mock-model', name: 'Mock Model' }] } = {}) {
  return {
    listProviders: () => [{ id: 'mock', name: 'Mock' }],
    listModels: async () => {
      if (failModels) throw new Error('models down')
      return models
    },
  }
}

function mount({
  config = {},
  admission = OWNED,
  llm = catalog(),
  editor,
  entry = {},
} = {}) {
  const routes = new Map()
  let current = JSON.parse(JSON.stringify(config))
  const effectiveEditor = editor === null
    ? undefined
    : editor === undefined
      ? {
          async edit(_entry, mutate) {
            current = mutate(current)
            return current
          },
        }
      : editor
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
    llm,
    sessions: { get: () => undefined },
    get: (name) => (name === 'configEditor' ? effectiveEditor : undefined),
    fiber: { entry },
  }
  apply(ctx, config)
  return { routes, current: () => current }
}

async function call(routes, path, body, options) {
  const request = createRequest(body, options)
  const response = new TestResponse()
  const pending = routes.get(path)(request, response)
  request.send()
  await pending
  return response
}

function json(response) {
  return JSON.parse(response.chunks.join(''))
}

test('the owner reads the combined settings', async () => {
  const { routes } = mount({
    config: {
      enhance: { provider: 'mock', model: 'mock-model', minTextLength: 2 },
      predict: { enabled: false, maxSuggestions: 4 },
    },
  })
  const response = await call(routes, SETTINGS, undefined, { method: 'GET' })
  assert.equal(response.status, 200)
  const payload = json(response)
  assert.equal(payload.values.enhance.provider, 'mock')
  assert.equal(payload.values.enhance.minTextLength, 2)
  assert.equal(payload.values.predict.enabled, false)
  assert.equal(payload.values.predict.maxSuggestions, 4)
  assert.equal(Object.hasOwn(payload.values.predict, 'delaySeconds'), false)
  assert.equal(Object.hasOwn(payload.values.predict, 'nextEnabled'), false)
  assert.equal(payload.defaults.enhance.timeoutMs, 20000)
  assert.equal(payload.defaults.predict.timeoutMs, 60000)
  assert.equal(payload.defaults.predict.maxSuggestions, 1)
  assert.deepEqual(payload.ranges.enhance.timeoutMs, [500, 120_000])
  assert.deepEqual(payload.ranges.predict.maxSuggestions, [1, 5])
  assert.equal(payload.efforts.includes('xhigh'), true)
})

test('settings writes merge into the patch config and take effect at once', async () => {
  const { routes, current } = mount({ config: { enhance: { provider: '', model: '' }, predict: { enabled: true } } })
  const response = await call(routes, SETTINGS, {
    enhance: { provider: 'mock', model: 'mock-model', timeoutMs: 5000 },
    predict: { enabled: false, maxSuggestions: 2 },
  })
  assert.equal(response.status, 200)
  const saved = json(response)
  assert.equal(saved.values.enhance.provider, 'mock')
  assert.equal(saved.values.enhance.timeoutMs, 5000)
  assert.equal(saved.values.predict.enabled, false)
  assert.equal(saved.values.predict.maxSuggestions, 2)
  assert.equal(saved.defaults.enhance.timeoutMs, 20000)
  assert.equal(current().enhance.provider, 'mock')
  assert.equal(current().predict.enabled, false)

  const read = await call(routes, SETTINGS, undefined, { method: 'GET' })
  assert.deepEqual(json(read), saved)
})

test('saving visible choices preserves hidden limits from flat and nested profiles', async () => {
  const limits = { timeoutMs: 35000, maxOutputTokens: 777, minTextLength: 8 }
  const follow = { provider: '', model: '', reasoningEffort: '' }
  for (const profile of [limits, { enhance: limits, timeoutMs: 9000 }]) {
    const { routes, current } = mount({ config: { ...profile, extra: 42, predict: { enabled: false } } })
    const response = await call(routes, SETTINGS, { enhance: follow, predict: { ...follow, reasoningEffort: 'low' } })
    assert.equal(response.status, 200)
    assert.deepEqual(json(response).values.enhance, { ...limits, ...follow })
    assert.deepEqual(current().enhance, { ...limits, ...follow })
    assert.equal(current().timeoutMs, profile.enhance ? 9000 : undefined)
    assert.equal(current().extra, 42)
    assert.equal(current().predict.enabled, false)
    assert.equal(current().predict.reasoningEffort, 'low')
    const reloaded = mount({ config: current() })
    const read = await call(reloaded.routes, SETTINGS, undefined, { method: 'GET' })
    assert.deepEqual(json(read).values, json(response).values)
  }
})

test('predict.enabled toggles alone through the draft-save endpoint without touching other predict fields', async () => {
  const { routes, current } = mount({
    config: { predict: { enabled: true, maxSuggestions: 3, reasoningEffort: 'low' } },
  })
  const off = await call(routes, SETTINGS, { predict: { enabled: false } })
  assert.equal(off.status, 200)
  assert.equal(json(off).values.predict.enabled, false)
  assert.equal(json(off).values.predict.maxSuggestions, 3)
  assert.equal(json(off).values.predict.reasoningEffort, 'low')
  assert.equal(current().predict.enabled, false)

  const on = await call(routes, SETTINGS, { predict: { enabled: true } })
  assert.equal(json(on).values.predict.enabled, true)
  assert.equal(current().predict.maxSuggestions, 3)
  assert.equal(current().predict.reasoningEffort, 'low')
})

test('settings refuse invalid values with a field path', async () => {
  const { routes } = mount({})
  const badCandidates = await call(routes, SETTINGS, { predict: { maxSuggestions: 9 } })
  assert.equal(badCandidates.status, 400)
  assert.deepEqual(json(badCandidates), { reason: 'invalid-settings', field: 'predict.maxSuggestions' })

  const badNumber = await call(routes, SETTINGS, { enhance: { maxOutputTokens: 'many' } })
  assert.equal(badNumber.status, 400)
  assert.deepEqual(json(badNumber), { reason: 'invalid-settings', field: 'enhance.maxOutputTokens' })

  const badBoolean = await call(routes, SETTINGS, { predict: { enabled: 'yes' } })
  assert.equal(badBoolean.status, 400)
  assert.deepEqual(json(badBoolean), { reason: 'invalid-settings', field: 'predict.enabled' })

  const badEffort = await call(routes, SETTINGS, { predict: { reasoningEffort: 'thinking' } })
  assert.equal(badEffort.status, 400)
  assert.deepEqual(json(badEffort), { reason: 'invalid-settings', field: 'predict.reasoningEffort' })

  const unknown = await call(routes, SETTINGS, { predict: { mystery: true } })
  assert.equal(unknown.status, 400)
  assert.deepEqual(json(unknown), { reason: 'invalid-field', field: 'predict.mystery' })
})

test('settings accept the xhigh reasoning effort through the shared whitelist', async () => {
  const { routes } = mount({})
  const response = await call(routes, SETTINGS, {
    enhance: { reasoningEffort: 'xhigh' },
    predict: { reasoningEffort: 'xhigh' },
  })
  assert.equal(response.status, 200)
  const saved = json(response)
  assert.equal(saved.values.enhance.reasoningEffort, 'xhigh')
  assert.equal(saved.values.predict.reasoningEffort, 'xhigh')
})

test('a profile with the removed nextEnabled key keeps its disabled state and loses the key on save', async () => {
  const { routes, current } = mount({ config: { predict: { nextEnabled: false } } })
  const read = await call(routes, SETTINGS, undefined, { method: 'GET' })
  assert.equal(read.status, 200)
  assert.equal(json(read).values.predict.enabled, false)

  const write = await call(routes, SETTINGS, { enhance: { timeoutMs: 5000 } })
  assert.equal(write.status, 200)
  assert.equal(json(write).values.predict.enabled, false)
  assert.equal(Object.hasOwn(current().predict, 'nextEnabled'), false)
  assert.equal(current().predict.enabled, false)

  const explicit = mount({ config: { predict: { enabled: true, nextEnabled: false } } })
  const explicitRead = await call(explicit.routes, SETTINGS, undefined, { method: 'GET' })
  assert.equal(json(explicitRead).values.predict.enabled, true)
})

test('oversized request bodies are rejected with 413', async () => {
  const { routes } = mount({})
  const response = await call(routes, SETTINGS, 'x'.repeat(256 * 1024 + 1))
  assert.equal(response.status, 413)
  assert.deepEqual(json(response), { reason: 'body-too-large' })
})

test('settings validate a changed model pair against the catalog', async () => {
  const { routes } = mount({})
  const unknownProvider = await call(routes, SETTINGS, { enhance: { provider: 'nope', model: 'mock-model' } })
  assert.equal(unknownProvider.status, 400)
  assert.deepEqual(json(unknownProvider), { reason: 'invalid-model', field: 'provider' })

  const unknownModel = await call(routes, SETTINGS, { enhance: { provider: 'mock', model: 'nope' } })
  assert.equal(unknownModel.status, 400)
  assert.deepEqual(json(unknownModel), { reason: 'invalid-model', field: 'model' })

  const halfPair = await call(routes, SETTINGS, { predict: { provider: 'mock', model: '' } })
  assert.equal(halfPair.status, 400)
  assert.deepEqual(json(halfPair), { reason: 'invalid-model', field: 'provider/model' })
})

test('a model catalog failure is reported as unavailable', async () => {
  const { routes } = mount({ llm: catalog({ failModels: true }) })
  const response = await call(routes, SETTINGS, { enhance: { provider: 'mock', model: 'mock-model' } })
  assert.equal(response.status, 503)
  assert.deepEqual(json(response), { reason: 'models-unavailable' })
})

test('settings refuse non-owners and missing config plumbing', async () => {
  let edits = 0
  const guest = mount({
    admission: { peer: { principal: { kind: 'guest' } } },
    editor: { async edit() { edits += 1 } },
  })
  const forbidden = await call(guest.routes, SETTINGS, undefined, { method: 'GET' })
  assert.equal(forbidden.status, 403)
  assert.deepEqual(json(forbidden), { reason: 'forbidden' })
  const forbiddenWrite = await call(guest.routes, SETTINGS, { predict: { enabled: false } })
  assert.equal(forbiddenWrite.status, 403)
  assert.deepEqual(json(forbiddenWrite), { reason: 'forbidden' })
  assert.equal(edits, 0)

  const anonymous = mount({ admission: { rejection: 401 } })
  const unauthorized = await call(anonymous.routes, SETTINGS, undefined, { method: 'GET' })
  assert.equal(unauthorized.status, 401)
  assert.deepEqual(json(unauthorized), { reason: 'unauthorized' })

  const noEditor = mount({ editor: null })
  const unavailable = await call(noEditor.routes, SETTINGS, { predict: { enabled: false } })
  assert.equal(unavailable.status, 503)
  assert.deepEqual(json(unavailable), { reason: 'settings-unavailable' })
})

test('a failed config write keeps the old settings', async () => {
  const { routes } = mount({
    config: { predict: { enabled: true } },
    editor: { async edit() { throw new Error('write failed') } },
  })
  const response = await call(routes, SETTINGS, { predict: { enabled: false } })
  assert.equal(response.status, 500)
  assert.deepEqual(json(response), { reason: 'save-failed' })
})

test('the model catalog is grouped and owner-only', async () => {
  const { routes } = mount({})
  const response = await call(routes, MODELS, undefined, { method: 'GET' })
  assert.equal(response.status, 200)
  assert.deepEqual(json(response), [
    { id: 'mock', name: 'Mock', models: [{ id: 'mock-model', name: 'Mock Model' }] },
  ])

  const guest = mount({ admission: { peer: { principal: { kind: 'guest' } } } })
  const forbidden = await call(guest.routes, MODELS, undefined, { method: 'GET' })
  assert.equal(forbidden.status, 403)

  const broken = mount({ llm: { listProviders: () => undefined } })
  const unavailable = await call(broken.routes, MODELS, undefined, { method: 'GET' })
  assert.equal(unavailable.status, 503)
  assert.deepEqual(json(unavailable), { reason: 'models-unavailable' })
})

test('the model catalog caches listModels and exposes model reasoning efforts', async () => {
  let calls = 0
  const llm = {
    listProviders: () => [{ id: 'mock', name: 'Mock' }],
    listModels: async () => {
      calls += 1
      return [
        { id: 'm1', name: 'M1', reasoning: { efforts: [{ id: 'low' }, { id: 'high' }] } },
        { id: 'm2', name: 'M2' },
      ]
    },
  }
  const { routes } = mount({ llm })
  const first = await call(routes, MODELS, undefined, { method: 'GET' })
  const second = await call(routes, MODELS, undefined, { method: 'GET' })
  assert.equal(first.status, 200)
  assert.deepEqual(json(first), json(second))
  assert.equal(calls, 1)
  const models = json(first)[0].models
  assert.deepEqual(models[0], { id: 'm1', name: 'M1', efforts: ['low', 'high'] })
  assert.equal(Object.hasOwn(models[1], 'efforts'), false)

  const saved = await call(routes, SETTINGS, { enhance: { provider: 'mock', model: 'm1' } })
  assert.equal(saved.status, 200)
  assert.equal(calls, 1)
})

test('listModelsCached honors the 8s TTL, dedupes in-flight loads and evicts failures', async () => {
  const { listModelsCached, MODELS_CACHE_TTL_MS } = __testing
  assert.equal(MODELS_CACHE_TTL_MS, 8_000)
  const cache = new Map()
  let calls = 0
  let fail = false
  const ctx = {
    llm: {
      listModels: async () => {
        calls += 1
        if (fail) throw new Error('down')
        return [calls]
      },
    },
  }
  const start = 100_000
  assert.deepEqual(await listModelsCached(ctx, cache, 'p', start), [1])
  assert.deepEqual(await listModelsCached(ctx, cache, 'p', start + 7_999), [1])
  assert.equal(calls, 1)
  assert.deepEqual(await listModelsCached(ctx, cache, 'p', start + 8_001), [2])
  assert.equal(calls, 2)

  cache.clear()
  const [a, b] = await Promise.all([
    listModelsCached(ctx, cache, 'p', start),
    listModelsCached(ctx, cache, 'p', start),
  ])
  assert.deepEqual(a, b)
  assert.equal(calls, 3)

  fail = true
  cache.clear()
  await assert.rejects(listModelsCached(ctx, cache, 'p', start))
  fail = false
  assert.deepEqual(await listModelsCached(ctx, cache, 'p', start), [5])
})
