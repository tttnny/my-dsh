import type { Context as ClientContext } from '@deepseek-ai/cordis';
import type { HostObservable } from '@deepseek-ai/dsh-client-ui-slots';
import type {} from '@deepseek-ai/dsh-client-locale/client';
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client';
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client';
import type {} from '@deepseek-ai/dsh-client-ui-settings/client';
import { bindProjection, BUNDLE_NAME, BUNDLE_CONFIG_SLOT, SETTINGS_NAMESPACE, type ConfigForm } from './binding.ts';
import { CARD_CSS } from './card-css.ts';
import { NativePlusCard, type NativePlusCardInjected } from './card.tsx';
import { NS, en, zh } from './locales.ts';
import type { TranslationPanelHandle } from './translation-panel.tsx';
import tokens from './styles/tokens.css?inline';
import markdown from './styles/markdown.css?inline';
import header from './styles/header.css?inline';

export { NS } from './locales.ts';
export {
  BUNDLE_CONFIG_SLOT, BUNDLE_NAME, SETTINGS_NAMESPACE, bindProjection, readSettings,
} from './binding.ts';
export { NativePlusCard } from './card.tsx';
export {
  applyProjection, clearProjection, DEFAULT_SETTINGS, normalizeSettings,
  projectSettings, ROOT_ATTRIBUTE,
} from './settings.ts';
export { SWITCHES, defaultConfig, normalizeConfig } from './schema.ts';

export const name = '@lynn123411/dsh-native-plus';

export const inject = ['configForms', 'slots', 'locale'];

export const OFFICIAL_TRANSLATION_BUNDLE = '@deepseek-ai/dsh-experimental-cot-translation-bundle';

const SHEETS: readonly (readonly [string, string])[] = [
  ['tokens.css', tokens],
  ['markdown.css', markdown],
  ['header.css', header],
  ['card.css', CARD_CSS],
];

function injectStyles(): () => void {
  if (typeof document === 'undefined') return () => {};
  const tags = SHEETS.map(([file, css]) => {
    const tag = document.createElement('style');
    tag.dataset.plugin = name;
    tag.dataset.pluginCss = `${name}/${file}`;
    tag.textContent = css;
    return tag;
  });
  document.head.append(...tags);
  return () => { for (const tag of tags) tag.remove(); };
}

interface ClientServices {
  get(name: string): unknown;
  configForms: {
    get(namespace: string): ConfigForm;
    whileServed(namespaces: readonly string[], register: (served: ReadonlySet<string>) => () => void): () => void;
  };
  slots: {
    inject(slot: string, register: () => () => void): () => void;
    register(options: Record<string, unknown>, component: unknown): () => void;
  };
  locale: {
    register(namespace: string, dictionaries: { zh: unknown; en: unknown }): () => void;
  };
}

export function apply(
  ctx: ClientContext,
  TranslationPanel: NativePlusCardInjected['TranslationPanel'],
  translationPanel?: HostObservable<TranslationPanelHandle | undefined>,
): void {
  const services = ctx as unknown as ClientServices;
  const panelSource: HostObservable<TranslationPanelHandle | undefined> = translationPanel ?? {
    getSnapshot: () => undefined,
    subscribe: () => () => {},
  };

  ctx.effect(injectStyles, 'dsh-native-plus: stylesheets');

  ctx.effect(
    () => services.locale.register(NS, { zh, en }),
    'dsh-native-plus: dictionaries',
  );

  ctx.effect(() => {
    if (typeof document === 'undefined') return () => {};
    return bindProjection(document.documentElement, services.configForms.get(SETTINGS_NAMESPACE));
  }, 'dsh-native-plus: projection');

  ctx.effect(
    () => services.configForms.whileServed([SETTINGS_NAMESPACE], () => services.slots.inject(
      BUNDLE_CONFIG_SLOT,
      () => services.slots.register({
        name: BUNDLE_CONFIG_SLOT,
        key: BUNDLE_NAME,
        locale: NS,
        inject: (): NativePlusCardInjected => {
          const form = services.configForms.get(SETTINGS_NAMESPACE);
          const navigation = services.get('pluginNavigation') as
            { openBundle?: (packageName: string) => void } | undefined;
          const openOfficial = navigation !== undefined && typeof navigation.openBundle === 'function'
            ? () => { navigation.openBundle?.(OFFICIAL_TRANSLATION_BUNDLE); }
            : undefined;
          return {
            TranslationPanel,
            openOfficial,
            hooks: { configuration: form, translationPanel: panelSource },
            setField: (field, value) => form.set(field, value),
          };
        },
      }, NativePlusCard),
    )),
    'dsh-native-plus: plugins page config',
  );
}
