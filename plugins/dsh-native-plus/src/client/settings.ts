import { defaultConfig, normalizeConfig, type Config } from './schema.ts';

export const ROOT_ATTRIBUTE = 'data-native-plus';
export const ACTIVITY_ROOT_ATTRIBUTE = 'data-np-activity';
export const INLINE_TINT_ATTRIBUTE = 'data-np-inline-tint';
export const INLINE_STROKE_ATTRIBUTE = 'data-np-inline-stroke';

export const FEATURE_ATTRIBUTES: Readonly<Record<string, string>> = {
  headings: 'data-np-headings',
  quotes: 'data-np-quotes',
  tables: 'data-np-tables',
  codeBlocks: 'data-np-code',
  lists: 'data-np-lists',
  rules: 'data-np-rules',
  changedFiles: 'data-np-changed-files',
};

export const PROJECTED_ATTRIBUTES: readonly string[] = [
  ROOT_ATTRIBUTE,
  ...Object.values(FEATURE_ATTRIBUTES),
  INLINE_TINT_ATTRIBUTE,
  INLINE_STROKE_ATTRIBUTE,
  ACTIVITY_ROOT_ATTRIBUTE,
];

export interface Projection {
  attributes: Record<string, string | null>;
}

export type Settings = Config;

export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze(defaultConfig());

export function normalizeSettings(raw: Partial<Record<string, unknown>> | undefined | null): Settings {
  return normalizeConfig(raw);
}

export function projectSettings(settings: Settings, enabled = true): Projection {
  const attributes: Record<string, string | null> = {};
  attributes[ROOT_ATTRIBUTE] = enabled ? 'on' : null;
  for (const [key, attribute] of Object.entries(FEATURE_ATTRIBUTES)) {
    attributes[attribute] = enabled && settings[key] === true ? 'on' : null;
  }
  attributes[INLINE_TINT_ATTRIBUTE] = enabled && settings.inlineCode === true && settings.inlineCodeTint === true ? 'on' : null;
  attributes[INLINE_STROKE_ATTRIBUTE] = enabled && settings.inlineCode === true && settings.inlineCodeStroke === true ? 'on' : null;
  attributes[ACTIVITY_ROOT_ATTRIBUTE] = enabled && settings.workspaceActivity === true ? 'on' : null;
  return { attributes };
}

export function applyProjection(root: HTMLElement, projection: Projection): void {
  for (const [attribute, value] of Object.entries(projection.attributes)) {
    if (value === null) root.removeAttribute(attribute);
    else root.setAttribute(attribute, value);
  }
}

export function clearProjection(root: HTMLElement): void {
  applyProjection(root, projectSettings(normalizeSettings(undefined), false));
}
