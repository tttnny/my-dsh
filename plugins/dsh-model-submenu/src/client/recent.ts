import type { ModelRef } from './rows.ts'
import { readRows, writeRows, type SafeStorage } from './safe-storage.ts'

export const RECENT_KEY = 'dsh-model-submenu.recent'

export const RECENT_LIMIT = 5

export type RecentModel = ModelRef

export type RecentStorage = SafeStorage

function isRecentModel(value: unknown): value is RecentModel {
  return typeof value === 'object' && value !== null
    && typeof (value as RecentModel).provider === 'string'
    && typeof (value as RecentModel).model === 'string'
}

export function readRecent(storage: RecentStorage | undefined): RecentModel[] {
  const result: RecentModel[] = []
  for (const row of readRows(storage, RECENT_KEY, isRecentModel)) {
    if (result.some((existing) => existing.provider === row.provider && existing.model === row.model)) continue
    result.push({ provider: row.provider, model: row.model })
    if (result.length === RECENT_LIMIT) break
  }
  return result
}

export function writeRecent(storage: RecentStorage | undefined, recent: readonly RecentModel[]): void {
  writeRows(storage, RECENT_KEY, recent)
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
  writeRecent(storage, next)
  return next
}

export function keepKnownRecent(
  recent: readonly RecentModel[],
  isKnown: (provider: string, model: string) => boolean,
): RecentModel[] {
  return recent.filter((row) => isKnown(row.provider, row.model))
}
