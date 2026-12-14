export const SETTINGS_NAMESPACE = 'dsh-claude-fonts';

export const FONT_CONFIG_KEYS = ['serif', 'sans', 'mono', 'preload'] as const;

export type FontConfigKey = (typeof FONT_CONFIG_KEYS)[number];

export interface FontConfig {
  serif: boolean;
  sans: boolean;
  mono: boolean;
  preload: boolean;
}

export const DEFAULT_FONT_CONFIG: Readonly<FontConfig> = Object.freeze({
  serif: true,
  sans: true,
  mono: true,
  preload: true,
});


export function normalizeFontConfig(raw: unknown): FontConfig {
  const source = typeof raw === 'object' && raw !== null && !Array.isArray(raw)
    ? raw as Record<string, unknown>
    : {};
  const config: FontConfig = { ...DEFAULT_FONT_CONFIG };
  for (const key of FONT_CONFIG_KEYS) {
    if (typeof source[key] === 'boolean') config[key] = source[key] as boolean;
  }
  return config;
}
