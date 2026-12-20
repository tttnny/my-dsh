import type { Context as ClientContext } from '@deepseek-ai/cordis';
import type {} from '@deepseek-ai/dsh-client-locale/client';

import { SETTINGS_NAMESPACE } from '../shared/config.ts';
import { CARD_CSS } from './card-css.ts';
import { CotTranslationSettingsCard, type ConfigForm } from './card.tsx';
import { en, NS, zh } from './locales.ts';

export { CotTranslationSettingsCard, TranslationSettingsSection } from './card.tsx';
export { NS } from './locales.ts';

export const name = '@lynn123411/dsh-cot-translation';

export const inject = ['configForms', 'slots', 'locale'];

export const COT_TRANSLATION_BUNDLE = '@deepseek-ai/dsh-experimental-cot-translation-bundle';

const BUNDLE_CONFIG_SLOT = 'plugins.bundle.config';
const CARD_STYLE_ID = 'dsh-cot-translation-card';

interface ClientServices {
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

export function apply(ctx: ClientContext): void {
  if (typeof document === 'undefined') return;
  const services = ctx as unknown as ClientServices;
  const form = services.configForms.get(SETTINGS_NAMESPACE);

  ctx.effect(() => services.locale.register(NS, { zh, en }), 'dsh-cot-translation: dictionaries');

  ctx.effect(() => {
    const tag = document.createElement('style');
    tag.id = CARD_STYLE_ID;
    tag.dataset.plugin = name;
    tag.dataset.pluginCss = `${name}/card.css`;
    tag.textContent = CARD_CSS;
    document.head.append(tag);
    return () => tag.remove();
  }, 'dsh-cot-translation: static styles');

  ctx.effect(() => services.configForms.whileServed([SETTINGS_NAMESPACE], () => services.slots.inject(
    BUNDLE_CONFIG_SLOT,
    () => services.slots.register({
      name: BUNDLE_CONFIG_SLOT,
      key: name,
      locale: NS,
      inject: () => ({
        form,
        openTranslationSettings: () => {
          const navigation = (ctx as unknown as { get?(service: string): unknown }).get?.('pluginNavigation') as
            { openBundle?(bundle: string): void } | undefined;
          navigation?.openBundle?.(COT_TRANSLATION_BUNDLE);
        },
      }),
    }, CotTranslationSettingsCard),
  )), 'dsh-cot-translation: bundle config card');
}
