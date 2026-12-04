export interface Toggle {
  key: string;
  label: string;
  hint?: string;
  default: boolean;
}

export const INLINE_CODE_CHILDREN: readonly string[] = ['inlineCodeTint', 'inlineCodeStroke'];

export const SWITCHES: readonly Toggle[] = [
  { key: 'headings', label: 'field.headings', default: true },
  { key: 'quotes', label: 'field.quotes', default: true },
  { key: 'tables', label: 'field.tables', default: true },
  { key: 'codeBlocks', label: 'field.codeBlocks', default: true },
  { key: 'lists', label: 'field.lists', default: true },
  { key: 'rules', label: 'field.rules', default: true },
  { key: 'changedFiles', label: 'field.changedFiles', default: true },
  { key: 'inlineCode', label: 'field.inlineCode', hint: 'hint.inlineCode', default: true },
  { key: 'inlineCodeTint', label: 'field.inlineCodeTint', default: true },
  { key: 'inlineCodeStroke', label: 'field.inlineCodeStroke', default: false },
  { key: 'workspaceActivity', label: 'field.workspaceActivity', hint: 'hint.workspaceActivity', default: true },
];

export type Config = Record<string, boolean>;

export function defaultConfig(): Config {
  const out: Config = {};
  for (const field of SWITCHES) out[field.key] = field.default;
  return out;
}

export function normalizeConfig(raw: Partial<Record<string, unknown>> | undefined | null): Config {
  const source = raw ?? {};
  const out: Config = {};
  for (const field of SWITCHES) {
    out[field.key] = typeof source[field.key] === 'boolean' ? source[field.key] as boolean : field.default;
  }
  return out;
}
