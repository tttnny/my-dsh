
import type { ModelRef } from './rows.ts'
import { readRows, writeRows, type SafeStorage } from './safe-storage.ts'

export type FavoriteModel = ModelRef

export const FAVORITES_KEY = 'dsh-model-submenu.favorites'

export type FavoritesStorage = SafeStorage

export function readFavorites(storage: FavoritesStorage | undefined): FavoriteModel[] {
  return readRows(storage, FAVORITES_KEY, isFavoriteModel)
}

function isFavoriteModel(value: unknown): value is FavoriteModel {
  return typeof value === 'object' && value !== null
    && typeof (value as FavoriteModel).provider === 'string'
    && typeof (value as FavoriteModel).model === 'string'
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
  writeRows(storage, FAVORITES_KEY, favorites)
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
