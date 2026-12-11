import { createHash } from 'node:crypto';
import { openAIEndpoint, openAIKeyRef } from './openai-endpoint.ts';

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
  if (!config) throw new Error('OpenAI Chat translation is not configured');
  const signal = AbortSignal.any([caller, AbortSignal.timeout(timeoutMs)]);
  const languageTag = /^[a-zA-Z]{2,8}(?:-[a-zA-Z0-9]{1,8})*$/;
  if (!languageTag.test(input.sourceLanguage) || !languageTag.test(input.targetLanguage)) {
    throw new Error('Invalid translation language');
  }
  const source = input.sourceLanguage === 'auto' ? '' : ` from ${input.sourceLanguage}`;
  try {
    const response = await fetch(config.endpoint, {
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
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      throw new Error('Invalid translation response');
    }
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
          await reader.cancel();
          throw new Error('Translation response exceeds the size limit');
        }
        json += decoder.decode(value, { stream: true });
      }
      json += decoder.decode();
    } finally {
      reader.releaseLock();
    }
    const choice = JSON.parse(json)?.choices?.[0];
    const text: unknown = choice?.message?.content;
    if (choice?.finish_reason === 'length' || typeof text !== 'string' || !text.trim()) throw new Error('Missing complete translation');
    return text;
  } catch {
    caller.throwIfAborted();
    throw new Error('OpenAI Chat translation request failed');
  }
}
