export const SETTINGS_NAMESPACE = 'dsh-cot-translation';

export interface CotTranslationConfig {
  thirdPartyTranslation: boolean;
}

export const DEFAULT_COT_TRANSLATION_CONFIG: Readonly<CotTranslationConfig> = Object.freeze({
  thirdPartyTranslation: true,
});

export function normalizeCotTranslationConfig(raw: unknown): CotTranslationConfig {
  const source = typeof raw === 'object' && raw !== null && !Array.isArray(raw)
    ? raw as Record<string, unknown>
    : {};
  return { thirdPartyTranslation: source.thirdPartyTranslation !== false };
}
