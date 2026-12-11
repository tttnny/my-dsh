import type { Volatile } from '@deepseek-ai/cordis';
import z from '@deepseek-ai/schemastery';

import { SWITCHES } from './client/schema.ts';

export const name = 'dsh-native-plus';

export const inject = ['settings'];

export const SETTINGS_NAMESPACE = name;

function buildShape(): Record<string, unknown> {
  const shape: Record<string, unknown> = { workspaceActivity: z.boolean().default(true).volatile() };
  for (const field of SWITCHES) shape[field.key] = z.boolean().default(field.default).volatile();
  return shape;
}

export const Config = z.object(buildShape());

interface HostContext {
  fiber: unknown;
  effect(register: () => () => void, label: string): () => void;
  on(event: 'loader/volatile-update', listener: () => void): () => void;
  provide(name: string, signal: AbortSignal): () => void;
  settings: {
    configure(presentation: { auto?: boolean }, owner?: unknown): () => void;
  };
}

export function apply(ctx: HostContext, config: { thirdPartyTranslation: Volatile<boolean> }): void {
  ctx.settings.configure({ auto: false }, ctx.fiber);
  ctx.effect(() => {
    let disable: (() => void) | undefined;
    const sync = (): void => {
      if (!config.thirdPartyTranslation.get()) {
        disable?.();
        disable = undefined;
      } else if (disable === undefined) {
        const lifetime = new AbortController();
        const unregister = ctx.provide('nativePlusTranslation', lifetime.signal);
        disable = () => {
          lifetime.abort(new Error('Third-party translation disabled'));
          unregister();
        };
      }
    };
    sync();
    const unsubscribe = ctx.on('loader/volatile-update', sync);
    return () => {
      unsubscribe();
      disable?.();
    };
  }, 'dsh-native-plus: third-party translation');
}
