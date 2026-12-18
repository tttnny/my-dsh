
import { readRows, writeRows, type SafeStorage } from './safe-storage.ts'

export interface RememberedEffort {
  readonly provider: string
  readonly model: string
  readonly effort: string
}

export const EFFORTS_KEY = 'dsh-model-submenu.efforts'

export type EffortStorage = SafeStorage

function isRememberedEffort(value: unknown): value is RememberedEffort {
  return typeof value === 'object' && value !== null
    && typeof (value as RememberedEffort).provider === 'string'
    && typeof (value as RememberedEffort).model === 'string'
    && typeof (value as RememberedEffort).effort === 'string'
    && (value as RememberedEffort).effort !== ''
}

export function readEfforts(storage: EffortStorage | undefined): RememberedEffort[] {
  return readRows(storage, EFFORTS_KEY, isRememberedEffort)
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
  writeEfforts(storage, next)
  return next
}

export function writeEfforts(
  storage: EffortStorage | undefined,
  memory: readonly RememberedEffort[],
): void {
  writeRows(storage, EFFORTS_KEY, memory)
}

export function keepKnownEfforts(
  memory: readonly RememberedEffort[],
  isKnown: (provider: string, model: string) => boolean,
): RememberedEffort[] {
  return memory.filter((row) => isKnown(row.provider, row.model))
}
