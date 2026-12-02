
import type { ModelReasoning } from '@deepseek-ai/dsh-api-session-controller/types'
import type { ModelDirectoryState } from '@deepseek-ai/dsh-client-ui-model-selection/client'

export interface Selection {
  readonly provider: string
  readonly model: string
  readonly reasoningEffort?: string
}

export interface EffortChoice {
  readonly key: string
  readonly effort: string | undefined
  readonly label: string
}

export function effortChoices(reasoning: ModelReasoning | undefined): readonly EffortChoice[] {
  if (reasoning === undefined) return []
  return reasoning.efforts.map((level) => ({
    key: level.id,
    effort: level.id as string | undefined,
    label: level.name,
  }))
}

export function planEffortCommit(live: Selection, effort: string | undefined): Selection | null {
  if (sameEffort(live.reasoningEffort, effort)) return null
  return {
    provider: live.provider,
    model: live.model,
    ...effort === undefined ? {} : { reasoningEffort: effort },
  }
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

export function liveReasoning(state: ModelDirectoryState): ModelReasoning | undefined {
  return currentCatalogModel(state)?.reasoning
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

export function sameEffort(liveEffort: string | undefined, effort: string | undefined): boolean {
  return liveEffort === effort
}
