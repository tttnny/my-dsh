export const ACCOUNT_PROVIDER = 'deepseek-account'
export const ACCOUNT_FACTS_PATH = '/api/dsh-model-submenu/account-model-facts'

export interface AccountModelFacts {
  readonly id: string
  readonly contextWindow?: number
  readonly inputModalities?: readonly string[]
}
