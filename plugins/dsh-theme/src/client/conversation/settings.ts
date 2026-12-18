import {
  MASTER_KEYS, SWITCHES, defaultConversationConfig, normalizeConversationConfig,
  type ConversationConfig, type Section,
} from '../../shared/conversation-schema.ts';

export const ROOT_ATTRIBUTE = 'data-native-plus';
export const MARKDOWN_ATTRIBUTE = 'data-np-markdown';
export const INLINE_TINT_ATTRIBUTE = 'data-np-inline-tint';
export const INLINE_STROKE_ATTRIBUTE = 'data-np-inline-stroke';

export const FEATURE_ATTRIBUTES: Readonly<Record<string, string>> = {
  headerTabs: 'data-np-header-tabs',
  inlineCode: 'data-np-inline-code',
  quotes: 'data-np-quotes',
  tables: 'data-np-tables',
  codeBlocks: 'data-np-code',
  rules: 'data-np-rules',
  images: 'data-np-images',
  changedFiles: 'data-np-changed-files',
  presentedFiles: 'data-np-presented-files',
};

export const PROJECTED_ATTRIBUTES: readonly string[] = [
  ROOT_ATTRIBUTE, MARKDOWN_ATTRIBUTE,
  ...Object.values(FEATURE_ATTRIBUTES),
  INLINE_TINT_ATTRIBUTE,
  INLINE_STROKE_ATTRIBUTE,
];

const SECTION_OF: Readonly<Record<string, Section>> = Object.fromEntries(
  SWITCHES.map((field) => [field.key, field.section]),
);

export interface Projection {
  attributes: Record<string, string | null>;
}

export type ConversationSettings = ConversationConfig;

export const DEFAULT_CONVERSATION_SETTINGS: Readonly<ConversationSettings> = Object.freeze(defaultConversationConfig());

export function normalizeConversationSettings(raw: Partial<Record<string, unknown>> | undefined | null): ConversationSettings {
  return normalizeConversationConfig(raw);
}

export function sectionEnabled(settings: ConversationSettings, section: Section | undefined): boolean {
  if (section === undefined) return true;
  const master = MASTER_KEYS[section];
  return master === undefined || settings[master] === true;
}

export function projectSettings(settings: ConversationSettings, enabled = true): Projection {
  const attributes: Record<string, string | null> = {};
  attributes[ROOT_ATTRIBUTE] = enabled ? 'on' : null;
  const live = (key: string): boolean =>
    enabled && settings[key] === true && sectionEnabled(settings, SECTION_OF[key]);
  attributes[MARKDOWN_ATTRIBUTE] = live('markdown') ? 'on' : null;
  for (const [key, attribute] of Object.entries(FEATURE_ATTRIBUTES)) {
    attributes[attribute] = live(key) ? 'on' : null;
  }
  attributes[INLINE_TINT_ATTRIBUTE] = live('inlineCode') && live('inlineCodeTint') ? 'on' : null;
  attributes[INLINE_STROKE_ATTRIBUTE] = live('inlineCode') && live('inlineCodeStroke') ? 'on' : null;
  return { attributes };
}

export function applyProjection(root: HTMLElement, projection: Projection): void {
  for (const [attribute, value] of Object.entries(projection.attributes)) {
    if (value === null) root.removeAttribute(attribute);
    else root.setAttribute(attribute, value);
  }
}

export function clearProjection(root: HTMLElement): void {
  applyProjection(root, projectSettings(normalizeConversationSettings(undefined), false));
}
