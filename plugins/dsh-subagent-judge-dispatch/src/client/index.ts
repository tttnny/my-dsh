import type { Context as ClientContext } from '@deepseek-ai/cordis';
import type {} from '@deepseek-ai/dsh-client-locale/client';
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client';
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client';
import type {} from '@deepseek-ai/dsh-client-ui-settings/client';
import { SETTINGS_NAMESPACE } from '../enablement.ts';
import { MODEL_OPTIONS_SLOT, MODEL_PANE_KEY, MODEL_PANE_SLOT, SessionPane, SessionToggle } from './SessionToggle.tsx';
import { injectCardStyles, setupSettingsUi } from './settings/ui.tsx';
import { apply as registerDictionaries, NS, en, zh } from './locales.ts';

export const name = '@lynn123411/dsh-subagent-judge-dispatch';
export const inject = ['slots', 'configForms', 'remote', 'remote.models', 'remote.credentials', 'locale'];

export function apply(ctx: ClientContext): void {
  ctx.effect(injectCardStyles, 'dsh-subagent-judge-dispatch: card styles');
  registerDictionaries(ctx);
  const injectModelMenu = () => {
    const navigation = ctx.get('pluginNavigation');
    return {
      form: ctx.configForms.get<Record<string, unknown>>(SETTINGS_NAMESPACE),
      ...(typeof navigation?.openBundle === 'function'
        ? { openBundle: (packageName: string) => navigation.openBundle(packageName) }
        : {}),
    };
  };
  ctx.slots.inject(MODEL_OPTIONS_SLOT, () => ctx.slots.register({
    name: MODEL_OPTIONS_SLOT,
    id: 'subagent-judge-dispatch-enabled',
    locale: NS,
    inject: injectModelMenu,
  }, SessionToggle));
  ctx.slots.inject(MODEL_PANE_SLOT, () => ctx.slots.register({
    name: MODEL_PANE_SLOT,
    key: MODEL_PANE_KEY,
    locale: NS,
    inject: injectModelMenu,
  }, SessionPane));
  ctx.effect(() => setupSettingsUi(ctx), 'dsh-subagent-judge-dispatch: plugins page config');
}

export { NS } from './locales.ts';
export { en, zh } from './locales.ts';

export const __dictionaries = { en, zh };
export { JudgeDispatchPanel, injectCardStyles, setupSettingsUi } from './settings/ui.tsx';
export {
  buildModelOptions,
  createDispatchRemote,
  describeChoice,
  describeModel,
  dispatchCardStore,
  readRow,
  SETTINGS_NAMESPACE,
} from './settings/store.ts';
