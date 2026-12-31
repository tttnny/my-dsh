export const SETTINGS_NAMESPACE = 'dsh-theme';

export const PALETTES = ['native', 'warm', 'green'] as const;

export type Palette = (typeof PALETTES)[number];

export const DEFAULT_PALETTE: Palette = 'warm';

export const FONT_PRESETS = ['native', 'claude'] as const;

export type FontPreset = (typeof FONT_PRESETS)[number];

export const DEFAULT_FONT_PRESET: FontPreset = 'native';

export const CHAT_ENHANCEMENT_KEYS = ['blocks', 'codeBlocks', 'bubbles', 'changedFiles'] as const;

export const BEHAVIOR_ENHANCEMENT_KEYS = ['headerTabs', 'workspaceActivity', 'hoverPreview'] as const;

export const ENHANCEMENT_KEYS = [...CHAT_ENHANCEMENT_KEYS, ...BEHAVIOR_ENHANCEMENT_KEYS] as const;

export type EnhancementKey = (typeof ENHANCEMENT_KEYS)[number];

export interface ThemeConfig {
  palette: Palette;
  fontPreset: FontPreset;
  blocks: boolean;
  codeBlocks: boolean;
  bubbles: boolean;
  changedFiles: boolean;
  headerTabs: boolean;
  workspaceActivity: boolean;
  hoverPreview: boolean;
}

export const DEFAULT_THEME_CONFIG: Readonly<ThemeConfig> = Object.freeze({
  palette: DEFAULT_PALETTE,
  fontPreset: DEFAULT_FONT_PRESET,
  blocks: true,
  codeBlocks: true,
  bubbles: true,
  changedFiles: true,
  headerTabs: true,
  workspaceActivity: true,
  hoverPreview: true,
});

export const BOOLEAN_CONFIG_KEYS = [...ENHANCEMENT_KEYS] as const satisfies readonly (keyof ThemeConfig)[];

export type BooleanConfigKey = (typeof BOOLEAN_CONFIG_KEYS)[number];

export type ThemeConfigOp = { op: 'set'; path: readonly string[]; value: unknown };

const MERGED_LEGACY_KEYS = {
  blocks: ['tables', 'images'],
  bubbles: ['questionReply'],
  changedFiles: ['presentedFiles'],
} satisfies Readonly<Partial<Record<BooleanConfigKey, readonly string[]>>>;

export function normalizePalette(value: unknown): Palette {
  if (value === 'native' || value === 'warm' || value === 'green') return value;
  return DEFAULT_PALETTE;
}

export function normalizeFontPreset(value: unknown): FontPreset {
  if (value === 'native' || value === 'claude') return value;
  return DEFAULT_FONT_PRESET;
}

function mergedFlag(source: Record<string, unknown>, key: BooleanConfigKey): boolean {
  const legacy: readonly string[] = MERGED_LEGACY_KEYS[key as keyof typeof MERGED_LEGACY_KEYS] ?? [];
  if (legacy.some((field) => source[field] === false)) return false;
  if (typeof source[key] === 'boolean') return source[key] as boolean;
  if (source.markdown === false && (CHAT_ENHANCEMENT_KEYS as readonly string[]).includes(key)) return false;
  return DEFAULT_THEME_CONFIG[key];
}

export function normalizeThemeConfig(raw: unknown): ThemeConfig {
  const source = typeof raw === 'object' && raw !== null && !Array.isArray(raw)
    ? raw as Record<string, unknown>
    : {};
  const config: ThemeConfig = { ...DEFAULT_THEME_CONFIG };
  config.palette = normalizePalette(source.palette);
  config.fontPreset = normalizeFontPreset(source.fontPreset);
  for (const key of BOOLEAN_CONFIG_KEYS) config[key] = mergedFlag(source, key);
  return config;
}

export function resetConfigOps(): readonly ThemeConfigOp[] {
  const current = Object.entries(DEFAULT_THEME_CONFIG).map(([field, value]) => ({ op: 'set' as const, path: [field], value }));
  const legacyFields = [...new Set(Object.values(MERGED_LEGACY_KEYS).flat())];
  const legacyMirrors = legacyFields.map((field) => ({
    op: 'set' as const, path: [field], value: true,
  }));
  return [...current, ...legacyMirrors];
}

export function configWriteOps(key: string, value: unknown): readonly ThemeConfigOp[] {
  const targets = [key, ...(MERGED_LEGACY_KEYS[key as keyof typeof MERGED_LEGACY_KEYS] ?? [])];
  return targets.map((field) => ({ op: 'set' as const, path: [field], value }));
}
