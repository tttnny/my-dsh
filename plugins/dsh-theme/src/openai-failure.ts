export type TranslationFailureReason =
  | 'not-configured'
  | 'invalid-language'
  | 'timeout'
  | 'network'
  | 'http'
  | 'too-large'
  | 'invalid-json'
  | 'invalid-response'
  | 'incomplete';

export interface TranslationFailureDetail {
  reason: TranslationFailureReason;
  status?: number;
  finishReason?: string;
}

const REASONS: ReadonlySet<string> = new Set<TranslationFailureReason>([
  'not-configured', 'invalid-language', 'timeout', 'network', 'http',
  'too-large', 'invalid-json', 'invalid-response', 'incomplete',
]);

const FINISH_REASON_PATTERN = /^[a-z][a-z0-9_-]{0,31}$/i;

export function safeFinishReason(value: unknown): string | undefined {
  return typeof value === 'string' && FINISH_REASON_PATTERN.test(value) ? value : undefined;
}

export function sanitizeTranslationFailure(value: unknown): TranslationFailureDetail | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const record = value as Record<string, unknown>;
  if (typeof record.reason !== 'string' || !REASONS.has(record.reason)) return undefined;
  const reason = record.reason as TranslationFailureReason;
  const out: TranslationFailureDetail = { reason };
  if (reason === 'http' && typeof record.status === 'number'
    && Number.isInteger(record.status) && record.status >= 100 && record.status <= 599) {
    out.status = record.status;
  }
  if (reason === 'incomplete' && typeof record.finishReason === 'string'
    && FINISH_REASON_PATTERN.test(record.finishReason)) {
    out.finishReason = record.finishReason;
  }
  return out;
}

export class OpenAITranslationError extends Error {
  readonly failure: TranslationFailureDetail;

  constructor(failure: TranslationFailureDetail, message = 'OpenAI Chat translation request failed') {
    super(message);
    this.name = 'OpenAITranslationError';
    this.failure = failure;
  }
}


export function translationFailureOf(error: unknown): TranslationFailureDetail | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const failure = sanitizeTranslationFailure((error as { failure?: unknown }).failure);
  if (failure !== undefined) return failure;
  return sanitizeTranslationFailure((error as { details?: unknown }).details);
}
