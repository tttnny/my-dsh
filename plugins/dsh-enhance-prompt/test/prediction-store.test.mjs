import test from 'node:test'
import assert from 'node:assert/strict'

import {
  __testing,
  createPredictionStore,
  openPredictionStore,
} from '../upstream/prediction-store.js'

const {
  PREDICTION_STORE_UNIT,
  PREDICTION_STORE_VERSION,
  PREDICTION_RETENTION_TURNS,
  recordKey,
  selectBackend,
} = __testing

function fakeUnit(records = {}) {
  return {
    records: new Map(Object.entries(records)),
    writes: [],
    deletes: [],
    closed: false,
    async loadAll() {
      return { tables: { turns: Object.fromEntries(this.records) }, global: null }
    },
    async putRecord(table, key, value) {
      this.writes.push({ table, key, value })
      this.records.set(key, JSON.parse(JSON.stringify(value)))
    },
    async deleteRecords(table, keys) {
      for (const key of keys) {
        this.deletes.push({ table, key })
        this.records.delete(key)
      }
    },
    async deleteRecord(table, key) {
      return this.deleteRecords(table, [key])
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

test('retry replaces an error record in place and refuses an in-flight pending record', async () => {
  const unit = fakeUnit()
  const store = createPredictionStore(unit)
  await store.begin('session-a', 1)
  await store.finish('session-a', 1, { status: 'error', items: [], reason: 'boom' })
  assert.equal(store.get('session-a', 1).status, 'error')
  assert.equal(await store.begin('session-a', 1), false)

  assert.equal(await store.retry('session-a', 1), true)
  assert.equal(store.get('session-a', 1).status, 'pending')
  assert.equal(store.get('session-a', 1).reason, undefined)
  assert.deepEqual(store.get('session-a', 1).items, [])
  assert.equal(store.latest('session-a').status, 'pending')
  assert.equal(unit.records.get(recordKey('session-a', 1)).status, 'pending')
  assert.equal(await store.retry('session-a', 1), false)

  await store.finish('session-a', 1, { status: 'ready', items: ['fresh after retry'] })
  assert.deepEqual(store.get('session-a', 1).items, ['fresh after retry'])
  assert.equal(unit.records.size, 1)

  const legacyKey = 'legacy-retry-key'
  const legacyStore = createPredictionStore(unit, {
    turns: { [legacyKey]: { sessionId: 'legacy', turn: 3, status: 'error', items: [], reason: 'old', updatedAt: 1 } },
  })
  assert.equal(await legacyStore.retry('legacy', 3), true)
  assert.equal(legacyStore.get('legacy', 3).status, 'pending')
  assert.equal(unit.writes.at(-1).key, legacyKey)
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

test('interrupted background predictions settle without a model error or duplicate request on reopen', async () => {
  const now = Date.now()
  const unit = fakeUnit({
    [recordKey('old', 1)]: { sessionId: 'old', turn: 1, status: 'error', items: [], reason: 'interrupted', updatedAt: now },
    [recordKey('real', 2)]: { sessionId: 'real', turn: 2, status: 'error', items: [], reason: 'timeout', updatedAt: now },
    [recordKey('session-a', 4)]: {
      sessionId: 'session-a',
      turn: 4,
      status: 'pending',
      items: [],
      updatedAt: now,
    },
  })
  const store = createPredictionStore(unit, { turns: Object.fromEntries(unit.records) })
  await store.recoverPending()
  assert.equal(store.latest('session-a').status, 'none')
  assert.equal(await store.begin('session-a', 4), false)
  assert.equal(store.latest('session-a').reason, 'interrupted')
  assert.equal(store.latest('old').status, 'none')
  assert.equal(store.latest('real').status, 'error')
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

function settled(sessionId, turn, items = [`suggestion-${turn}`]) {
  return { sessionId, turn, status: 'ready', items, updatedAt: Date.now() + turn }
}

test('latest uses a per-session index and never downgrades when an older turn finishes', async () => {
  const store = createPredictionStore(undefined, {
    turns: {
      [recordKey('session-a', 2)]: settled('session-a', 2),
      [recordKey('session-a', 5)]: settled('session-a', 5),
      [recordKey('session-b', 1)]: settled('session-b', 1),
    },
  })
  assert.equal(store.latest('session-a').turn, 5)
  assert.equal(store.latest('session-b').turn, 1)

  assert.equal(await store.begin('session-a', 3), true)
  assert.equal(store.latest('session-a').turn, 5)
  await store.finish('session-a', 3, { status: 'ready', items: ['three'] })
  assert.equal(store.latest('session-a').turn, 5)

  assert.equal(await store.begin('session-a', 6), true)
  assert.equal(store.latest('session-a').turn, 6)
  assert.equal(store.latest('session-a').status, 'pending')
  await store.finish('session-a', 6, { status: 'ready', items: ['six'] })
  assert.deepEqual(store.latest('session-a').items, ['six'])
  assert.equal(store.latest('session-b').turn, 1)
})

test('retention keeps the newest turns per session and removes old KV records', async () => {
  const turns = {}
  for (let turn = 0; turn < PREDICTION_RETENTION_TURNS + 5; turn += 1) {
    turns[recordKey('session-a', turn)] = settled('session-a', turn)
  }
  turns[recordKey('session-b', 1)] = settled('session-b', 1)
  const unit = fakeUnit(turns)
  const store = createPredictionStore(unit, { turns })

  await store.recoverPending()

  const cutoff = PREDICTION_RETENTION_TURNS === 0 ? 0 : 5
  assert.equal(store.get('session-a', cutoff - 1), undefined)
  assert.ok(store.get('session-a', cutoff))
  assert.ok(store.get('session-a', cutoff + PREDICTION_RETENTION_TURNS - 1))
  assert.equal(store.latest('session-a').turn, cutoff + PREDICTION_RETENTION_TURNS - 1)
  assert.equal([...unit.records.keys()].filter((key) => key.startsWith('session-a_')).length, PREDICTION_RETENTION_TURNS)
  assert.equal(unit.records.has(recordKey('session-b', 1)), true)
  assert.ok(unit.deletes.some((entry) => entry.key === recordKey('session-a', cutoff - 1)))

  const nextTurn = cutoff + PREDICTION_RETENTION_TURNS
  await store.begin('session-a', nextTurn)
  await store.finish('session-a', nextTurn, { status: 'ready', items: ['newest'] })
  assert.equal(store.get('session-a', cutoff), undefined)
  assert.ok(store.get('session-a', cutoff + 1))
  assert.equal(store.latest('session-a').turn, nextTurn)
  assert.equal([...unit.records.keys()].filter((key) => key.startsWith('session-a_')).length, PREDICTION_RETENTION_TURNS)
})

test('legacy record keys remain readable, idempotent, and update in place', async () => {
  const legacyKey = 'legacy-format-key'
  const legacy = { sessionId: 'session-legacy', turn: 7, status: 'ready', items: ['legacy'], updatedAt: Date.now() }
  const unit = fakeUnit({ [legacyKey]: legacy })
  const store = createPredictionStore(unit, { turns: { [legacyKey]: legacy } })

  assert.equal(store.latest('session-legacy').turn, 7)
  assert.deepEqual(store.get('session-legacy', 7).items, ['legacy'])
  assert.equal(await store.begin('session-legacy', 7), false)

  await store.finish('session-legacy', 7, { status: 'ready', items: ['updated'] })
  assert.equal(unit.writes.at(-1).key, legacyKey)
  assert.equal(unit.records.has(recordKey('session-legacy', 7)), false)
  assert.deepEqual(store.latest('session-legacy').items, ['updated'])
})

test('global pruning caps active sessions and drops sessions idle beyond 30 days while keeping pending', async () => {
  const { PREDICTION_MAX_SESSIONS, PREDICTION_SESSION_TTL_MS } = __testing
  const now = Date.now()
  const turns = {}
  for (let index = 0; index < PREDICTION_MAX_SESSIONS; index += 1) {
    turns[recordKey(`recent-${index}`, 1)] = {
      sessionId: `recent-${index}`, turn: 1, status: 'ready', items: ['a'], updatedAt: now - index * 1000,
    }
  }
  turns[recordKey('stale-session', 2)] = {
    sessionId: 'stale-session', turn: 2, status: 'ready', items: ['old'], updatedAt: now - PREDICTION_SESSION_TTL_MS - 60_000,
  }
  turns[recordKey('stale-pending', 3)] = {
    sessionId: 'stale-pending', turn: 3, status: 'pending', items: [], updatedAt: now - PREDICTION_SESSION_TTL_MS - 50_000,
  }
  turns[recordKey('stale-pending', 2)] = {
    sessionId: 'stale-pending', turn: 2, status: 'ready', items: ['old'], updatedAt: now - PREDICTION_SESSION_TTL_MS - 60_000,
  }

  const unit = fakeUnit(turns)
  const store = createPredictionStore(unit, { turns })
  assert.equal(await store.begin('trigger-session', 1), true)
  await store.finish('trigger-session', 1, { status: 'ready', items: ['fresh'] })

  assert.equal(store.get('stale-session', 2), undefined)
  assert.ok(store.get('recent-0', 1))
  assert.equal(store.get(`recent-${PREDICTION_MAX_SESSIONS - 1}`, 1), undefined)
  assert.equal(store.get('stale-pending', 2), undefined)
  assert.ok(store.get('stale-pending', 3))
  assert.equal(store.get('stale-pending', 3).status, 'pending')
  assert.equal(store.get('trigger-session', 1).items[0], 'fresh')
})
