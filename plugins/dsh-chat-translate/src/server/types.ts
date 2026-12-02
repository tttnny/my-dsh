export interface PluginConfig {
  enabled: boolean;
  aiTimeoutMs: number;
  baseUrl: string;
  model: string;
  prompt: string;
}

export interface TranslateAdapterOptions {
  maxTokens?: number;
  mode?: 'plain' | 'blocks';
}

export interface ITranslationAdapter {
  readonly id: string;
  readonly name: string;
  isAvailable(config: PluginConfig): boolean;
  translate(
    text: string,
    signal: AbortSignal,
    config: PluginConfig,
    options?: TranslateAdapterOptions
  ): Promise<string>;
}

export type TranslateFailureKind = 'channel' | 'not-configured';

export interface ReplyBlockResult {
  translated: string;
  ok: boolean;
  detail?: string;
  reason?: TranslateFailureKind;
}

export class TranslationFailure extends Error {
  readonly reason: TranslateFailureKind;

  constructor(reason: TranslateFailureKind, message: string) {
    super(message);
    this.name = 'TranslationFailure';
    this.reason = reason;
  }
}
