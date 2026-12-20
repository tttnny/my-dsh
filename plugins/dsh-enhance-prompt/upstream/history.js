import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

// Use the running store's own data implementation, also for link: bundles.
async function loadArrayData(ctx) {
  const store = ctx.get('pluginPackages')?.resolution?.entries.find(entry =>
    entry.scope === 'installation' && entry.name === '@deepseek-ai/dsh-session-store')
  if (!store) throw new Error('session-store-unavailable')
  const resolve = createRequire(join(store.packageDir, 'package.json')).resolve
  const module = await import(pathToFileURL(resolve('@deepseek-ai/dsh-session-data')).href)
  return module.ArraySessionData
}

export async function restoreHistory(ctx, id, signal, load = loadArrayData) {
  const service = ctx.get('sessionData')
  if (!service) throw new Error('session-data-unavailable')
  const data = await service.open(id, { mode: 'read', signal })
  const live = ctx.sessions.get(id)
  if (live || data.isEmpty) return live
  const events = await data.readEvents()
  const ArraySessionData = await load(ctx)
  signal.throwIfAborted()
  // prepare(restore) may append an end-seed marker. Only the local array
  // can grow. Never enter the store or acquire a persistent write handle.
  return ctx.sessions.get(id) ?? ctx.sessions.prepare(new ArraySessionData({
    header: data.header, inheritedEventCount: data.inheritedEventCount, events: [...events],
  }, service), { mode: 'restore' })
}
