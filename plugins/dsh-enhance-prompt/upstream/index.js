import { __testing as configTesting, resolveOptions } from './config.js'
import { __testing as enhanceTesting, disposeEnhance, registerEnhance } from './enhance.js'
import { __testing as predictTesting, disposePredict, registerPredict } from './predict.js'
import { __testing as settingsTesting, registerSettings } from './settings.js'

export const name = 'enhance-prompt'
export function apply(ctx, config) {
  const state = {
    options: resolveOptions(config),
    enhanceInflight: new Map(),
    predictCache: new Map(),
    predictInflight: new Map(),
    predictDispatches: new Set(),
    predictStore: undefined,
    lastTurns: new Map(),
    lastTurnAt: new Map(),
  }

  registerEnhance(ctx, state)
  registerPredict(ctx, state)
  registerSettings(ctx, state)

  ctx.effect(() => async () => {
    disposeEnhance(state)
    await disposePredict(state)
  })
}

export const __testing = {
  ...configTesting,
  ...enhanceTesting,
  ...predictTesting,
  ...settingsTesting,
}
