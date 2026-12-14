import type { ModelRef } from './rows.ts'

export const RECENT_KEY = 'dsh-model-submenu.recent'

export const RECENT_LIMIT = 5

export type RecentModel = ModelRef

export type RecentStorage = Pick<Storage, 'getItem' | 'setItem'>

export function readRecent(storage: RecentStorage | undefined): RecentModel[] {
  const raw = getItem(storage)
  if (raw === null) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return []
  }
  if (!Array.isArray(parsed)) return []
  const result: RecentModel[] = []
  for (const row of parsed) {
    if (typeof row !== 'object' || row === null) continue
    const { provider, model } = row as Partial<RecentModel>
    if (typeof provider !== 'string' || typeof model !== 'string') continue
    if (result.some((existing) => existing.provider === provider && existing.model === model)) continue
    result.push({ provider, model })
    if (result.length === RECENT_LIMIT) break
  }
  return result
}

export function rememberRecent(
  storage: RecentStorage | undefined,
  provider: string,
  model: string,
): RecentModel[] {
  const next = [
    { provider, model },
    ...readRecent(storage).filter((row) => row.provider !== provider || row.model !== model),
  ].slice(0, RECENT_LIMIT)
  try {
    storage?.setItem(RECENT_KEY, JSON.stringify(next))
  } catch {
  }
  return next
}

function getItem(storage: RecentStorage | undefined): string | null {
  try {
    return storage?.getItem(RECENT_KEY) ?? null
  } catch {
    return null
  }
}
