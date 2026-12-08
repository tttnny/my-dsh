export const REASONING_EFFORTS = ['', 'off', 'minimal', 'low', 'medium', 'high', 'max']
export const REASONING_EFFORT_SET = new Set(REASONING_EFFORTS)

export const ENHANCE_DEFAULTS = {
  provider: '',
  model: '',
  timeoutMs: 20_000,
  maxOutputTokens: 1_000,
  minTextLength: 1,
  reasoningEffort: 'off',
}

export const PREDICT_DEFAULTS = {
  enabled: true,
  nextEnabled: true,
  continueEnabled: true,
  shortcutEnabled: true,
  provider: '',
  model: '',
  delaySeconds: 1,
  maxOutputTokens: 220,
  timeoutMs: 20_000,
  maxMessages: 10,
  maxChars: 8_000,
  maxSuggestions: 3,
  maxToolNotes: 6,
  reasoningEffort: '',
}

export const ENHANCE_RANGES = {
  timeoutMs: [500, 120_000],
  maxOutputTokens: [64, 4_096],
  minTextLength: [1, 10_000],
}

export const PREDICT_RANGES = {
  delaySeconds: [1, 60],
  maxOutputTokens: [16, 4_096],
  timeoutMs: [1_000, 120_000],
  maxMessages: [2, 40],
  maxChars: [500, 40_000],
  maxSuggestions: [1, 5],
  maxToolNotes: [0, 20],
}

export const ENHANCE_FIELDS = ['provider', 'model', 'timeoutMs', 'maxOutputTokens', 'minTextLength', 'reasoningEffort']
export const PREDICT_FIELDS = [
  'enabled',
  'nextEnabled',
  'continueEnabled',
  'shortcutEnabled',
  'provider',
  'model',
  'delaySeconds',
  'maxOutputTokens',
  'timeoutMs',
  'maxMessages',
  'maxChars',
  'maxSuggestions',
  'maxToolNotes',
  'reasoningEffort',
]

export function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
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
  return {
    enabled: typeof value.enabled === 'boolean' ? value.enabled : PREDICT_DEFAULTS.enabled,
    nextEnabled: typeof value.nextEnabled === 'boolean' ? value.nextEnabled : PREDICT_DEFAULTS.nextEnabled,
    continueEnabled: typeof value.continueEnabled === 'boolean' ? value.continueEnabled : PREDICT_DEFAULTS.continueEnabled,
    shortcutEnabled: typeof value.shortcutEnabled === 'boolean' ? value.shortcutEnabled : PREDICT_DEFAULTS.shortcutEnabled,
    provider: followsSession ? '' : provider,
    model: followsSession ? '' : model,
    delaySeconds: integerOption(value.delaySeconds, PREDICT_RANGES.delaySeconds, PREDICT_DEFAULTS.delaySeconds),
    maxOutputTokens: integerOption(value.maxOutputTokens, PREDICT_RANGES.maxOutputTokens, PREDICT_DEFAULTS.maxOutputTokens),
    timeoutMs: numberOption(value.timeoutMs, PREDICT_RANGES.timeoutMs, PREDICT_DEFAULTS.timeoutMs),
    maxMessages: integerOption(value.maxMessages, PREDICT_RANGES.maxMessages, PREDICT_DEFAULTS.maxMessages),
    maxChars: integerOption(value.maxChars, PREDICT_RANGES.maxChars, PREDICT_DEFAULTS.maxChars),
    maxSuggestions: integerOption(value.maxSuggestions, PREDICT_RANGES.maxSuggestions, PREDICT_DEFAULTS.maxSuggestions),
    maxToolNotes: integerOption(value.maxToolNotes, PREDICT_RANGES.maxToolNotes, PREDICT_DEFAULTS.maxToolNotes),
    reasoningEffort: effortOption(value.reasoningEffort, PREDICT_DEFAULTS.reasoningEffort),
  }
}

export function publicSettings(options) {
  return {
    enhance: { ...options.enhance },
    predict: { ...options.predict },
  }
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
  ENHANCE_DEFAULTS,
  PREDICT_DEFAULTS,
  ENHANCE_RANGES,
  PREDICT_RANGES,
  resolveOptions,
  resolveEnhance,
  resolvePredict,
  publicSettings,
}
