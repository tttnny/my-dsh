import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { apply, inject } from '../index.js'

const SETTINGS = '/composer-prediction/settings'
const MODELS = '/composer-prediction/models'

function recorder() {
  return {
    status: 0,
    headers: null,
    body: '',
    headersSent: false,
    writableEnded: false,
    writeHead(status, headers) {
      this.status = status
      this.headers = headers
      this.headersSent = true
    },
    end(chunk) {
      this.body = chunk ?? ''
      this.writableEnded = true
    },
  }
}

function mount({ admission, llm }) {
  const routes = new Map()
  const ctx = {
    effect: (callback) => callback(),
    webServer: {
      register(route) {
        routes.set(route.path, route)
        return () => {}
      },
    },
    connection: { admit: () => admission },
    llm,
    sessions: { get: () => undefined },
    get: () => undefined,
  }
  apply(ctx, {})
  return routes
}

const owned = { peer: { principal: { kind: 'owner' } } }

const catalog = {
  listProviders: () => [{ id: 'mock', name: 'Mock' }],
  listModels: async () => [{ id: 'mock-model', name: 'Mock Model' }],
}

async function call(routes, path, request = {}) {
  const response = recorder()
  await routes.get(path).handler({ method: 'GET', headers: {}, ...request }, response)
  return response
}

test('the host declares the nested service its credential check reads', () => {
  assert.ok(inject.includes('connection.authentication'))
})

test('the client module id matches the package name', () => {
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  const client = readFileSync(new URL('../upstream/client.js', import.meta.url), 'utf8')
  assert.match(client, new RegExp(`id: '${manifest.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}'`))
})

test('the owner reads the saved settings', async () => {
  const routes = mount({ admission: owned, llm: catalog })
  const response = await call(routes, SETTINGS)
  assert.equal(response.status, 200)
  assert.deepEqual(JSON.parse(response.body), { delaySeconds: 1, provider: '', model: '' })
})

test('a non-owner principal is refused', async () => {
  const routes = mount({ admission: { peer: { principal: { kind: 'guest' } } }, llm: catalog })
  const response = await call(routes, SETTINGS)
  assert.equal(response.status, 403)
  assert.deepEqual(JSON.parse(response.body), { reason: 'forbidden' })
})

test('a refused credential keeps its status', async () => {
  const routes = mount({ admission: { rejection: 401 }, llm: catalog })
  const response = await call(routes, SETTINGS)
  assert.equal(response.status, 401)
  assert.deepEqual(JSON.parse(response.body), { reason: 'unauthorized' })
})

test('the owner lists the model catalog', async () => {
  const routes = mount({ admission: owned, llm: catalog })
  const response = await call(routes, MODELS)
  assert.equal(response.status, 200)
  assert.deepEqual(JSON.parse(response.body), [
    { id: 'mock', name: 'Mock', models: [{ id: 'mock-model', name: 'Mock Model' }] },
  ])
})

test('the model catalog refuses a non-owner', async () => {
  const routes = mount({ admission: { peer: { principal: { kind: 'guest' } } }, llm: catalog })
  const response = await call(routes, MODELS)
  assert.equal(response.status, 403)
})
