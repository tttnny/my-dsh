export const REASONING_EFFORTS = ['', 'off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']
export const REASONING_EFFORT_SET = new Set(REASONING_EFFORTS)
export const REASONING_FALLBACKS = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max']

export const ENHANCE_DEFAULTS = {
  provider: '',
  model: '',
  timeoutMs: 20_000,
  maxOutputTokens: 1_000,
  minTextLength: 1,
  reasoningEffort: '',
}

export const PREDICT_DEFAULTS = {
  enabled: true,
  provider: '',
  model: '',
  maxOutputTokens: 220,
  timeoutMs: 20_000,
  maxSuggestions: 3,
  reasoningEffort: '',
}

export const ENHANCE_RANGES = {
  timeoutMs: [500, 120_000],
  maxOutputTokens: [64, 4_096],
  minTextLength: [1, 10_000],
}

export const PREDICT_RANGES = {
  maxOutputTokens: [16, 4_096],
  timeoutMs: [1_000, 120_000],
  maxSuggestions: [1, 5],
}

export const ENHANCE_FIELDS = ['provider', 'model', 'timeoutMs', 'maxOutputTokens', 'minTextLength', 'reasoningEffort']
export const PREDICT_FIELDS = [
  'enabled',
  'provider',
  'model',
  'maxOutputTokens',
  'timeoutMs',
  'maxSuggestions',
  'reasoningEffort',
]

export function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function resolveCallConfig(session, route, options, usesPrefix = true) {
  const current = session?.requestHeader?.()?.config
  const config = { provider: route.provider, model: route.model }
  if (current?.provider !== route.provider || current?.model !== route.model) {
    return { ...config, maxTokens: options.maxOutputTokens }
  }
  if (typeof current.reasoningEffort === 'string' && current.reasoningEffort !== '') {
    config.reasoningEffort = current.reasoningEffort
  }
  if (!usesPrefix) return { ...config, maxTokens: options.maxOutputTokens }
  if (Number.isInteger(current.maxTokens)) config.maxTokens = current.maxTokens
  if (typeof current.temperature === 'number') config.temperature = current.temperature
  return config
}

// A different model can inherit the session effort only if it supports that level.
export function requestedEffort(session, options, model) {
  if (options.reasoningEffort) return options.reasoningEffort
  if (!options.model) return '' // Same-model calls already carry the session controls.
  const effort = session?.requestHeader?.()?.config?.reasoningEffort
  const supported = model?.reasoning?.efforts
  return effort && Array.isArray(supported) && supported.some((item) => item?.id === effort) ? effort : ''
}

export function resolveOptions(config) {
  const source = isRecord(config) ? config : {}
  const enhanceSource = isRecord(source.enhance) ? source.enhance : source
  const predictSource = isRecord(source.predict) ? source.predict : {}
  return {
    enhance: resolveEnhance(enhanceSource),
    predict: resolvePredict(predictSource),
  }
}

export function resolveEnhance(source) {
  const value = isRecord(source) ? source : {}
  const provider = textOption(value.provider, 200)
  const model = textOption(value.model, 200)
  const followsSession = provider === '' || model === ''
  return {
    provider: followsSession ? '' : provider,
    model: followsSession ? '' : model,
    timeoutMs: numberOption(value.timeoutMs, ENHANCE_RANGES.timeoutMs, ENHANCE_DEFAULTS.timeoutMs),
    maxOutputTokens: integerOption(value.maxOutputTokens, ENHANCE_RANGES.maxOutputTokens, ENHANCE_DEFAULTS.maxOutputTokens),
    minTextLength: integerOption(value.minTextLength, ENHANCE_RANGES.minTextLength, ENHANCE_DEFAULTS.minTextLength),
    reasoningEffort: effortOption(value.reasoningEffort, ENHANCE_DEFAULTS.reasoningEffort),
  }
}

export function resolvePredict(source) {
  const value = isRecord(source) ? source : {}
  const provider = textOption(value.provider, 200)
  const model = textOption(value.model, 200)
  const followsSession = provider === '' || model === ''
  const enabled = typeof value.enabled === 'boolean' ? value.enabled : PREDICT_DEFAULTS.enabled
  return {
    enabled,
    provider: followsSession ? '' : provider,
    model: followsSession ? '' : model,
    maxOutputTokens: integerOption(value.maxOutputTokens, PREDICT_RANGES.maxOutputTokens, PREDICT_DEFAULTS.maxOutputTokens),
    timeoutMs: numberOption(value.timeoutMs, PREDICT_RANGES.timeoutMs, PREDICT_DEFAULTS.timeoutMs),
    maxSuggestions: integerOption(value.maxSuggestions, PREDICT_RANGES.maxSuggestions, PREDICT_DEFAULTS.maxSuggestions),
    reasoningEffort: effortOption(value.reasoningEffort, PREDICT_DEFAULTS.reasoningEffort),
  }
}

export function publicSettings(options) {
  return {
    enhance: { ...options.enhance },
    predict: { ...options.predict },
  }
}

export function settingsPayload(options) {
  return {
    values: publicSettings(options),
    defaults: publicSettings(resolveOptions(undefined)),
    ranges: {
      enhance: { ...ENHANCE_RANGES },
      predict: { ...PREDICT_RANGES },
    },
    efforts: [...REASONING_EFFORTS],
  }
}

/**
 * One-time migration for profiles that still carry the removed `predict.nextEnabled` key.
 * A saved `nextEnabled: false` becomes `predict.enabled: false`, matching the old runtime
 * behavior; the legacy key itself is always dropped so it is never read again after migration.
 */
export function migrateLegacyConfig(config) {
  const source = isRecord(config) ? config : {}
  const predict = source.predict
  if (!isRecord(predict) || !Object.hasOwn(predict, 'nextEnabled')) return source
  const { nextEnabled, ...rest } = predict
  if (nextEnabled === false) rest.enabled = false
  return { ...source, predict: rest }
}

export function textOption(value, maximum) {
  return typeof value === 'string' && value.length <= maximum ? value.trim() : ''
}

function numberOption(value, range, fallback) {
  return Number.isFinite(value) && value >= range[0] && value <= range[1] ? value : fallback
}

function integerOption(value, range, fallback) {
  return Number.isInteger(value) && value >= range[0] && value <= range[1] ? value : fallback
}

function effortOption(value, fallback) {
  return typeof value === 'string' && REASONING_EFFORT_SET.has(value) ? value : fallback
}

export const __testing = {
  REASONING_EFFORTS,
  REASONING_FALLBACKS,
  ENHANCE_DEFAULTS,
  PREDICT_DEFAULTS,
  ENHANCE_RANGES,
  PREDICT_RANGES,
  resolveOptions,
  resolveEnhance,
  resolvePredict,
  publicSettings,
  settingsPayload,
  migrateLegacyConfig,
}
