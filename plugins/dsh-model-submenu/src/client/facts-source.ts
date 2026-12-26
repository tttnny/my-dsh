import { MODEL_FACTS_PATH, type ModelFactsRow } from '../model-facts-protocol.ts'
import { factsFromRows, type ModelFacts } from './model-facts.ts'

export type ModelFactsLookup = (provider: string, model: string) => ModelFacts

export interface FactsSource {
  getSnapshot(): ModelFactsLookup
  subscribe(listener: () => void): () => void
  refresh(): void
}

const EMPTY: ModelFactsLookup = () => ({ contextWindow: undefined, images: 'unknown' })

export function createFactsSource(deps: {
  readonly loadFacts: (signal: AbortSignal) => Promise<readonly ModelFactsRow[]>
  readonly subscribeInvalidation?: (listener: () => void) => () => void
}): {
  readonly source: FactsSource
  readonly start: () => () => void
  readonly refresh: () => void
} {
  const listeners = new Set<() => void>()
  let lookup: ModelFactsLookup = EMPTY
  let stop: (() => void) | undefined
  let readOnDemand: (() => void) | undefined

  return {
    source: {
      getSnapshot: () => lookup,
      subscribe: (listener) => {
        listeners.add(listener)
        return () => { listeners.delete(listener) }
      },
      refresh: () => readOnDemand?.(),
    },
    refresh: () => readOnDemand?.(),
    start: () => {
      stop?.()
      const lifetime = new AbortController()
      let requested = false
      let reading = false
      let queued = false
      const publish = (rows: readonly ModelFactsRow[]) => {
        lookup = factsFromRows(rows)
        for (const listener of [...listeners]) listener()
      }
      const read = (invalidate: boolean) => {
        if (lifetime.signal.aborted) return
        if (reading) {
          queued ||= invalidate
          return
        }
        reading = true
        void (async () => {
          try {
            do {
              queued = false
              const rows = await deps.loadFacts(lifetime.signal).catch(() => undefined)
              if (!lifetime.signal.aborted && !queued && rows !== undefined) publish(rows)
            } while (!lifetime.signal.aborted && queued)
          } finally {
            reading = false
          }
        })()
      }
      const offInvalidation = deps.subscribeInvalidation?.(() => {
        if (requested) read(true)
      })
      readOnDemand = () => {
        requested = true
        read(false)
      }
      stop = () => {
        if (lifetime.signal.aborted) return
        lifetime.abort()
        offInvalidation?.()
        listeners.clear()
        readOnDemand = undefined
        stop = undefined
      }
      return stop
    },
  }
}

export async function readModelFacts(signal: AbortSignal): Promise<readonly ModelFactsRow[]> {
  const response = await fetch(MODEL_FACTS_PATH, { signal })
  if (!response.ok) throw new Error(`Model metadata unavailable (${response.status})`)
  const rows: unknown = await response.json()
  if (!Array.isArray(rows)) throw new Error('Invalid model metadata')
  return rows
}
