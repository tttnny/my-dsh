
export interface RememberedEffort {
  readonly provider: string
  readonly model: string
  readonly effort: string
}

export const EFFORTS_KEY = 'dsh-model-submenu.efforts'

export type EffortStorage = Pick<Storage, 'getItem' | 'setItem'>

export function readEfforts(storage: EffortStorage | undefined): RememberedEffort[] {
  const raw = getItem(storage)
  if (raw === null) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return []
  }
  if (!Array.isArray(parsed)) return []
  return parsed.filter((row): row is RememberedEffort => typeof row === 'object' && row !== null
    && typeof (row as RememberedEffort).provider === 'string'
    && typeof (row as RememberedEffort).model === 'string'
    && typeof (row as RememberedEffort).effort === 'string'
    && (row as RememberedEffort).effort !== '')
}

export function effortFor(
  memory: readonly RememberedEffort[],
  provider: string,
  model: string,
): string | undefined {
  return memory.find((row) => row.provider === provider && row.model === model)?.effort
}

export function rememberEffort(
  storage: EffortStorage | undefined,
  provider: string,
  model: string,
  effort: string | undefined,
): RememberedEffort[] {
  const rest = readEfforts(storage).filter((row) => row.provider !== provider || row.model !== model)
  const next = effort === undefined ? rest : [...rest, { provider, model, effort }]
  try {
    storage?.setItem(EFFORTS_KEY, JSON.stringify(next))
  } catch {
  }
  return next
}

function getItem(storage: EffortStorage | undefined): string | null {
  try {
    return storage?.getItem(EFFORTS_KEY) ?? null
  } catch {
    return null
  }
}
