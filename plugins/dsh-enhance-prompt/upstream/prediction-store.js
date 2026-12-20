const TABLE = 'turns'
export const PREDICTION_STORE_UNIT = 'enhance_prompt_predictions'
export const PREDICTION_STORE_VERSION = 1
export const PREDICTION_RETENTION_TURNS = 20

const STATUSES = new Set(['pending', 'ready', 'error', 'none'])

function recordKey(sessionId, turn) {
  return `${sessionId}_${turn}`
}

function turnKey(sessionId, turn) {
  return `${sessionId}\u0000${turn}`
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
    status: status === 'error' && value.reason === 'interrupted' ? 'none' : status,
    items: status === 'ready' ? items : [],
    reason: typeof value.reason === 'string' && value.reason !== '' ? value.reason : undefined,
    updatedAt: Number.isFinite(value.updatedAt) ? value.updatedAt : 0,
  }
}

function normalizeRecords(tables) {
  const entries = new Map()
  const byTurn = new Map()
  const latest = new Map()
  const rows = tables?.[TABLE]
  if (rows === null || typeof rows !== 'object' || Array.isArray(rows)) return { entries, byTurn, latest }
  for (const [key, value] of Object.entries(rows)) {
    const record = normalizeRecord(value)
    if (record === null) continue
    entries.set(key, record)
    byTurn.set(turnKey(record.sessionId, record.turn), key)
    const current = latest.get(record.sessionId)
    if (current === undefined || record.turn >= current.turn) latest.set(record.sessionId, record)
  }
  return { entries, byTurn, latest }
}

export function createMemoryPredictionStore(initial) {
  return createPredictionStore(undefined, initial)
}

export function createPredictionStore(unit, initial) {
  const { entries, byTurn, latest: latestBySession } = normalizeRecords(initial)
  let chain = Promise.resolve()
  let closed = false

  const enqueue = (task) => {
    const run = chain.then(task, task)
    chain = run.catch(() => {})
    return run
  }

  const remember = (key, record) => {
    entries.set(key, record)
    byTurn.set(turnKey(record.sessionId, record.turn), key)
    const current = latestBySession.get(record.sessionId)
    if (current === undefined || record.turn >= current.turn) latestBySession.set(record.sessionId, record)
  }

  const deleteEntry = (key) => {
    const record = entries.get(key)
    if (record === undefined) return Promise.resolve()
    entries.delete(key)
    if (byTurn.get(turnKey(record.sessionId, record.turn)) === key) {
      byTurn.delete(turnKey(record.sessionId, record.turn))
    }
    if (latestBySession.get(record.sessionId) === record) {
      let next
      for (const candidate of entries.values()) {
        if (candidate.sessionId !== record.sessionId) continue
        if (next === undefined || candidate.turn >= next.turn) next = candidate
      }
      if (next === undefined) latestBySession.delete(record.sessionId)
      else latestBySession.set(record.sessionId, next)
    }
    if (unit === undefined) return Promise.resolve()
    if (typeof unit.deleteRecords === 'function') return enqueue(() => unit.deleteRecords(TABLE, [key]))
    if (typeof unit.deleteRecord === 'function') return enqueue(() => unit.deleteRecord(TABLE, key))
    return Promise.resolve()
  }

  const pruneSession = (sessionId) => {
    const candidates = []
    for (const [key, record] of entries) {
      if (record.sessionId === sessionId) candidates.push({ key, record })
    }
    if (candidates.length <= PREDICTION_RETENTION_TURNS) return Promise.resolve()
    candidates.sort((left, right) => right.record.turn - left.record.turn)
    const removals = []
    for (const candidate of candidates.slice(PREDICTION_RETENTION_TURNS)) {
      // A pending record is the idempotency guard for an in-flight turn; never drop it.
      if (candidate.record.status === 'pending') continue
      removals.push(deleteEntry(candidate.key).catch(() => {}))
    }
    return Promise.all(removals)
  }

  const pruneAll = async () => {
    const sessions = new Set()
    for (const record of entries.values()) sessions.add(record.sessionId)
    for (const sessionId of sessions) await pruneSession(sessionId)
  }

  const store = {
    latest(sessionId) {
      return latestBySession.get(sessionId)
    },

    get(sessionId, turn) {
      const key = byTurn.get(turnKey(sessionId, turn)) ?? recordKey(sessionId, turn)
      return entries.get(key)
    },

    async begin(sessionId, turn) {
      if (byTurn.has(turnKey(sessionId, turn))) return false
      const key = entries.has(recordKey(sessionId, turn)) ? `${recordKey(sessionId, turn)}_${Date.now()}` : recordKey(sessionId, turn)
      const record = {
        sessionId,
        turn,
        status: 'pending',
        items: [],
        reason: undefined,
        updatedAt: Date.now(),
      }
      remember(key, record)
      if (unit !== undefined) await enqueue(() => unit.putRecord(TABLE, key, record))
      return true
    },

    async finish(sessionId, turn, patch) {
      const key = byTurn.get(turnKey(sessionId, turn)) ?? recordKey(sessionId, turn)
      const previous = entries.get(key) ?? { sessionId, turn, status: 'pending', items: [], updatedAt: 0 }
      const record = {
        ...previous,
        ...patch,
        sessionId,
        turn,
        items: patch.status === 'ready' ? patch.items : [],
        updatedAt: Date.now(),
      }
      remember(key, record)
      if (unit !== undefined) await enqueue(() => unit.putRecord(TABLE, key, record))
      await pruneSession(sessionId)
      return record
    },

    async recoverPending() {
      for (const [key, record] of entries) {
        if (record.status !== 'pending') continue
        const next = { ...record, status: 'none', reason: 'interrupted', updatedAt: Date.now() }
        remember(key, next)
        if (unit !== undefined) await enqueue(() => unit.putRecord(TABLE, key, next))
      }
      await pruneAll()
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
  PREDICTION_RETENTION_TURNS,
  createMemoryPredictionStore,
  createPredictionStore,
  normalizeRecord,
  recordKey,
  selectBackend,
}
