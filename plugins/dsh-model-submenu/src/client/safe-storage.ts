export type SafeStorage = Pick<Storage, 'getItem' | 'setItem'>

export function storageOf(): SafeStorage | undefined {
  try {
    return globalThis.localStorage
  } catch {
    return undefined
  }
}

export function readRows<T>(
  storage: SafeStorage | undefined,
  key: string,
  accept: (value: unknown) => value is T,
): T[] {
  let raw: string | null
  try {
    raw = storage?.getItem(key) ?? null
  } catch {
    return []
  }
  if (raw === null) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return []
  }
  if (!Array.isArray(parsed)) return []
  return parsed.filter(accept)
}

export function writeRows<T>(storage: SafeStorage | undefined, key: string, rows: readonly T[]): void {
  try {
    storage?.setItem(key, JSON.stringify(rows))
  } catch {
  }
}
