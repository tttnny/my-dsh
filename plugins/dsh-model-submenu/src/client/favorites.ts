
import type { ModelRef } from './rows.ts'

export type FavoriteModel = ModelRef

export const FAVORITES_KEY = 'dsh-model-submenu.favorites'

export type FavoritesStorage = Pick<Storage, 'getItem' | 'setItem'>

export function storageOf(): FavoritesStorage | undefined {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}

export function readFavorites(storage: FavoritesStorage | undefined): FavoriteModel[] {
  const raw = getItem(storage)
  if (raw === null) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return []
  }
  if (!Array.isArray(parsed)) return []
  return parsed.filter((row): row is FavoriteModel => typeof row === 'object' && row !== null
    && typeof (row as FavoriteModel).provider === 'string'
    && typeof (row as FavoriteModel).model === 'string')
}

export function toggleFavorite(
  storage: FavoritesStorage | undefined,
  provider: string,
  model: string,
): FavoriteModel[] {
  const current = readFavorites(storage)
  const next = isFavorite(current, provider, model)
    ? current.filter((row) => row.provider !== provider || row.model !== model)
    : [...current, { provider, model }]
  writeFavorites(storage, next)
  return next
}

export function writeFavorites(
  storage: FavoritesStorage | undefined,
  favorites: readonly FavoriteModel[],
): void {
  try {
    storage?.setItem(FAVORITES_KEY, JSON.stringify(favorites))
  } catch {
  }
}

export function keepKnownFavorites(
  favorites: readonly FavoriteModel[],
  isKnown: (provider: string, model: string) => boolean,
): FavoriteModel[] {
  return favorites.filter((row) => isKnown(row.provider, row.model))
}

export function isFavorite(
  favorites: readonly FavoriteModel[],
  provider: string,
  model: string,
): boolean {
  return favorites.some((row) => row.provider === provider && row.model === model)
}

export function orderWithFavorites<T>(
  rows: readonly T[],
  favorited: (row: T) => boolean,
): readonly T[] {
  const starred = rows.filter(favorited)
  if (starred.length === 0) return rows
  return [...starred, ...rows.filter((row) => !favorited(row))]
}

function getItem(storage: FavoritesStorage | undefined): string | null {
  try {
    return storage?.getItem(FAVORITES_KEY) ?? null
  } catch {
    return null
  }
}
