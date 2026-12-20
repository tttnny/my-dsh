import type { ModelFactsRow } from '../model-facts-protocol.ts'

export type ImageAnswer = 'yes' | 'no' | 'unknown'

export interface ModelFacts {
  readonly contextWindow: number | undefined
  readonly images: ImageAnswer
}

export function factsFromRows(rows: readonly ModelFactsRow[]): (provider: string, model: string) => ModelFacts {
  const byKey = new Map<string, ModelFactsRow>()
  for (const row of rows) byKey.set(`${row.provider}\u0000${row.model}`, row)
  return (provider, model) => {
    const row = byKey.get(`${provider}\u0000${model}`)
    if (row === undefined) return { contextWindow: undefined, images: 'unknown' }
    return {
      contextWindow: contextWindow(row.contextWindow),
      images: Array.isArray(row.inputModalities) ? containsImage(row.inputModalities) : 'unknown',
    }
  }
}

function contextWindow(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined
}

function containsImage(modalities: readonly unknown[]): ImageAnswer {
  return modalities.includes('image') ? 'yes' : 'no'
}

export function formatContextWindow(tokens: number): string {
  if (tokens >= 1_000_000) return `${trimNumber(tokens / 1_000_000)}M ctx`
  if (tokens >= 1_000) return `${Math.round(tokens / 1_000)}k ctx`
  return `${tokens} ctx`
}

export function metaSegments(input: {
  readonly providerName?: string
  readonly facts: ModelFacts
  readonly thinks: boolean
  readonly effortLabel: string
  readonly imageLabel: string
}): readonly string[] {
  const segments: string[] = []
  if (input.providerName !== undefined) segments.push(input.providerName)
  if (input.facts.contextWindow !== undefined) segments.push(formatContextWindow(input.facts.contextWindow))
  if (input.thinks) segments.push(input.effortLabel)
  if (input.facts.images === 'yes') segments.push(input.imageLabel)
  return segments
}

function trimNumber(value: number): string {
  const rounded = Math.round(value * 10) / 10
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)
}
