import {
  ENHANCE_FIELDS,
  ENHANCE_RANGES,
  PREDICT_FIELDS,
  PREDICT_RANGES,
  REASONING_EFFORT_SET,
  isRecord,
  listModelsCached,
  migrateLegacyConfig,
  resolveOptions,
  settingsPayload,
} from './config.js'
import {
  bodyFailureOf,
  isJsonRequest,
  ownerRejection,
  readJsonBody,
  respondJson,
  withWebServices,
} from './transport.js'

export const SETTINGS_ENDPOINT = '/enhance-prompt/settings'
export const MODELS_ENDPOINT = '/enhance-prompt/models'

const TOP_FIELDS = ['enhance', 'predict']
export function registerSettings(ctx, state) {
  withWebServices(ctx, (scope) => {
    scope.effect(() => scope.webServer.register({
      kind: 'exact',
      path: SETTINGS_ENDPOINT,
      handler: (request, response) => serveSettings(ctx, scope, state, request, response),
    }))
    scope.effect(() => scope.webServer.register({
      kind: 'exact',
      path: MODELS_ENDPOINT,
      handler: (request, response) => serveModels(ctx, scope, state, request, response),
    }))
  })
}

async function serveSettings(ctx, requestCtx, state, request, response) {
  const rejection = ownerRejection(requestCtx, request)
  if (rejection !== undefined) {
    respondJson(response, rejection.status, { reason: rejection.error })
    return
  }
  if (request.method === 'GET') {
    respondJson(response, 200, settingsPayload(state.options))
    return
  }
  if (request.method !== 'POST') {
    respondJson(response, 405, { reason: 'method-not-allowed' })
    return
  }
  if (!isJsonRequest(request)) {
    respondJson(response, 415, { reason: 'unsupported-media-type' })
    return
  }

  let body
  try {
    body = await readJsonBody(request)
  } catch (error) {
    const failure = bodyFailureOf(error)
    respondJson(response, failure.status, { reason: failure.reason })
    return
  }
  if (!isRecord(body)) {
    respondJson(response, 400, { reason: 'invalid-body' })
    return
  }
  const unknown = Object.keys(body).find((key) => !TOP_FIELDS.includes(key))
  if (unknown !== undefined) {
    respondJson(response, 400, { reason: 'invalid-field', field: unknown })
    return
  }
  if (!Object.hasOwn(body, 'enhance') && !Object.hasOwn(body, 'predict')) {
    respondJson(response, 400, { reason: 'invalid-body' })
    return
  }
  if (Object.hasOwn(body, 'enhance') && !isRecord(body.enhance)) {
    respondJson(response, 400, { reason: 'invalid-body' })
    return
  }
  if (Object.hasOwn(body, 'predict') && !isRecord(body.predict)) {
    respondJson(response, 400, { reason: 'invalid-body' })
    return
  }

  const enhanceChanges = body.enhance
  const predictChanges = body.predict
  const nextEnhance = enhanceChanges === undefined
    ? state.options.enhance
    : { ...state.options.enhance, ...enhanceChanges }
  const nextPredict = predictChanges === undefined
    ? state.options.predict
    : { ...state.options.predict, ...predictChanges }

  const enhanceError = validateFields(
    enhanceChanges,
    ENHANCE_FIELDS,
    ENHANCE_RANGES,
    'enhance',
  )
  if (enhanceError !== undefined) {
    respondJson(response, 400, enhanceError)
    return
  }
  const predictError = validateFields(
    predictChanges,
    PREDICT_FIELDS,
    PREDICT_RANGES,
    'predict',
  )
  if (predictError !== undefined) {
    respondJson(response, 400, predictError)
    return
  }

  if (changesPair(enhanceChanges, state.options.enhance, nextEnhance)) {
    const modelError = await validateModelPair(ctx, state.modelCache, nextEnhance.provider, nextEnhance.model)
    if (modelError !== undefined) {
      respondJson(response, modelError.status, modelError.body)
      return
    }
  }
  if (changesPair(predictChanges, state.options.predict, nextPredict)) {
    const modelError = await validateModelPair(ctx, state.modelCache, nextPredict.provider, nextPredict.model)
    if (modelError !== undefined) {
      respondJson(response, modelError.status, modelError.body)
      return
    }
  }

  const editor = ctx.get('configEditor')
  const entry = ctx.fiber?.entry
  if (editor === undefined || entry === undefined) {
    respondJson(response, 503, { reason: 'settings-unavailable' })
    return
  }

  let written
  try {
    await editor.edit(entry, (current) => {
      const base = migrateLegacyConfig(isRecord(current) ? current : {})
      const next = { ...base }
      if (enhanceChanges !== undefined) {
        let previous = base.enhance
        if (!isRecord(previous)) {
          previous = {}
          for (const key of ENHANCE_FIELDS) {
            if (!Object.hasOwn(base, key)) continue
            previous[key] = base[key]
            delete next[key]
          }
        }
        next.enhance = { ...previous, ...enhanceChanges }
      }
      if (predictChanges !== undefined) {
        next.predict = { ...(isRecord(base.predict) ? base.predict : {}), ...predictChanges }
      }
      written = next
      return next
    })
  } catch {
    respondJson(response, 500, { reason: 'save-failed' })
    return
  }

  state.options = resolveOptions(written ?? { enhance: nextEnhance, predict: nextPredict })
  respondJson(response, 200, settingsPayload(state.options))
}

function validateFields(changes, fields, ranges, section) {
  if (changes === undefined) return undefined
  for (const [key, value] of Object.entries(changes)) {
    if (!fields.includes(key)) return { reason: 'invalid-field', field: `${section}.${key}` }

    if (key === 'provider' || key === 'model') {
      if (typeof value !== 'string' || value.length > 200) {
        return { reason: 'invalid-settings', field: `${section}.${key}` }
      }
      continue
    }
    if (key === 'enabled') {
      if (typeof value !== 'boolean') return { reason: 'invalid-settings', field: `${section}.${key}` }
      continue
    }
    if (key === 'reasoningEffort') {
      if (typeof value !== 'string' || !REASONING_EFFORT_SET.has(value)) {
        return { reason: 'invalid-settings', field: `${section}.${key}` }
      }
      continue
    }

    const range = ranges[key]
    if (range === undefined) return { reason: 'invalid-field', field: `${section}.${key}` }
    const valid = key === 'timeoutMs' ? Number.isFinite(value) : Number.isInteger(value)
    if (!valid || value < range[0] || value > range[1]) {
      return { reason: 'invalid-settings', field: `${section}.${key}` }
    }
  }
  return undefined
}

function changesPair(changes, current, next) {
  if (changes === undefined) return false
  if (!Object.hasOwn(changes, 'provider') && !Object.hasOwn(changes, 'model')) return false
  return next.provider !== current.provider || next.model !== current.model
}

async function validateModelPair(ctx, cache, provider, model) {
  const providerText = provider.trim()
  const modelText = model.trim()
  if (providerText === '' && modelText === '') return undefined
  if (providerText === '' || modelText === '') {
    return { status: 400, body: { reason: 'invalid-model', field: 'provider/model' } }
  }
  let providers
  try {
    providers = ctx.llm.listProviders()
  } catch {
    return { status: 503, body: { reason: 'models-unavailable' } }
  }
  if (!Array.isArray(providers) || !providers.some((item) => item.id === providerText)) {
    return { status: 400, body: { reason: 'invalid-model', field: 'provider' } }
  }
  const models = await listModelsCached(ctx, cache, providerText).catch(() => null)
  if (models === null) return { status: 503, body: { reason: 'models-unavailable' } }
  if (!Array.isArray(models) || !models.some((item) => item.id === modelText)) {
    return { status: 400, body: { reason: 'invalid-model', field: 'model' } }
  }
  return undefined
}

function modelEfforts(model) {
  const efforts = model?.reasoning?.efforts
  if (!Array.isArray(efforts)) return undefined
  return efforts.map((item) => (typeof item === 'string' ? item : item?.id)).filter((id) => typeof id === 'string' && id !== '')
}

async function serveModels(ctx, requestCtx, state, request, response) {
  const rejection = ownerRejection(requestCtx, request)
  if (rejection !== undefined) {
    respondJson(response, rejection.status, { reason: rejection.error })
    return
  }
  if (request.method !== 'GET') {
    respondJson(response, 405, { reason: 'method-not-allowed' })
    return
  }
  let providers
  try {
    providers = ctx.llm.listProviders()
  } catch {
    providers = undefined
  }
  if (!Array.isArray(providers)) {
    respondJson(response, 503, { reason: 'models-unavailable' })
    return
  }
  const cache = state?.modelCache
  const catalog = await Promise.allSettled(providers.map(async ({ id, name }) => {
    const models = await listModelsCached(ctx, cache, id)
    return {
      id,
      name,
      models: models.map((model) => {
        const efforts = modelEfforts(model)
        return { id: model.id, name: model.name, ...efforts === undefined ? {} : { efforts } }
      }),
    }
  }))
  if (catalog.length > 0 && catalog.every((item) => item.status === 'rejected')) {
    respondJson(response, 503, { reason: 'models-unavailable' })
    return
  }
  const groups = catalog.flatMap((item) => (
    item.status === 'fulfilled' && item.value.models.length ? [item.value] : []
  ))
  respondJson(response, 200, groups)
}

export const __testing = {
  SETTINGS_ENDPOINT,
  MODELS_ENDPOINT,
  validateFields,
  changesPair,
}
