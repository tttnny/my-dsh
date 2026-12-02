
export type ImageAnswer = 'yes' | 'no' | 'unknown'

const FAMILY_DEFAULTS: Readonly<Record<string, readonly {
  readonly id: string
  readonly contextWindow: number
  readonly images: boolean
}[]>> = {
  'deepseek-account': [
    { id: 'deepseek-flash', contextWindow: 1_000_000, images: true },
    { id: 'deepseek-v4-pro', contextWindow: 1_000_000, images: false },
  ],
}

export interface ModelFacts {
  readonly contextWindow: number | undefined
  readonly images: ImageAnswer
}

export interface ConfigurableProviderRow {
  readonly provider: string
  readonly settingsNs: string
  readonly settingsPath: readonly string[]
}

export interface NamespaceRow {
  readonly ns: string
  readonly value: unknown
}

interface ProfileView {
  readonly models?: readonly Record<string, unknown>[]
  readonly defaultContextWindow?: unknown
  readonly defaultInput?: unknown
}

type Record_ = Record<string, unknown>

export function buildModelFacts(
  providers: readonly ConfigurableProviderRow[],
  namespaces: readonly NamespaceRow[],
): (provider: string, model: string) => ModelFacts {
  const byName = new Map(namespaces.map((row) => [row.ns, row.value]))
  const profiles = new Map<string, ProfileView>()
  for (const row of providers) {
    const section = byName.get(row.settingsNs)
    const profile = readPath(section, row.settingsPath)
    if (isRecord(profile)) profiles.set(row.provider, profile as ProfileView)
  }
  return (provider, model) => {
    const profile = profiles.get(provider)
    const entry = profile?.models === undefined
      ? undefined
      : profile.models.find((candidate) => candidate.id === model)
    if (profile !== undefined && entry !== undefined) {
      const window = typeof entry.contextWindow === 'number' && entry.contextWindow > 0
        ? entry.contextWindow
        : undefined
      return { contextWindow: window, images: imageAnswer(entry, profile) }
    }
    const override = readOverride(profile, model)
    if (override !== undefined) {
      const window = typeof override.contextWindow === 'number' && override.contextWindow > 0
        ? override.contextWindow
        : undefined
      return {
        contextWindow: window,
        images: Array.isArray(override.inputModalities) ? containsImage(override.inputModalities) : 'unknown',
      }
    }
    const family = FAMILY_DEFAULTS[provider]?.find((candidate) => candidate.id === model)
    return family === undefined
      ? { contextWindow: undefined, images: 'unknown' }
      : { contextWindow: family.contextWindow, images: family.images ? 'yes' : 'no' }
  }
}

function imageAnswer(entry: Record_, profile: ProfileView): ImageAnswer {
  if (Array.isArray(entry.inputModalities)) return containsImage(entry.inputModalities)
  const defaultInput = Array.isArray(profile.defaultInput) ? profile.defaultInput : undefined
  if (Array.isArray(entry.input)) {
    if (entry.input.length > 0) return containsImage(entry.input)
    return defaultInput === undefined ? 'unknown' : containsImage(defaultInput)
  }
  return defaultInput === undefined ? 'no' : containsImage(defaultInput)
}

function readOverride(profile: ProfileView | undefined, model: string): Record_ | undefined {
  const overrides = (profile as Record_ | undefined)?.modelOverrides
  if (!isRecord(overrides)) return undefined
  const entry = overrides[model]
  return isRecord(entry) ? entry : undefined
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

function readPath(value: unknown, path: readonly string[]): unknown {
  let cursor = value
  for (const key of path) {
    if (!isRecord(cursor)) return undefined
    cursor = cursor[key]
  }
  return cursor
}

function isRecord(value: unknown): value is Record_ {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
