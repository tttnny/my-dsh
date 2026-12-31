
import type { ModelDirectoryState } from '@deepseek-ai/dsh-client-ui-model-selection/client'
import { TextSearchIndex } from '@deepseek-ai/dsh-util-text-search'

export type ProviderGroup = ModelDirectoryState['groups'][number]

export type CatalogModel = ProviderGroup['models'][number]

export interface ModelRow extends ModelRef {
  readonly providerName: string
  readonly model: string
  readonly entry: CatalogModel
}

export interface ModelRef {
  readonly provider: string
  readonly model: string
}

export interface PickerTab {
  readonly id: string
  readonly label: string
}

export const ALL_TAB = '*'
export const MODEL_LIST_PAGE_SIZE = 80

export function modelKey(provider: string, model: string): string {
  return `${provider}\u0000${model}`
}

export function flattenGroups(groups: readonly ProviderGroup[]): readonly ModelRow[] {
  return groups.flatMap((group) => group.models.map((model) => ({
    provider: group.id,
    providerName: group.name,
    model: model.id,
    entry: model,
  })))
}

export function pickerTabs(groups: readonly ProviderGroup[], allLabel = 'All'): readonly PickerTab[] {
  return [
    { id: ALL_TAB, label: allLabel },
    ...groups.filter((group) => group.models.length > 0).map((group) => ({ id: group.id, label: group.name })),
  ]
}

export function rowsForTab(rows: readonly ModelRow[], tab: string): readonly ModelRow[] {
  return tab === ALL_TAB ? rows : rows.filter((row) => row.provider === tab)
}

export function createModelSearch(rows: readonly ModelRow[]): TextSearchIndex<ModelRow> {
  return new TextSearchIndex(rows, (row) => ({
    fuzzy: [row.entry.name, row.model, row.providerName, row.provider],
  }))
}

export function reasoningOf(
  groups: readonly ProviderGroup[],
): (provider: string, model: string) => CatalogModel['reasoning'] {
  return (provider, model) => groups
    .find((group) => group.id === provider)
    ?.models.find((candidate) => candidate.id === model)
    ?.reasoning
}
