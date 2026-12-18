export const MODEL_FACTS_PATH = '/api/dsh-model-submenu/model-facts'

export interface ModelFactsRow {
  readonly provider: string
  readonly model: string
  readonly contextWindow?: number
  readonly inputModalities?: readonly string[]
}
