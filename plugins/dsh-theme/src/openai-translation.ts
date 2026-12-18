import { createHash } from 'node:crypto';
import { openAIEndpoint, openAIKeyRef } from './openai-endpoint.ts';
import { OpenAITranslationError, safeFinishReason } from './openai-failure.ts';

export { OpenAITranslationError, translationFailureOf } from './openai-failure.ts';
export type { TranslationFailureDetail } from './openai-failure.ts';

interface TranslationInput {
  text: string;
  sourceLanguage: string;
  targetLanguage: string;
}

export interface OpenAISettings {
  baseUrl?: string;
  model?: string;
}

interface Credentials {
  resolve(ref: string): Promise<{ value: string } | undefined>;
}

export async function openAITranslationConfig(settings: OpenAISettings = {}, credentials?: Credentials) {
  const base = settings.baseUrl?.trim() || process.env.NATIVE_PLUS_TRANSLATION_OPENAI_BASE_URL?.trim();
  const model = settings.model?.trim() || process.env.NATIVE_PLUS_TRANSLATION_OPENAI_MODEL?.trim();
  const endpoint = openAIEndpoint(base ?? '');
  if (!endpoint || !model) return undefined;
  let saved: string | undefined;
  try {
    saved = (await credentials?.resolve(openAIKeyRef(endpoint)))?.value.trim();
  } catch {
    return undefined;
  }
  if (saved) return { endpoint, model, apiKey: saved };
  const apiKey = process.env.NATIVE_PLUS_TRANSLATION_OPENAI_API_KEY?.trim();
  if (apiKey && endpoint !== openAIEndpoint(process.env.NATIVE_PLUS_TRANSLATION_OPENAI_BASE_URL ?? '')) return undefined;
  return { endpoint, model, apiKey };
}

type TranslationConfig = Awaited<ReturnType<typeof openAITranslationConfig>>;

export function openAITranslationRecipe(config: TranslationConfig): string {
  return createHash('sha256').update(JSON.stringify(['openai-chat-v2', config?.endpoint, config?.model])).digest('hex');
}

export async function translateOpenAI(
  input: TranslationInput,
  config: TranslationConfig,
  caller: AbortSignal,
  timeoutMs: number,
  maxResponseBytes: number,
): Promise<string> {
  if (!config) throw new OpenAITranslationError({ reason: 'not-configured' }, 'OpenAI Chat translation is not configured');
  const timeout = AbortSignal.timeout(timeoutMs);
  const signal = AbortSignal.any([caller, timeout]);
  const languageTag = /^[a-zA-Z]{2,8}(?:-[a-zA-Z0-9]{1,8})*$/;
  if (!languageTag.test(input.sourceLanguage) || !languageTag.test(input.targetLanguage)) {
    throw new OpenAITranslationError({ reason: 'invalid-language' }, 'Invalid translation language');
  }
  const source = input.sourceLanguage === 'auto' ? '' : ` from ${input.sourceLanguage}`;
  try {
    let response: Response;
    try {
      response = await fetch(config.endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
        },
        redirect: 'error',
        signal,
        body: JSON.stringify({
          model: config.model,
          stream: false,
          messages: [
            { role: 'system', content: `Translate the user's text${source} to ${input.targetLanguage}. Return only the translation. Preserve Markdown and code.` },
            { role: 'user', content: input.text },
          ],
        }),
      });
    } catch {
      caller.throwIfAborted();
      if (timeout.aborted) throw new OpenAITranslationError({ reason: 'timeout' });
      throw new OpenAITranslationError({ reason: 'network' });
    }
    if (!response.ok) {
      const status = Number.isInteger(response.status) && response.status >= 100 && response.status <= 599
        ? response.status : undefined;
      try { await response.body?.cancel(); } catch {  }
      throw new OpenAITranslationError(status === undefined ? { reason: 'invalid-response' } : { reason: 'http', status });
    }
    if (!response.body) throw new OpenAITranslationError({ reason: 'invalid-response' });
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let size = 0;
    let json = '';
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxResponseBytes) {
          try { await reader.cancel(); } catch {  }
          throw new OpenAITranslationError({ reason: 'too-large' });
        }
        json += decoder.decode(value, { stream: true });
      }
      json += decoder.decode();
    } catch (error) {
      if (error instanceof OpenAITranslationError) throw error;
      caller.throwIfAborted();
      if (timeout.aborted) throw new OpenAITranslationError({ reason: 'timeout' });
      throw new OpenAITranslationError({ reason: 'network' });
    } finally {
      reader.releaseLock();
    }
    let parsed: unknown;
    try { parsed = JSON.parse(json); } catch { throw new OpenAITranslationError({ reason: 'invalid-json' }); }
    const choice = (parsed as { choices?: { message?: { content?: unknown }; finish_reason?: unknown }[] } | null)?.choices?.[0];
    const text: unknown = choice?.message?.content;
    const finishReason = safeFinishReason(choice?.finish_reason);
    if (choice?.finish_reason === 'length') {
      throw new OpenAITranslationError({ reason: 'incomplete', finishReason: 'length' });
    }
    if (typeof text !== 'string' || !text.trim()) {
      throw new OpenAITranslationError({
        reason: 'incomplete',
        ...(finishReason === undefined ? {} : { finishReason }),
      });
    }
    return text;
  } catch (error) {
    caller.throwIfAborted();
    if (error instanceof OpenAITranslationError) throw error;
    if (timeout.aborted) throw new OpenAITranslationError({ reason: 'timeout' });
    throw new OpenAITranslationError({ reason: 'network' });
  }
}
