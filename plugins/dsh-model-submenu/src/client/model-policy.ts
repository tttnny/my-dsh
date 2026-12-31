import type { ModelReasoning } from '@deepseek-ai/dsh-api-settings-controller/types'

const OFF_HIDDEN_PROVIDERS: ReadonlySet<string> = new Set(['deepseek-account', 'deepseek-official'])

export function modelSelectable(address: { readonly mode?: string } | undefined): boolean {
  return address === undefined || address.mode === 'continuable'
}

export function isEffortOffered(provider: string, reasoning: ModelReasoning | undefined, effort: string): boolean {
  if (reasoning === undefined) return false
  if (!reasoning.efforts.some((level) => level.id === effort)) return false
  return !OFF_HIDDEN_PROVIDERS.has(provider) || effort !== 'off' || reasoning.defaultEffort === effort
}

export function resolveEffortRestore(
  provider: string,
  reasoning: ModelReasoning | undefined,
  remembered: string | undefined,
): string | undefined {
  if (reasoning === undefined || remembered === undefined) return undefined
  if (isEffortOffered(provider, reasoning, remembered)) return remembered
  const fallback = reasoning.defaultEffort
  return fallback !== undefined && isEffortOffered(provider, reasoning, fallback) ? fallback : undefined
}

export function rememberedEffortLabel(
  provider: string,
  reasoning: ModelReasoning | undefined,
  remembered: string | undefined,
): string | undefined {
  if (reasoning === undefined || remembered === undefined || reasoning.defaultEffort === remembered) return undefined
  if (resolveEffortRestore(provider, reasoning, remembered) !== remembered) return undefined
  return reasoning.efforts.find((level) => level.id === remembered)?.name
}
