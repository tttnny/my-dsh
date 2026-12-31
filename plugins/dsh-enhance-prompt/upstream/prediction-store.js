const TABLE = 'turns'
export const PREDICTION_STORE_UNIT = 'enhance_prompt_predictions'
export const PREDICTION_STORE_VERSION = 1
export const PREDICTION_RETENTION_TURNS = 20
export const PREDICTION_MAX_SESSIONS = 100
export const PREDICTION_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000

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

function indexRemember(bySession, key, record) {
  const info = bySession.get(record.sessionId)
  if (info === undefined) {
    bySession.set(record.sessionId, { count: 1, lastUpdatedAt: record.updatedAt, keys: new Set([key]) })
    return
  }
  info.keys.add(key)
  info.count = info.keys.size
  info.lastUpdatedAt = Math.max(info.lastUpdatedAt, record.updatedAt)
}

function normalizeRecords(tables) {
  const entries = new Map()
  const byTurn = new Map()
  const latest = new Map()
  const bySession = new Map()
  const rows = tables?.[TABLE]
  if (rows === null || typeof rows !== 'object' || Array.isArray(rows)) return { entries, byTurn, latest, bySession }
  for (const [key, value] of Object.entries(rows)) {
    const record = normalizeRecord(value)
    if (record === null) continue
    entries.set(key, record)
    byTurn.set(turnKey(record.sessionId, record.turn), key)
    const current = latest.get(record.sessionId)
    if (current === undefined || record.turn >= current.turn) latest.set(record.sessionId, record)
    indexRemember(bySession, key, record)
  }
  return { entries, byTurn, latest, bySession }
}

export function createMemoryPredictionStore(initial) {
  return createPredictionStore(undefined, initial)
}

export function createPredictionStore(unit, initial) {
  const { entries, byTurn, latest: latestBySession, bySession } = normalizeRecords(initial)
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
    indexRemember(bySession, key, record)
  }

  const deleteRecords = (keys) => {
    const unique = [...new Set(keys)].filter((key) => entries.has(key))
    if (unique.length === 0) return Promise.resolve()
    const touched = new Set()
    for (const key of unique) {
      const record = entries.get(key)
      entries.delete(key)
      const slot = turnKey(record.sessionId, record.turn)
      if (byTurn.get(slot) === key) byTurn.delete(slot)
      bySession.get(record.sessionId)?.keys.delete(key)
      touched.add(record.sessionId)
    }
    for (const sessionId of touched) {
      const info = bySession.get(sessionId)
      if (info === undefined) continue
      info.count = info.keys.size
      info.lastUpdatedAt = 0
      let next
      for (const entryKey of info.keys) {
        const candidate = entries.get(entryKey)
        if (candidate === undefined) continue
        info.lastUpdatedAt = Math.max(info.lastUpdatedAt, candidate.updatedAt)
        if (next === undefined || candidate.turn >= next.turn) next = candidate
      }
      if (next === undefined) {
        bySession.delete(sessionId)
        latestBySession.delete(sessionId)
      } else {
        latestBySession.set(sessionId, next)
      }
    }
    if (unit === undefined) return Promise.resolve()
    if (typeof unit.deleteRecords === 'function') return enqueue(() => unit.deleteRecords(TABLE, unique))
    if (typeof unit.deleteRecord === 'function') {
      return enqueue(() => Promise.all(unique.map((key) => unit.deleteRecord(TABLE, key))))
    }
    return Promise.resolve()
  }

  const pruneSession = (sessionId) => {
    const candidates = []
    for (const key of bySession.get(sessionId)?.keys ?? []) {
      const record = entries.get(key)
      if (record !== undefined) candidates.push({ key, record })
    }
    if (candidates.length <= PREDICTION_RETENTION_TURNS) return Promise.resolve()
    candidates.sort((left, right) => right.record.turn - left.record.turn)
    const removals = []
    for (const candidate of candidates.slice(PREDICTION_RETENTION_TURNS)) {
      // A pending record is the idempotency guard for an in-flight turn; never drop it.
      if (candidate.record.status === 'pending') continue
      removals.push(candidate.key)
    }
    return deleteRecords(removals)
  }

  const pruneGlobal = (now = Date.now()) => {
    const cutoff = now - PREDICTION_SESSION_TTL_MS
    const ranked = [...bySession.entries()]
      .sort((left, right) => right[1].lastUpdatedAt - left[1].lastUpdatedAt || left[0].localeCompare(right[0]))
    const removals = []
    for (const [index, [, meta]] of ranked.entries()) {
      if (meta.lastUpdatedAt >= cutoff && index < PREDICTION_MAX_SESSIONS) continue
      for (const key of meta.keys) {
        if (entries.get(key)?.status === 'pending') continue
        removals.push(key)
      }
    }
    return deleteRecords(removals)
  }

  const pruneAll = async () => {
    for (const sessionId of [...bySession.keys()]) await pruneSession(sessionId)
    await pruneGlobal()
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

    async retry(sessionId, turn) {
      const slot = turnKey(sessionId, turn)
      const currentKey = byTurn.get(slot)
      if (currentKey !== undefined && entries.get(currentKey)?.status === 'pending') return false
      const key = currentKey ?? (entries.has(recordKey(sessionId, turn)) ? `${recordKey(sessionId, turn)}_${Date.now()}` : recordKey(sessionId, turn))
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
      await pruneGlobal()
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
  PREDICTION_MAX_SESSIONS,
  PREDICTION_SESSION_TTL_MS,
  createMemoryPredictionStore,
  createPredictionStore,
  normalizeRecord,
  recordKey,
  selectBackend,
}
