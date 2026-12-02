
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
}): { readonly source: FactsSource; readonly start: () => () => void } {
  const listeners = new Set<() => void>()
  let providers: readonly ConfigurableProviderRow[] = []
  let lookup: ModelFactsLookup = EMPTY

  const rebuild = () => {
    const namespaces = deps.describe.getSnapshot().view?.namespaces ?? []
    lookup = providers.length === 0 || namespaces.length === 0
      ? EMPTY
      : buildModelFacts(providers, namespaces)
    for (const listener of [...listeners]) listener()
  }

  return {
    source: {
      getSnapshot: () => lookup,
      subscribe: (listener) => {
        listeners.add(listener)
        return () => { listeners.delete(listener) }
      },
    },
    start: () => {
      const off = deps.describe.subscribe(rebuild)
      void deps.describe.ensure().catch(() => {  })
      void deps.listProviders().then(
        (answer) => {
          providers = answer.ok && answer.value !== undefined ? answer.value : []
          rebuild()
        },
        () => {  },
      )
      rebuild()
      return () => {
        off()
        listeners.clear()
      }
    },
  }
}
