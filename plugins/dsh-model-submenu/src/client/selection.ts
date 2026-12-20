
import type { ModelReasoning } from '@deepseek-ai/dsh-api-settings-controller/types'
import type { ModelDirectoryState } from '@deepseek-ai/dsh-client-ui-model-selection/client'
import { effortFor, readEfforts, rememberEffort } from './effort-memory.ts'
import { storageOf } from './safe-storage.ts'
import { rememberRecent } from './recent.ts'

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

export type SelectionTranslate = (
  key: 'error.sessionInUse' | 'error.action',
  values?: { readonly message: string },
) => string

export interface CommitSelectionOptions {
  readonly live: Selection | null
  readonly provider: string
  readonly model: string
  readonly reasoningOf: (provider: string, model: string) => ModelReasoning | undefined
  readonly locked?: boolean
  readonly isPending: () => boolean
  readonly active: () => boolean
  readonly select: (selection: Selection) => Promise<CommitResult | undefined>
  readonly close: () => void
  readonly reportFailure: (message: string) => void
  readonly t: SelectionTranslate
  readonly storage?: Pick<Storage, 'getItem' | 'setItem'> | undefined
}

export type CommitResult = { readonly ok: true }
  | { readonly ok: false; readonly error: { readonly code: string; readonly message: string } }

export type CommitOutcome = 'skipped' | 'closed' | 'switched' | 'failed' | 'unavailable'


export async function commitSelection(options: CommitSelectionOptions): Promise<CommitOutcome> {
  if (options.locked === true || options.isPending()) return 'skipped'
  const storage = options.storage === undefined ? storageOf() : options.storage
  const remembered = effortFor(readEfforts(storage), options.provider, options.model)
  const selection = planModelCommit(
    options.live, options.provider, options.model, options.reasoningOf, remembered,
  )
  if (selection === null) {
    if (options.active()) options.close()
    return 'closed'
  }
  const result = await options.select(selection)
  if (result === undefined) return 'unavailable'
  if (!result.ok) {
    if (options.active()) {
      options.reportFailure(result.error.code === 'session/writer-held'
        ? options.t('error.sessionInUse')
        : options.t('error.action', { message: `${result.error.code}: ${result.error.message}` }))
    }
    return 'failed'
  }
  rememberEffort(storage, selection.provider, selection.model, selection.reasoningEffort)
  rememberRecent(storage, selection.provider, selection.model)
  if (options.active()) options.close()
  return 'switched'
}
