
import type { ModelReasoning } from '@deepseek-ai/dsh-api-settings-controller/types'
import type { ModelDirectoryState } from '@deepseek-ai/dsh-client-ui-model-selection/client'

export interface Selection {
  readonly provider: string
  readonly model: string
  readonly reasoningEffort?: string
}

export function planModelCommit(
  live: Selection | null,
  provider: string,
  model: string,
  reasoningOf: (provider: string, model: string) => ModelReasoning | undefined,
  remembered?: string | undefined,
): Selection | null {
  if (live !== null && sameModel(live, provider, model)) return null
  const offered = reasoningOf(provider, model)
  const carried = offered !== undefined
    && remembered !== undefined
    && offered.efforts.some((level) => level.id === remembered)
  return {
    provider,
    model,
    ...carried ? { reasoningEffort: remembered } : {},
  }
}

export function currentCatalogModel(state: ModelDirectoryState) {
  const current = state.current
  if (current === null) return undefined
  return state.groups
    .find((group) => group.id === current.provider)
    ?.models.find((model) => model.id === current.model)
}

export function selectionOf(state: ModelDirectoryState): Selection | null {
  if (state.current === null) return null
  return state.current.reasoningEffort === undefined
    ? { provider: state.current.provider, model: state.current.model }
    : {
      provider: state.current.provider,
      model: state.current.model,
      reasoningEffort: state.current.reasoningEffort,
    }
}

export function sameModel(live: Selection, provider: string, model: string): boolean {
  return live.provider === provider && live.model === model
}
