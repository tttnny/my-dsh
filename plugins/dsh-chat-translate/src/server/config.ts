import type { Volatile } from '@deepseek-ai/cordis';
import type { PluginConfig } from './types.ts';
import type { CredentialsReader } from './credentials.ts';

export const AI_TIMEOUT_MIN = 500;
export const AI_TIMEOUT_MAX = 900000;

export const SETTINGS_NAMESPACE = 'dsh-chat-translate';

export const DEFAULT_CONFIG: PluginConfig = {
  enabled: true,
  aiTimeoutMs: 600000,
  baseUrl: '',
  model: '',
  prompt: '',
};

export interface ConfigSourceLike {
  get(): PluginConfig;
  watch(listener: (config: PluginConfig) => void): () => void;
}

export interface PluginConfigRefs {
  readonly enabled: Volatile<boolean>;
  readonly aiTimeoutMs: Volatile<number>;
  readonly baseUrl: Volatile<string>;
  readonly model: Volatile<string>;
  readonly prompt: Volatile<string>;
}

export function readPluginConfig(refs: PluginConfigRefs): PluginConfig {
  return {
    enabled: refs.enabled.get(),
    aiTimeoutMs: refs.aiTimeoutMs.get(),
    baseUrl: refs.baseUrl.get(),
    model: refs.model.get(),
    prompt: refs.prompt.get(),
  };
}

export function createLiveConfigSource(
  onVolatileUpdate: (listener: () => void) => () => void,
  refs: PluginConfigRefs
): ConfigSourceLike {
  return {
    get: () => readPluginConfig(refs),
    watch: (listener) => onVolatileUpdate(() => listener(readPluginConfig(refs))),
  };
}

export class ConfigManager {
  private source: ConfigSourceLike;
  private credentials: CredentialsReader;

  constructor(source: ConfigSourceLike, credentials: CredentialsReader) {
    this.source = source;
    this.credentials = credentials;
  }

  getConfig(): PluginConfig {
    return this.source.get();
  }

  describeMissing(config: PluginConfig = this.getConfig()): string {
    const missing: string[] = [];
    if (!config.baseUrl.trim()) missing.push('Base URL');
    if (!config.model.trim()) missing.push('model');
    if (!this.credentials.getApiKey()) missing.push('API key');
    if (missing.length === 0) return 'the translation channel is not configured';
    return `not configured yet: ${missing.join(', ')}`;
  }

  onConfigChange(listener: (config: PluginConfig) => void): () => void {
    return this.source.watch(listener);
  }
}
