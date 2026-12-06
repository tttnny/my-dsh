import { ACCOUNT_FACTS_PATH, type AccountModelFacts } from '../account-model-facts.ts'
import type { ModelFacts } from './model-facts.ts'
import {
  buildModelFacts,
  type ConfigurableProviderRow,
  type NamespaceRow,
} from './model-facts.ts'

export type ModelFactsLookup = (provider: string, model: string) => ModelFacts

export interface DescribeFace {
  getSnapshot(): { readonly view: { readonly namespaces: readonly NamespaceRow[] } | undefined }
  subscribe(listener: () => void): () => void
  ensure(): Promise<void>
}

export interface DirectoryAnswer {
  readonly ok: boolean
  readonly value?: readonly ConfigurableProviderRow[]
}

export interface FactsSource {
  getSnapshot(): ModelFactsLookup
  subscribe(listener: () => void): () => void
}

const EMPTY: ModelFactsLookup = () => ({ contextWindow: undefined, images: 'unknown' })

export function createFactsSource(deps: {
  readonly describe: DescribeFace
  readonly listProviders: () => Promise<DirectoryAnswer>
  readonly loadAccountModels?: (signal: AbortSignal) => Promise<readonly AccountModelFacts[]>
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
    },
    refresh: () => readOnDemand?.(),
    start: () => {
      stop?.()
      const lifetime = new AbortController()
      let providers: readonly ConfigurableProviderRow[] = []
      let accountModels: readonly AccountModelFacts[] = []
      let view = deps.describe.getSnapshot().view
      let accountRequested = false
      const rebuild = () => {
        lookup = buildModelFacts(providers, view?.namespaces ?? [], accountModels)
        for (const listener of [...listeners]) listener()
      }
      const readDirectory = refreshReader(lifetime.signal, async () => {
        const answer = await deps.listProviders()
        return answer.ok ? answer.value : undefined
      }, (rows) => {
        providers = rows
        rebuild()
      })
      const readAccount = refreshReader(lifetime.signal, async () => deps.loadAccountModels?.(lifetime.signal), (rows) => {
        accountModels = rows
        rebuild()
      })
      const refresh = (invalidate: boolean) => {
        readDirectory(invalidate)
        if (accountRequested) readAccount(invalidate)
      }
      const offDescribe = deps.describe.subscribe(() => {
        const next = deps.describe.getSnapshot().view
        if (next === view) return
        view = next
        rebuild()
        refresh(true)
      })
      const offInvalidation = deps.subscribeInvalidation?.(() => refresh(true))
      readOnDemand = () => {
        accountRequested = true
        refresh(false)
      }
      stop = () => {
        if (lifetime.signal.aborted) return
        lifetime.abort()
        offDescribe()
        offInvalidation?.()
        listeners.clear()
        readOnDemand = undefined
        stop = undefined
      }
      rebuild()
      refresh(false)
      void deps.describe.ensure().catch(() => {})
      return stop
    },
  }
}

function refreshReader<T>(signal: AbortSignal, read: () => Promise<T | undefined>, publish: (value: T) => void): (invalidate: boolean) => void {
  let reading = false
  let queued = false
  return (invalidate) => {
    if (signal.aborted) return
    if (reading) {
      queued ||= invalidate
      return
    }
    reading = true
    void (async () => {
      try {
        do {
          queued = false
          const value = await read().catch(() => undefined)
          if (!signal.aborted && !queued && value !== undefined) publish(value)
        } while (!signal.aborted && queued)
      } finally {
        reading = false
      }
    })()
  }
}

export async function readAccountModels(signal: AbortSignal): Promise<readonly AccountModelFacts[]> {
  const response = await fetch(ACCOUNT_FACTS_PATH, { signal })
  if (!response.ok) throw new Error(`Account model metadata unavailable (${response.status})`)
  const rows: unknown = await response.json()
  if (!Array.isArray(rows)) throw new Error('Invalid account model metadata')
  return rows
}
