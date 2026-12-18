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

export const DEFAULT_HOVER_OPEN_DELAY_MS = 80;
export const DEFAULT_HOVER_CLOSE_DELAY_MS = 220;
export const MAX_HOVER_DELAY_MS = 1000;

export function hoverDelay(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(MAX_HOVER_DELAY_MS, Math.max(0, Math.round(value)));
}

export interface SidebarConfig {
  workspaceActivity: boolean;
  hoverPreview: boolean;
  rememberCollapsed: boolean;
  hoverOpenDelayMs: number;
  hoverCloseDelayMs: number;
}

export const DEFAULT_SIDEBAR_CONFIG: Readonly<SidebarConfig> = Object.freeze({
  workspaceActivity: true,
  hoverPreview: true,
  rememberCollapsed: true,
  hoverOpenDelayMs: DEFAULT_HOVER_OPEN_DELAY_MS,
  hoverCloseDelayMs: DEFAULT_HOVER_CLOSE_DELAY_MS,
});

export function normalizeSidebarConfig(raw: unknown): SidebarConfig {
  const source = typeof raw === 'object' && raw !== null && !Array.isArray(raw)
    ? raw as Record<string, unknown>
    : {};
  return {
    workspaceActivity: source.workspaceActivity !== false,
    hoverPreview: source.hoverPreview !== false,
    rememberCollapsed: source.rememberCollapsed !== false,
    hoverOpenDelayMs: hoverDelay(source.hoverOpenDelayMs, DEFAULT_HOVER_OPEN_DELAY_MS),
    hoverCloseDelayMs: hoverDelay(source.hoverCloseDelayMs, DEFAULT_HOVER_CLOSE_DELAY_MS),
  };
}
