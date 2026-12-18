export interface Toggle {
  key: string;
  label: string;
  hint?: string;
  section: Section;
  default: boolean;
  master?: boolean;
}

export const SECTIONS = ['translation', 'header', 'markdown'] as const;
export type Section = (typeof SECTIONS)[number];

export const INLINE_CODE_CHILDREN: readonly string[] = ['inlineCodeTint', 'inlineCodeStroke'];

export const SWITCHES: readonly Toggle[] = [
  { key: 'headerTabs', label: 'field.headerTabs', hint: 'hint.headerTabs', section: 'header', default: true },
  { key: 'markdown', label: 'field.markdown', section: 'markdown', default: true, master: true },
  { key: 'headingList', label: 'field.headingList', section: 'markdown', default: false },
  { key: 'quotes', label: 'field.quotes', section: 'markdown', default: true },
  { key: 'tables', label: 'field.tables', section: 'markdown', default: true },
  { key: 'codeBlocks', label: 'field.codeBlocks', section: 'markdown', default: true },
  { key: 'rules', label: 'field.rules', section: 'markdown', default: true },
  { key: 'images', label: 'field.images', section: 'markdown', default: true },
  { key: 'changedFiles', label: 'field.changedFiles', section: 'markdown', default: true },
  { key: 'presentedFiles', label: 'field.presentedFiles', section: 'markdown', default: true },
  { key: 'inlineCode', label: 'field.inlineCode', section: 'markdown', default: true },
  { key: 'inlineCodeTint', label: 'field.inlineCodeTint', section: 'markdown', default: true },
  { key: 'inlineCodeStroke', label: 'field.inlineCodeStroke', section: 'markdown', default: false },
  { key: 'thirdPartyTranslation', label: 'field.thirdPartyTranslation', hint: 'hint.thirdPartyTranslation', section: 'translation', default: true },
];

export const MASTER_KEYS: Readonly<Partial<Record<Section, string>>> = Object.fromEntries(
  SWITCHES.filter((field) => field.master === true).map((field) => [field.section, field.key]),
);

export function masterOf(section: Section): Toggle | undefined {
  return SWITCHES.find((field) => field.master === true && field.section === section);
}

export type ConversationConfig = Record<string, boolean>;

export function defaultConversationConfig(): ConversationConfig {
  const out: ConversationConfig = {};
  for (const field of SWITCHES) out[field.key] = field.default;
  return out;
}

export function normalizeConversationConfig(raw: Partial<Record<string, unknown>> | undefined | null): ConversationConfig {
  const source = raw ?? {};
  const out: ConversationConfig = {};
  for (const field of SWITCHES) {
    out[field.key] = typeof source[field.key] === 'boolean' ? source[field.key] as boolean : field.default;
  }
  return out;
}
