import type { HostConnectionHandle } from '@deepseek-ai/dsh-client-connection';
import z from '@deepseek-ai/schemastery';
import {
  ConfigManager,
  createLiveConfigSource,
  DEFAULT_CONFIG,
  AI_TIMEOUT_MIN,
  AI_TIMEOUT_MAX,
  type PluginConfigRefs,
} from './server/config.ts';
import { CredentialsReader, TRANSLATE_API_KEY_REF } from './server/credentials.ts';
import { LruDiskCache } from './server/cache.ts';
import { cacheGeneration } from './server/prompt-revision.ts';
import { TranslationDispatcher } from './server/dispatcher.ts';
import { createFetchRoutes } from './server/router.ts';

export const name = 'dsh-chat-translate';

export const inject = ['settings', 'credentials'];

export const Config = z.object({
  enabled: z.boolean().default(DEFAULT_CONFIG.enabled).volatile(),
  aiTimeoutMs: z
    .number()
    .min(AI_TIMEOUT_MIN)
    .max(AI_TIMEOUT_MAX)
    .default(DEFAULT_CONFIG.aiTimeoutMs)
    .volatile(),
  baseUrl: z.string().default(DEFAULT_CONFIG.baseUrl).volatile(),
  model: z.string().default(DEFAULT_CONFIG.model).volatile(),
  prompt: z.string().default(DEFAULT_CONFIG.prompt).volatile(),
});

interface HostContext {
  connection: HostConnectionHandle;
  fiber: unknown;
  settings: {
    configure(presentation: { auto?: boolean }, owner?: unknown): () => void;
  };
  credentials: {
    resolve(ref: string): Promise<{ value: string; source?: string } | undefined>;
  };
  on(event: string, listener: (...args: any[]) => void): () => void;
  effect(factory: () => void | (() => void), label?: string): unknown;
  inject(names: string[], callback: (ctx: HostContext) => void | (() => void)): void;
}

export function apply(ctx: HostContext, config: PluginConfigRefs): void {
  const credentials = new CredentialsReader(ctx.credentials);
  const configManager = new ConfigManager(
    createLiveConfigSource((listener) => ctx.on('loader/volatile-update', listener), config),
    credentials
  );
  const cache = new LruDiskCache(1000, 'cache.json', cacheGeneration(configManager.getConfig()));
  const dispatcher = new TranslationDispatcher(configManager, cache, credentials);
  ctx.effect(() => dispatcher.watchConfig(), 'dsh-chat-translate: cache generation');
  ctx.effect(() => () => { void cache.dispose(); }, 'dsh-chat-translate: disk cache');

  ctx.inject(['settings'], (child) => {
    child.effect(
      () => child.settings.configure({ auto: false }, child.fiber),
      'dsh-chat-translate: settings page policy'
    );
  });

  const initPromise = Promise.all([credentials.init(), cache.init()]).catch((err) => {
    console.warn('[dsh-chat-translate] Initialization error:', err);
  });

  ctx.on('credentials/reference-updated', (ref: unknown) => {
    if (ref === TRANSLATE_API_KEY_REF) {
      void credentials.refresh();
    }
  });

  ctx.inject(['connection'], (connectionCtx) => {
    const disposers = createFetchRoutes(dispatcher, initPromise).map((route) =>
      connectionCtx.connection.fetch.register(route)
    );
    return () => {
      void Promise.all(disposers.map((dispose) => dispose()))
        .catch((err) => {
          console.warn('[dsh-chat-translate] Dispose translation routes error:', err);
        });
    };
  });
}
