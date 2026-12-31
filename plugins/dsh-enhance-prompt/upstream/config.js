import { isDeepStrictEqual } from 'node:util'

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
  timeoutMs: 60_000,
  maxSuggestions: 1,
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

export function followsSession(options) {
  return !options.model && !options.reasoningEffort
}

export const MODELS_CACHE_TTL_MS = 8_000

export function listModelsCached(ctx, cache, providerId, now = Date.now()) {
  if (cache === undefined) return Promise.resolve().then(() => ctx.llm.listModels(providerId))
  const cached = cache.get(providerId)
  if (cached !== undefined && now - cached.at < MODELS_CACHE_TTL_MS) return cached.promise
  const promise = Promise.resolve().then(() => ctx.llm.listModels(providerId)).catch((error) => {
    if (cache.get(providerId)?.promise === promise) cache.delete(providerId)
    throw error
  })
  cache.set(providerId, { at: now, promise })
  return promise
}

export async function configuredModelAvailable(ctx, cache, options) {
  if (!options?.provider || !options?.model) return true
  try {
    const models = await listModelsCached(ctx, cache, options.provider)
    return Array.isArray(models) && models.some((item) => item?.id === options.model)
  } catch {
    return true
  }
}

export function resolveRoute(ctx, current, options) {
  if (options.provider && options.model) return { provider: options.provider, model: options.model }
  if (current?.provider && current.model) return { provider: current.provider, model: current.model }
  const fallback = ctx.get('agentDefaultModel')?.currentSelection?.()
  if (fallback?.provider && fallback.model) return { provider: fallback.provider, model: fallback.model }
}

export function resolveCallConfig(current, route, options, usesPrefix = true) {
  const sameModel = current?.provider === route.provider && current?.model === route.model
  const config = sameModel && usesPrefix ? current : { ...route, maxTokens: options.maxOutputTokens }
  if (sameModel && !usesPrefix && current.reasoningEffort) config.reasoningEffort = current.reasoningEffort
  return { config, strict: usesPrefix && followsSession(options), effort: options.reasoningEffort, sessionEffort: current?.reasoningEffort }
}

// The logged header already contains resolved controls. Do not reapply effort
// fallbacks or silently accept a new adapter default when following it.
export async function prepareCall(llm, signal, plan, selectEffort) {
  const { config, strict, sessionEffort } = plan
  if (strict) {
    const call = await llm.prepareCall(config, signal)
    if (!isDeepStrictEqual(call.config, config)) throw new Error('session-config-changed')
    return call
  }
  return llm.prepareCall(config, signal, (controls, model) => {
    const supported = model?.reasoning?.efforts
    const inherited = Array.isArray(supported) && supported.some(item => item?.id === sessionEffort) ? sessionEffort : ''
    const effort = selectEffort(model, plan.effort || inherited || '', controls.reasoningEffort)
    return effort === undefined ? controls : { ...controls, reasoningEffort: effort }
  })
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
  if (nextEnabled === false && typeof rest.enabled !== 'boolean') rest.enabled = false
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
  MODELS_CACHE_TTL_MS,
  listModelsCached,
  configuredModelAvailable,
  resolveEnhance,
  resolvePredict,
  publicSettings,
  settingsPayload,
  migrateLegacyConfig,
}
