import { DEFAULT_THEME_CONFIG, type ThemeConfig } from '../../shared/config.ts';

export const ROOT_ATTRIBUTE = 'data-native-plus';

export const FEATURE_ATTRIBUTES = {
  blocks: 'data-np-blocks',
  codeBlocks: 'data-np-code',
  bubbles: 'data-np-bubbles',
  changedFiles: 'data-np-changed-files',
  headerTabs: 'data-np-header-tabs',
} as const;

export type FeatureKey = keyof typeof FEATURE_ATTRIBUTES;

export const ENABLED_ATTRIBUTES: readonly string[] = [
  ROOT_ATTRIBUTE,
  ...Object.values(FEATURE_ATTRIBUTES),
];

export interface Projection {
  attributes: Record<string, string | null>;
}

export type EnhancementSelection = Pick<ThemeConfig, FeatureKey>;

export function projectSettings(config: Partial<EnhancementSelection> = {}): Projection {
  const state = { ...DEFAULT_THEME_CONFIG, ...config };
  const attributes: Record<string, string | null> = { [ROOT_ATTRIBUTE]: 'on' };
  for (const key of Object.keys(FEATURE_ATTRIBUTES) as FeatureKey[]) {
    attributes[FEATURE_ATTRIBUTES[key]] = state[key] ? 'on' : null;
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
  for (const attribute of ENABLED_ATTRIBUTES) root.removeAttribute(attribute);
}
