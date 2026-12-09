const TABLE = 'turns'
export const PREDICTION_STORE_UNIT = 'enhance_prompt_predictions'
export const PREDICTION_STORE_VERSION = 1

const STATUSES = new Set(['pending', 'ready', 'error', 'none'])

function recordKey(sessionId, turn) {
  return `${sessionId}_${turn}`
}

function normalizeRecord(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
  const sessionId = typeof value.sessionId === 'string' ? value.sessionId : ''
  const turn = Number.isInteger(value.turn) && value.turn >= 0 ? value.turn : -1
  if (sessionId === '' || turn < 0) return null
  const status = STATUSES.has(value.status) ? value.status : 'none'
  const items = Array.isArray(value.items)
    ? value.items.filter((item) => typeof item === 'string' && item !== '').slice(0, 20)
    : []
  return {
    sessionId,
    turn,
    status,
    items: status === 'ready' ? items : [],
    reason: typeof value.reason === 'string' && value.reason !== '' ? value.reason : undefined,
    updatedAt: Number.isFinite(value.updatedAt) ? value.updatedAt : 0,
  }
}

function normalizeRecords(tables) {
  const entries = new Map()
  const rows = tables?.[TABLE]
  if (rows === null || typeof rows !== 'object' || Array.isArray(rows)) return entries
  for (const [key, value] of Object.entries(rows)) {
    const record = normalizeRecord(value)
    if (record !== null) entries.set(key, record)
  }
  return entries
}

export function createMemoryPredictionStore(initial) {
  return createPredictionStore(undefined, initial)
}

export function createPredictionStore(unit, initial) {
  const entries = normalizeRecords(initial)
  let chain = Promise.resolve()
  let closed = false

  const enqueue = (task) => {
    const run = chain.then(task, task)
    chain = run.catch(() => {})
    return run
  }

  const store = {
    latest(sessionId) {
      let latest
      for (const record of entries.values()) {
        if (record.sessionId !== sessionId) continue
        if (latest === undefined || record.turn > latest.turn) latest = record
      }
      return latest
    },

    has(sessionId, turn) {
      return entries.has(recordKey(sessionId, turn))
    },

    async begin(sessionId, turn) {
      const key = recordKey(sessionId, turn)
      if (entries.has(key)) return false
      const record = {
        sessionId,
        turn,
        status: 'pending',
        items: [],
        reason: undefined,
        updatedAt: Date.now(),
      }
      entries.set(key, record)
      if (unit !== undefined) await enqueue(() => unit.putRecord(TABLE, key, record))
      return true
    },

    async finish(sessionId, turn, patch) {
      const key = recordKey(sessionId, turn)
      const previous = entries.get(key) ?? { sessionId, turn, status: 'pending', items: [], updatedAt: 0 }
      const record = {
        ...previous,
        ...patch,
        sessionId,
        turn,
        items: patch.status === 'ready' ? patch.items : [],
        updatedAt: Date.now(),
      }
      entries.set(key, record)
      if (unit !== undefined) await enqueue(() => unit.putRecord(TABLE, key, record))
      return record
    },

    async recoverPending() {
      for (const [key, record] of entries) {
        if (record.status !== 'pending') continue
        const next = { ...record, status: 'error', reason: 'interrupted', updatedAt: Date.now() }
        entries.set(key, next)
        if (unit !== undefined) await enqueue(() => unit.putRecord(TABLE, key, next))
      }
    },

    async close() {
      if (closed) return
      closed = true
      await chain.catch(() => {})
      if (unit !== undefined) await unit.close()
    },
  }
  return store
}

function selectBackend(storage) {
  if (storage === null || typeof storage !== 'object') return undefined
  const registry = storage.backend
  if (registry === null || typeof registry !== 'object' || typeof registry.names !== 'function') return undefined
  const names = registry.names()
  for (const name of Array.isArray(names) ? names : []) {
    const backend = registry.get(name)
    if (backend?.kv !== undefined) return backend
  }
  return undefined
}

export async function openPredictionStore(ctx) {
  const storage = typeof ctx.get === 'function' ? ctx.get('storage') : undefined
  const backend = selectBackend(storage)
  if (backend === undefined) return createMemoryPredictionStore()

  let unit
  try {
    unit = await backend.kv.open({
      name: PREDICTION_STORE_UNIT,
      version: PREDICTION_STORE_VERSION,
      tables: [TABLE],
      hasGlobal: false,
      layout: 'per-record',
    })
    const snapshot = await unit.loadAll()
    const store = createPredictionStore(unit, snapshot?.tables)
    await store.recoverPending().catch(() => {})
    return store
  } catch (error) {
    await unit?.close().catch(() => {})
    throw error
  }
}

export const __testing = {
  TABLE,
  PREDICTION_STORE_UNIT,
  PREDICTION_STORE_VERSION,
  createMemoryPredictionStore,
  createPredictionStore,
  normalizeRecord,
  recordKey,
  selectBackend,
}
