import { DEFAULT_THEME_CONFIG, type ThemeConfig } from '../../shared/config.ts';

export const ROOT_ATTRIBUTE = 'data-native-plus';

export const FEATURE_ATTRIBUTES = {
  typography: 'data-np-typography',
  headings: 'data-np-headings',
  quotes: 'data-np-quotes',
  tables: 'data-np-tables',
  codeBlocks: 'data-np-code',
  rules: 'data-np-rules',
  images: 'data-np-images',
  changedFiles: 'data-np-changed-files',
  presentedFiles: 'data-np-presented-files',
  bubbles: 'data-np-bubbles',
  questionReply: 'data-np-question-reply',
  processActivity: 'data-np-process-activity',
  cards: 'data-np-cards',
  headerTabs: 'data-np-header-tabs',
  settingsNav: 'data-np-settings-nav',
} as const;

export type FeatureKey = keyof typeof FEATURE_ATTRIBUTES;

export const ENABLED_ATTRIBUTES: readonly string[] = [
  ROOT_ATTRIBUTE,
  ...Object.values(FEATURE_ATTRIBUTES),
];

export interface Projection {
  attributes: Record<string, string | null>;
}

export type EnhancementSelection = Pick<ThemeConfig, 'markdown' | FeatureKey>;

export function projectSettings(config: Partial<EnhancementSelection> | boolean = {}): Projection {
  const state = { ...DEFAULT_THEME_CONFIG, ...(typeof config === 'boolean' ? { markdown: config } : config) };
  const attributes: Record<string, string | null> = {};
  attributes[ROOT_ATTRIBUTE] = state.markdown ? 'on' : null;
  for (const key of Object.keys(FEATURE_ATTRIBUTES) as FeatureKey[]) {
    attributes[FEATURE_ATTRIBUTES[key]] = (key === 'headerTabs' || state.markdown) && state[key] ? 'on' : null;
  }
  return { attributes };
}

export function applyProjection(root: HTMLElement, projection: Projection): void {
  for (const [attribute, value] of Object.entries(projection.attributes)) {
    if (value === null) root.removeAttribute(attribute);
    else root.setAttribute(attribute, value);
  }
}

export function clearProjection(root: HTMLElement): void {
  applyProjection(root, projectSettings({ markdown: false }));
}
