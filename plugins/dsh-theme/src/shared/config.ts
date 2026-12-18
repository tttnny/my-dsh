export const SETTINGS_NAMESPACE = 'dsh-theme';

export const THEME_CONFIG_KEYS = ['warm', 'fonts', 'serif', 'sans', 'mono', 'preload'] as const;

export type ThemeConfigKey = (typeof THEME_CONFIG_KEYS)[number];

export interface ThemeConfig {
  warm: boolean;
  fonts: boolean;
  serif: boolean;
  sans: boolean;
  mono: boolean;
  preload: boolean;
}

export const DEFAULT_THEME_CONFIG: Readonly<ThemeConfig> = Object.freeze({
  warm: true,
  fonts: false,
  serif: true,
  sans: true,
  mono: true,
  preload: true,
});


export function normalizeThemeConfig(raw: unknown): ThemeConfig {
  const source = typeof raw === 'object' && raw !== null && !Array.isArray(raw)
    ? raw as Record<string, unknown>
    : {};
  const config: ThemeConfig = { ...DEFAULT_THEME_CONFIG };
  for (const key of THEME_CONFIG_KEYS) {
    if (typeof source[key] === 'boolean') config[key] = source[key] as boolean;
  }
  return config;
}
