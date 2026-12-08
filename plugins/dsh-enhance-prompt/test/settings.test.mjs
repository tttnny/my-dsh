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
      predict: { enabled: false, delaySeconds: 4 },
    },
  })
  const response = await call(routes, SETTINGS, undefined, { method: 'GET' })
  assert.equal(response.status, 200)
  const settings = json(response)
  assert.equal(settings.enhance.provider, 'mock')
  assert.equal(settings.enhance.minTextLength, 2)
  assert.equal(settings.predict.enabled, false)
  assert.equal(settings.predict.nextEnabled, true)
  assert.equal(settings.predict.continueEnabled, true)
  assert.equal(settings.predict.shortcutEnabled, true)
  assert.equal(settings.predict.delaySeconds, 4)
  assert.equal(settings.predict.maxSuggestions, 3)
})

test('settings writes merge into the patch config and take effect at once', async () => {
  const { routes, current } = mount({ config: { enhance: { provider: '', model: '' }, predict: { enabled: true } } })
  const response = await call(routes, SETTINGS, {
    enhance: { provider: 'mock', model: 'mock-model', timeoutMs: 5000 },
    predict: { enabled: false, nextEnabled: false, continueEnabled: true, shortcutEnabled: false, delaySeconds: 3, maxSuggestions: 2 },
  })
  assert.equal(response.status, 200)
  const saved = json(response)
  assert.equal(saved.enhance.provider, 'mock')
  assert.equal(saved.enhance.timeoutMs, 5000)
  assert.equal(saved.predict.enabled, false)
  assert.equal(saved.predict.nextEnabled, false)
  assert.equal(saved.predict.continueEnabled, true)
  assert.equal(saved.predict.shortcutEnabled, false)
  assert.equal(saved.predict.delaySeconds, 3)
  assert.equal(saved.predict.maxSuggestions, 2)
  assert.equal(current().enhance.provider, 'mock')
  assert.equal(current().predict.enabled, false)

  const read = await call(routes, SETTINGS, undefined, { method: 'GET' })
  assert.deepEqual(json(read), saved)
})

test('settings refuse invalid values with a field path', async () => {
  const { routes } = mount({})
  const badDelay = await call(routes, SETTINGS, { predict: { delaySeconds: 0 } })
  assert.equal(badDelay.status, 400)
  assert.deepEqual(json(badDelay), { reason: 'invalid-settings', field: 'predict.delaySeconds' })

  const badNumber = await call(routes, SETTINGS, { enhance: { maxOutputTokens: 'many' } })
  assert.equal(badNumber.status, 400)
  assert.deepEqual(json(badNumber), { reason: 'invalid-settings', field: 'enhance.maxOutputTokens' })

  const badBoolean = await call(routes, SETTINGS, { predict: { nextEnabled: 'yes' } })
  assert.equal(badBoolean.status, 400)
  assert.deepEqual(json(badBoolean), { reason: 'invalid-settings', field: 'predict.nextEnabled' })

  const badEffort = await call(routes, SETTINGS, { predict: { reasoningEffort: 'thinking' } })
  assert.equal(badEffort.status, 400)
  assert.deepEqual(json(badEffort), { reason: 'invalid-settings', field: 'predict.reasoningEffort' })

  const unknown = await call(routes, SETTINGS, { predict: { mystery: true } })
  assert.equal(unknown.status, 400)
  assert.deepEqual(json(unknown), { reason: 'invalid-field', field: 'predict.mystery' })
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
})
