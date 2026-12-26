import { ArraySessionData } from '@deepseek-ai/dsh-session-data'

export const HISTORY_CACHE_LIMIT = 3
const replayCache = new Map()

async function loadArrayData() {
  return ArraySessionData
}

function touch(key, entry) {
  replayCache.delete(key)
  replayCache.set(key, entry)
  while (replayCache.size > HISTORY_CACHE_LIMIT) {
    replayCache.delete(replayCache.keys().next().value)
  }
}

export function clearHistoryCache() {
  replayCache.clear()
}

export async function restoreHistory(ctx, id, signal, load = loadArrayData) {
  const service = ctx.get('sessionData')
  if (!service) throw new Error('session-data-unavailable')
  const data = await service.open(id, { mode: 'read', signal })
  const live = ctx.sessions.get(id)
  if (live || data.isEmpty) return live

  const dataSeq = typeof data.seq === 'number' ? data.seq : undefined
  const prefixSignature = `${data.inheritedEventCount}`
  const cached = replayCache.get(id)
  if (cached !== undefined && cached.service === service && cached.inheritedEventCount === data.inheritedEventCount
    && dataSeq !== undefined && cached.dataSeq === dataSeq) {
    touch(id, cached)
    return ctx.sessions.get(id) ?? cached.session
  }

  const events = await data.readEvents()
  const tailSeq = events.length > 0 ? events.at(-1)?.seq : 0
  const signature = `${prefixSignature}:${dataSeq ?? tailSeq ?? ''}`
  if (cached !== undefined && cached.service === service && cached.signature === signature) {
    touch(id, cached)
    return ctx.sessions.get(id) ?? cached.session
  }

  const ArraySessionDataClass = await load(ctx)
  signal.throwIfAborted()
  const currentLive = ctx.sessions.get(id)
  if (currentLive) return currentLive
  // prepare(restore) may append an end-seed marker. Only the local array
  // can grow. Never enter the store or acquire a persistent write handle.
  const session = ctx.sessions.prepare(new ArraySessionDataClass({
    header: data.header, inheritedEventCount: data.inheritedEventCount, events: [...events],
  }, service), { mode: 'restore' })
  touch(id, { service, session, inheritedEventCount: data.inheritedEventCount, dataSeq, signature })
  return session
}
