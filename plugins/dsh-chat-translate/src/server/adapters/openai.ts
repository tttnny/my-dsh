import { TranslationFailure } from '../types.ts';
import type { ITranslationAdapter, PluginConfig, TranslateAdapterOptions } from '../types.ts';
import { TRANSLATE_API_KEY_REF } from '../credentials.ts';
import type { KeyReader } from '../credentials.ts';
import { BATCH_PROMPT_CLAUSE, promptFor } from '../../prompt.ts';
import { SAMPLING_TEMPERATURE, SAMPLING_TOP_P } from '../sampling.ts';


export function buildRequestPrefix(mode: 'plain' | 'blocks', text: string, prompt?: string): string {
  const base = promptFor(text, prompt);
  return mode === 'plain' ? base : `${base}\n\n${BATCH_PROMPT_CLAUSE}`;
}

export function buildUserMessage(mode: 'plain' | 'blocks', text: string, prompt?: string): string {
  return `${buildRequestPrefix(mode, text, prompt)}\n\n${text}`;
}

export class OpenAiCompatibleAdapter implements ITranslationAdapter {
  readonly id = 'openai';
  readonly name = 'OpenAI 兼容 (Chat Completions)';

  private credentials: KeyReader;

  constructor(credentials: KeyReader) {
    this.credentials = credentials;
  }

  isAvailable(config: PluginConfig): boolean {
    return Boolean(config.baseUrl?.trim() && config.model?.trim() && this.credentials.getApiKey());
  }

  async translate(
    text: string,
    signal: AbortSignal,
    config: PluginConfig,
    options?: TranslateAdapterOptions
  ): Promise<string> {
    const apiKey = this.credentials.getApiKey();
    if (!apiKey) {
      throw new TranslationFailure(
        'not-configured',
        `${TRANSLATE_API_KEY_REF} is not configured in ~/.dsh/.credentials.yaml`
      );
    }
    const baseUrl = (config.baseUrl || '').trim().replace(/\/+$/, '');
    const model = (config.model || '').trim();
    if (!baseUrl || !model) {
      throw new TranslationFailure(
        'not-configured',
        `OpenAI channel: ${!baseUrl ? 'baseUrl' : 'model'} is not configured`
      );
    }

    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: SAMPLING_TEMPERATURE,
        top_p: SAMPLING_TOP_P,
        ...(options?.maxTokens === undefined ? {} : { max_tokens: options.maxTokens }),
        messages: [
          {
            role: 'user',
            content: buildUserMessage(options?.mode ?? 'plain', text, config.prompt),
          },
        ],
      }),
      signal,
    });

    if (!response.ok) {
      let detail = '';
      try {
        const errBody = (await response.json()) as { error?: { message?: string }; message?: string };
        detail = errBody?.error?.message || errBody?.message || '';
      } catch {
      }
      throw new TranslationFailure(
        'channel',
        `OpenAI-compatible API responded with ${response.status}${detail ? `: ${detail}` : ''}`
      );
    }

    const data = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const content = data?.choices?.[0]?.message?.content;
    const translated = typeof content === 'string' ? content.trim() : '';
    if (!translated) {
      throw new Error('OpenAI-compatible API returned empty content');
    }
    return translated;
  }
}
