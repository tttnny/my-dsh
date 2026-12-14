import {
  sanitizeTranslationFailure, translationFailureOf, type TranslationFailureDetail,
} from '../openai-failure.ts';
import type { Translate } from './locales.ts';

export interface ProbeResult {
  ok: boolean;
  value?: string;
  error?: unknown;
}

export function probeFailure(result: ProbeResult | undefined, thrown: unknown): TranslationFailureDetail | undefined {
  if (thrown !== undefined) {
    const known = translationFailureOf(thrown);
    if (known !== undefined) return known;
    const name = typeof thrown === 'object' && thrown !== null ? (thrown as { name?: unknown }).name : undefined;
    if (name === 'TimeoutError' || name === 'AbortError') return { reason: 'timeout' };
    return { reason: 'network' };
  }
  if (result === undefined) return undefined;
  if (result.ok) return { reason: 'incomplete' };
  return translationFailureOf(result.error) ?? sanitizeTranslationFailure(result.error);
}

export function translationFailureMessage(t: Translate, failure: TranslationFailureDetail | undefined): string {
  if (failure === undefined) return t('translation.failed');
  switch (failure.reason) {
    case 'http':
      return failure.status === undefined
        ? t('translation.failedInvalidResponse')
        : t('translation.failedHttp', { status: failure.status });
    case 'timeout': return t('translation.failedTimeout');
    case 'network': return t('translation.failedNetwork');
    case 'too-large': return t('translation.failedTooLarge');
    case 'invalid-json': return t('translation.failedInvalidJson');
    case 'incomplete':
      return failure.finishReason === 'length'
        ? t('translation.failedIncompleteLength')
        : t('translation.failedIncomplete');
    case 'not-configured': return t('translation.failedNotConfigured');
    default: return t('translation.failed');
  }
}
