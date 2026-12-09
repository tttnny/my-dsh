import test from 'node:test'
import assert from 'node:assert/strict'

import {
  __testing,
  createPredictionStore,
  openPredictionStore,
} from '../upstream/prediction-store.js'

const { PREDICTION_STORE_UNIT, PREDICTION_STORE_VERSION, recordKey, selectBackend } = __testing

function fakeUnit(records = {}) {
  return {
    records: new Map(Object.entries(records)),
    writes: [],
    closed: false,
    async loadAll() {
      return { tables: { turns: Object.fromEntries(this.records) }, global: null }
    },
    async putRecord(table, key, value) {
      this.writes.push({ table, key, value })
      this.records.set(key, JSON.parse(JSON.stringify(value)))
    },
    async close() {
      this.closed = true
    },
  }
}

test('begin records a turn once and finish persists its settled result', async () => {
  const unit = fakeUnit()
  const store = createPredictionStore(unit)

  assert.equal(await store.begin('session-a', 1), true)
  assert.equal(await store.begin('session-a', 1), false)
  assert.equal(store.get('session-a', 1).status, 'pending')
  assert.equal(store.get('session-a', 2), undefined)
  assert.equal(store.latest('session-a').status, 'pending')

  await store.finish('session-a', 1, { status: 'ready', items: ['first', 'second'] })
  assert.equal(store.latest('session-a').status, 'ready')
  assert.deepEqual(store.latest('session-a').items, ['first', 'second'])
  assert.equal(store.latest('session-a').turn, 1)
  assert.equal(unit.writes.length, 2)
  assert.equal(unit.writes[1].key, recordKey('session-a', 1))
})

test('a reopened store reads the latest persisted turn', async () => {
  const unit = fakeUnit()
  const first = createPredictionStore(unit)
  await first.begin('session-a', 2)
  await first.finish('session-a', 2, { status: 'ready', items: ['keep me'] })

  const snapshot = await unit.loadAll()
  const reopened = createPredictionStore(fakeUnit(snapshot.tables.turns), { turns: snapshot.tables.turns })
  assert.equal(reopened.latest('session-a').status, 'ready')
  assert.deepEqual(reopened.latest('session-a').items, ['keep me'])
  assert.equal(reopened.latest('session-a').turn, 2)
})

test('stale pending records become errors when a store reopens', async () => {
  const unit = fakeUnit({
    [recordKey('session-a', 4)]: {
      sessionId: 'session-a',
      turn: 4,
      status: 'pending',
      items: [],
      updatedAt: 1,
    },
  })
  const store = createPredictionStore(unit, { turns: Object.fromEntries(unit.records) })
  await store.recoverPending()
  assert.equal(store.latest('session-a').status, 'error')
  assert.equal(store.latest('session-a').reason, 'interrupted')
})

test('openPredictionStore uses the first mounted KV backend', async () => {
  const descriptors = []
  const unit = fakeUnit()
  const backend = {
    kv: {
      async open(descriptor) {
        descriptors.push(descriptor)
        return unit
      },
    },
  }
  const ctx = {
    get(name) {
      assert.equal(name, 'storage')
      return {
        backend: {
          names: () => ['readonly', 'json'],
          get(name) {
            return name === 'json' ? backend : {}
          },
        },
      }
    },
  }

  const store = openPredictionStore(ctx)
  await store
  assert.deepEqual(descriptors, [{
    name: PREDICTION_STORE_UNIT,
    version: PREDICTION_STORE_VERSION,
    tables: ['turns'],
    hasGlobal: false,
    layout: 'per-record',
  }])
  assert.equal(selectBackend({ backend: { names: () => [] } }), undefined)
})

test('records reject malformed values and only keep ready items', () => {
  assert.equal(__testing.normalizeRecord(null), null)
  assert.equal(__testing.normalizeRecord({ sessionId: '', turn: 1, status: 'ready' }), null)
  assert.equal(__testing.normalizeRecord({ sessionId: 's', turn: -1, status: 'ready' }), null)
  assert.deepEqual(__testing.normalizeRecord({
    sessionId: 's',
    turn: 1,
    status: 'ready',
    items: ['a', '', 3],
  }), {
    sessionId: 's',
    turn: 1,
    status: 'ready',
    items: ['a'],
    reason: undefined,
    updatedAt: 0,
  })
  assert.deepEqual(__testing.normalizeRecord({
    sessionId: 's',
    turn: 1,
    status: 'error',
    items: ['ignored'],
    reason: 'boom',
    updatedAt: 5,
  }), {
    sessionId: 's',
    turn: 1,
    status: 'error',
    items: [],
    reason: 'boom',
    updatedAt: 5,
  })
})
