import { createElement, type ReactElement } from 'react';
import type { Context as ClientContext } from '@deepseek-ai/cordis';
import { normalizeCotTranslationConfig, SETTINGS_NAMESPACE } from '../../shared/config.ts';
import { TranslationSettingsSection, type ConfigForm } from '../card.tsx';
import { NS } from '../locales.ts';

function readThirdPartyTranslation(form: ConfigForm): boolean | undefined {
  const snapshot = form.getSnapshot();
  if (snapshot.status === 'unavailable') return undefined;
  return normalizeCotTranslationConfig(snapshot.value).thirdPartyTranslation;
}

interface TranslationChild {
  locale: {
    bind(namespace: string): (key: string, params?: Record<string, unknown>) => string;
  };
}

export interface TranslationExtensionModule {
  inject: readonly string[];
  officialInject: readonly string[];
  apply(child: TranslationChild, extension: TranslationExtension): unknown;
}

export interface TranslationExtension {
  enabled: boolean;
  configuration: ConfigForm;
  render(useConfiguration: unknown, preferences: unknown, panel: unknown): ReactElement;
}

interface Mounted { dispose(): unknown; }

interface ExtensionContext {
  configForms: {
    whileServed(names: readonly string[], register: (served: ReadonlySet<string>) => () => void): () => void;
    get(namespace: string): ConfigForm;
  };
  effect(fn: () => (() => void) | void, label?: string): void;
  inject(deps: readonly string[], setup: (child: TranslationChild) => unknown): Mounted;
}

type SectionProps = Record<string, unknown>;
const Section = TranslationSettingsSection as unknown as (props: SectionProps) => ReactElement;

export function applyTranslation(ctx: ClientContext, translation: TranslationExtensionModule): void {
  const services = ctx as unknown as ExtensionContext;
  const forms = services.configForms;
  services.effect(() => forms.whileServed(['native-plus-cot-translation'], () =>
    forms.whileServed(['cot-translation'], () => {
      const form = forms.get(SETTINGS_NAMESPACE);
      let mounted: Mounted | undefined;
      let enabled: boolean | undefined;
      const sync = () => {
        const next = readThirdPartyTranslation(form);
        if (next === enabled) return;
        enabled = next;
        void mounted?.dispose();
        if (next === undefined) return;
        mounted = services.inject(next ? translation.inject : translation.officialInject, child => {
          const t = child.locale.bind(NS);
          const extension: TranslationExtension = {
            enabled: next, configuration: form,
            render: (useConfiguration, preferences, panel) => createElement(Section, {
              preferences, panel, t, useConfiguration,
              setField: (key: string, value: boolean) => form.set?.(key, value) ?? Promise.resolve(false),
            }),
          };
          return translation.apply(child, extension);
        });
      };
      const off = form.subscribe(sync);
      sync();
      return () => { off(); void mounted?.dispose(); };
    })), 'dsh-cot-translation: third-party translation extension');
}
