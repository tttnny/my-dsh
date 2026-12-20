export const SETTINGS_NAMESPACE = 'dsh-theme';

export const PALETTES = ['native', 'warm'] as const;

export type Palette = (typeof PALETTES)[number];

export const DEFAULT_PALETTE: Palette = 'warm';

export const FONT_PRESETS = ['native', 'claude', 'obsidian'] as const;

export type FontPreset = (typeof FONT_PRESETS)[number];

export const DEFAULT_FONT_PRESET: FontPreset = 'obsidian';

export const CHAT_ENHANCEMENT_KEYS = [
  'typography',
  'headings',
  'quotes',
  'tables',
  'codeBlocks',
  'rules',
  'images',
  'changedFiles',
  'presentedFiles',
  'bubbles',
  'questionReply',
  'processActivity',
  'cards',
] as const;

export const TOP_ENHANCEMENT_KEYS = ['headerTabs'] as const;

export const GLOBAL_ENHANCEMENT_KEYS = ['settingsNav'] as const;

export const ENHANCEMENT_KEYS = [
  ...CHAT_ENHANCEMENT_KEYS,
  ...TOP_ENHANCEMENT_KEYS,
  ...GLOBAL_ENHANCEMENT_KEYS,
] as const;

export type EnhancementKey = (typeof ENHANCEMENT_KEYS)[number];

export interface ThemeConfig {
  palette: Palette;
  fontPreset: FontPreset;
  markdown: boolean;
  typography: boolean;
  headings: boolean;
  quotes: boolean;
  tables: boolean;
  codeBlocks: boolean;
  rules: boolean;
  images: boolean;
  changedFiles: boolean;
  presentedFiles: boolean;
  bubbles: boolean;
  questionReply: boolean;
  processActivity: boolean;
  cards: boolean;
  headerTabs: boolean;
  settingsNav: boolean;
  workspaceActivity: boolean;
  hoverPreview: boolean;
}

export const DEFAULT_THEME_CONFIG: Readonly<ThemeConfig> = Object.freeze({
  palette: DEFAULT_PALETTE,
  fontPreset: DEFAULT_FONT_PRESET,
  markdown: true,
  typography: true,
  headings: true,
  quotes: true,
  tables: true,
  codeBlocks: true,
  rules: true,
  images: true,
  changedFiles: true,
  presentedFiles: true,
  bubbles: true,
  questionReply: true,
  processActivity: true,
  cards: true,
  headerTabs: true,
  settingsNav: true,
  workspaceActivity: true,
  hoverPreview: true,
});

export const BOOLEAN_CONFIG_KEYS = ['markdown', ...ENHANCEMENT_KEYS, 'workspaceActivity', 'hoverPreview'] as const;

export type BooleanConfigKey = (typeof BOOLEAN_CONFIG_KEYS)[number];

export function normalizePalette(value: unknown): Palette {
  if (value === 'native' || value === 'warm') return value;
  return DEFAULT_PALETTE;
}

export function normalizeFontPreset(value: unknown): FontPreset {
  if (value === 'native' || value === 'claude' || value === 'obsidian') return value;
  return DEFAULT_FONT_PRESET;
}

export function normalizeThemeConfig(raw: unknown): ThemeConfig {
  const source = typeof raw === 'object' && raw !== null && !Array.isArray(raw)
    ? raw as Record<string, unknown>
    : {};
  const config: ThemeConfig = { ...DEFAULT_THEME_CONFIG };
  config.palette = normalizePalette(source.palette);
  config.fontPreset = normalizeFontPreset(source.fontPreset);
  for (const key of BOOLEAN_CONFIG_KEYS) {
    if (typeof source[key] === 'boolean') config[key] = source[key] as boolean;
  }
  return config;
}