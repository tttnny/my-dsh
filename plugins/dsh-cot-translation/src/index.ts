import type { Context, Volatile } from '@deepseek-ai/cordis';

import { SETTINGS_NAMESPACE } from './shared/config.ts';

export { Config } from './config.ts';

export const name = 'dsh-cot-translation';

export const inject: string[] = [];

interface SettingsHandle {
  configure(presentation: { auto?: boolean }, owner?: unknown): () => void;
}

interface TranslationHostContext {
  on(event: 'loader/volatile-update', listener: () => void): () => void;
  provide(name: string, signal: AbortSignal): () => void;
}

interface HostConfig {
  thirdPartyTranslation?: Volatile<boolean>;
}

export function apply(ctx: Context, config?: HostConfig): void {
  ctx.inject(['settings'], (injected) => {
    const settings = (injected as unknown as { settings?: SettingsHandle }).settings;
    if (settings === undefined) return;
    const fiber = (ctx as unknown as { fiber?: unknown }).fiber;
    injected.effect(
      () => settings.configure({ auto: false }, fiber),
      `${SETTINGS_NAMESPACE}: settings page policy`,
    );
  });
  const host = ctx as unknown as Partial<TranslationHostContext>;
  if (config?.thirdPartyTranslation !== undefined && typeof host.provide === 'function' && typeof host.on === 'function') {
    const thirdParty = config.thirdPartyTranslation;
    const provide = host.provide.bind(host);
    const on = host.on.bind(host);
    ctx.effect(() => {
      let disable: (() => void) | undefined;
      const sync = (): void => {
        if (!thirdParty.get()) {
          disable?.();
          disable = undefined;
        } else if (disable === undefined) {
          const lifetime = new AbortController();
          const unregister = provide('nativePlusTranslation', lifetime.signal);
          disable = () => {
            lifetime.abort(new Error('Third-party translation disabled'));
            unregister();
          };
        }
      };
      sync();
      const unsubscribe = on('loader/volatile-update', sync);
      return () => {
        unsubscribe();
        disable?.();
      };
    }, `${SETTINGS_NAMESPACE}: third-party translation`);
  }
}
