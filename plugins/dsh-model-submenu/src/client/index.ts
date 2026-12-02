import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-model-selection/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import { EFFORT_PANE, EffortPane } from './EffortPane.tsx'
import { EffortTint } from './EffortTint.tsx'
import { ModelMenuBridge } from './ModelMenuBridge.tsx'
import { ModelPickerFallback, ModelPickerHost } from './ModelPickerHost.tsx'
import { QUICK_MODELS_PANE, QuickModels } from './QuickModels.tsx'
import { createPickerStore } from './picker-state.ts'
import { createFactsSource, readAccountModels, type DescribeFace } from './facts-source.ts'
import { NS, en, zh } from './locales.ts'
import { stylesheet } from './ModelOptions.module.css'

export { EffortTint } from './EffortTint.tsx'
export { ModelMenuBridge } from './ModelMenuBridge.tsx'
export { ModelPickerHost } from './ModelPickerHost.tsx'
export { createPickerStore } from './picker-state.ts'

export const inject = [
  'configForms',
  'locale',
  'modelDirectories',
  'remote',
  'remote.llm',
  'remote.session',
  'sessions',
  'slots',
]

export function apply(ctx: ClientContext): void {
  if (typeof document !== 'undefined') {
    ctx.effect(() => {
      const style = document.createElement('style')
      style.dataset.plugin = '@lynn123411/dsh-model-submenu'
      style.dataset.pluginCss = '@lynn123411/dsh-model-submenu/ModelOptions.module.css'
      style.textContent = stylesheet
      document.head.append(style)
      return () => style.remove()
    }, 'dsh-model-submenu: styles')
  }
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-model-submenu: dictionaries')
  ctx.inject(['slots', 'modelDirectories', 'configForms', 'remote'], (scope) => {
    const models = scope.modelDirectories
    const sessions = scope.sessions
    const picker = createPickerStore()
    const facts = createFactsSource({
      describe: scope.configForms.describe() as DescribeFace,
      listProviders: () => scope.remote.llm.listConfigurableProviders(),
      loadAccountModels: readAccountModels,
      subscribeInvalidation: (listener) => {
        const off = [
          scope.on('connection/reset', listener),
          scope.remote.$on('llm/adapters-updated', listener),
          scope.remote.$on('llm/models-updated', listener),
        ]
        return () => { for (const dispose of off) dispose() }
      },
    })
    scope.effect(() => facts.start(), 'dsh-model-submenu: model metadata')
    const faceOf = (sessionId: string) => {
      const key = sessionId as Parameters<typeof models.directoryFor>[0]
      const directory = models.directoryFor(key)
      const available = sessions.subagentAddress(key) === undefined
      return {
        sessionId,
        picker,
        available,
        directory: directory.store,
        factsSource: facts.source,
        load: () => {
          if (!available) return
          facts.refresh()
          directory.load().catch(() => {})
        },
        resolveText: (text: Parameters<typeof ctx.locale.resolveText>[0]) => ctx.locale.resolveText(text),
        select: (selection: Parameters<typeof directory.select>[0]) => available
          ? directory.select(selection)
          : Promise.resolve(undefined),
      }
    }
    scope.slots.inject('conversation.input.model.options', () => scope.slots.register({
      name: 'conversation.input.model.options',
      id: 'model-menu-bridge',
      registrant: '@lynn123411/dsh-model-submenu',
      locale: NS,
      inject: faceOf,
    }, ModelMenuBridge))
    scope.slots.inject('conversation.input.model.pane', () => scope.slots.register({
      name: 'conversation.input.model.pane',
      key: QUICK_MODELS_PANE,
      registrant: '@lynn123411/dsh-model-submenu',
      locale: NS,
      inject: faceOf,
    }, QuickModels))
    scope.slots.inject('conversation.input.model.pane', () => scope.slots.register({
      name: 'conversation.input.model.pane',
      key: EFFORT_PANE,
      registrant: '@lynn123411/dsh-model-submenu',
      locale: NS,
      inject: faceOf,
    }, EffortPane))
    scope.slots.inject('conversation.input.overlay', () => scope.slots.register({
      name: 'conversation.input.overlay',
      id: 'model-picker',
      registrant: '@lynn123411/dsh-model-submenu',
      locale: NS,
      inject: faceOf,
    }, ModelPickerHost))
    scope.slots.inject('conversation.input.right', () => scope.slots.register({
      name: 'conversation.input.right',
      id: 'model-picker-fallback',
      registrant: '@lynn123411/dsh-model-submenu',
      locale: NS,
      inject: faceOf,
    }, ModelPickerFallback))
    scope.slots.inject('conversation.input.overlay', () => scope.slots.register({
      name: 'conversation.input.overlay',
      id: 'model-effort-tint',
      registrant: '@lynn123411/dsh-model-submenu',
      inject: faceOf,
    }, EffortTint))
  })
}
