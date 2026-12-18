import { normalizeThemeConfig, type ThemeConfig } from '../shared/config.ts';
import { CJK_UNICODE_RANGES, FONT_FAMILY, FONT_SPECS, FONTS_PATH } from '../shared/fonts.ts';
import type { FontFile, FontSpecEntry } from '../shared/fonts.ts';

const RELATIVE_FONTS = FONTS_PATH.startsWith('/') ? FONTS_PATH.slice(1) : FONTS_PATH;

export const ROOT_ATTRIBUTE = 'data-dsh-theme';

export const WARM_THEME = `html[${ROOT_ATTRIBUTE}] body:not([data-ds-dark-theme]) {
  --dsw-alias-bg-base: #f9f8f7;
  --dsw-specific-sidebar-fill: #f9f8f7;
  --dsw-specific-input-major: #fefefc;
  --dsw-alias-bg-layer-1: #fefefc;
  --dsw-alias-bg-layer-2: #fefefc;
  --dsw-alias-settings-card-fill: #fefefc;
  --dsw-alias-label-primary: #2c2c2b;
  --dsw-alias-label-secondary: #605f5d;
  --dsw-alias-border-l1: rgb(0 0 0 / 6%);
  --dsw-alias-border-l2: #e6e5e3;
  --dsw-alias-interactive-bg-hover: rgb(43 28 0 / 5%);
  --dsw-alias-interactive-bg-active: rgb(43 28 0 / 7%);
}
html[${ROOT_ATTRIBUTE}] body:not([data-ds-dark-theme]) [data-chat-flow-kind='user'] {
  --dsw-specific-bubble: #dce7f8;
}`;

const BODY = `html[${ROOT_ATTRIBUTE}] body`;
const MARKDOWN = `${BODY} [data-chat-flow-kind='assistant-step'] :is(.markdown, [class*='_markdown'])`;

const CJK_RANGE = CJK_UNICODE_RANGES.join(', ');


const GENERIC_FAMILIES = new Set([
  'serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-serif', 'ui-sans-serif',
  'ui-monospace', 'ui-rounded', 'emoji', 'math', 'fangsong', '-apple-system', 'blinkmacsystemfont',
]);

export interface UserFontLists {
  readonly text: string;
  readonly code: string;
}

export interface FontStacks {
  readonly prose: string;
  readonly ui: string;
  readonly code: string;
}


function splitFontTokens(value: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let escaped = false;
  for (const character of value) {
    if (escaped) {
      current += character;
      escaped = false;
      continue;
    }
    if (character === '\\') {
      current += character;
      escaped = true;
      continue;
    }
    if (quote !== null) {
      current += character;
      if (character === quote) quote = null;
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      current += character;
      continue;
    }
    if (character === ',') {
      tokens.push(current);
      current = '';
      continue;
    }
    current += character;
  }
  tokens.push(current);
  return tokens;
}

interface ParsedFontList {
  readonly specific: string[];
  readonly generic: string[];
}


export function parseFontList(value: string | undefined): ParsedFontList {
  const specific: string[] = [];
  const generic: string[] = [];
  const seen = new Set<string>();
  if (typeof value !== 'string') return { specific, generic };
  for (const raw of splitFontTokens(value)) {
    const clean = raw.replace(/["'\\<>\u0000-\u001f\u007f]/gu, '').replace(/\s+/gu, ' ').trim();
    if (clean === '') continue;
    const lower = clean.toLowerCase();
    const key = `${GENERIC_FAMILIES.has(lower) ? 'g' : 'f'}:${lower}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (GENERIC_FAMILIES.has(lower)) generic.push(clean);
    else specific.push(`'${clean}'`);
  }
  return { specific, generic };
}

function composeStack(
  specific: string[],
  primary: string,
  cjk: string,
  generic: string[],
  defaultVariable: string,
  fallback: string,
): string {
  const tail = generic.length > 0 ? generic : [`var(${defaultVariable}, ${fallback})`];
  return [...specific, `'${primary}'`, `'${cjk}'`, ...tail].join(', ');
}

export function resolveFontStacks(lists: Partial<UserFontLists> | undefined = {}): FontStacks {
  const text = parseFontList(lists.text ?? '');
  const code = parseFontList(lists.code ?? '');
  return {
    prose: composeStack(
      text.specific, FONT_FAMILY.serif, FONT_FAMILY.cjkSerif, text.generic,
      '--dsh-font-family-text-default', 'serif',
    ),
    ui: composeStack(
      text.specific, FONT_FAMILY.sans, FONT_FAMILY.cjkSans, text.generic,
      '--dsh-font-family-text-default', 'sans-serif',
    ),
    code: composeStack(
      code.specific, FONT_FAMILY.mono, FONT_FAMILY.cjkSans, code.generic,
      '--dsh-font-family-code-default', 'monospace',
    ),
  };
}

function face(spec: FontSpecEntry): string {
  return [
    '@font-face {',
    `  font-family: '${spec.family}';`,
    `  src: url('${RELATIVE_FONTS}${spec.file}') format('${spec.format}');`,
    `  font-weight: ${spec.cssWeight};`,
    '  font-style: normal;',
    '  font-display: swap;',
    ...(spec.cjk ? [`  unicode-range: ${CJK_RANGE};`] : []),
    '}',
  ].join('\n');
}

function isRoleEnabled(config: ThemeConfig, spec: FontSpecEntry): boolean {
  return spec.roles.some((role) => config[role]);
}

export function preloadFiles(config: Partial<ThemeConfig> | undefined): readonly FontFile[] {
  const normalized = normalizeThemeConfig(config);
  if (!normalized.preload) return [];
  return FONT_SPECS.filter((spec) => spec.preload && isRoleEnabled(normalized, spec)).map((spec) => spec.file);
}

export function buildStylesheet(
  config: Partial<ThemeConfig> | undefined,
  userFonts: Partial<UserFontLists> = {},
): string {
  const normalized = normalizeThemeConfig(config);
  const stacks = resolveFontStacks(userFonts);
  const blocks: string[] = [];

  for (const spec of FONT_SPECS) {
    if (isRoleEnabled(normalized, spec)) blocks.push(face(spec));
  }

  const variables: string[] = [];
  if (normalized.serif) variables.push(`  --dsh-claude-font-prose: ${stacks.prose};`);
  if (normalized.sans) variables.push(`  --dsh-claude-font-ui: ${stacks.ui};`);
  if (normalized.mono) variables.push(`  --dsh-claude-font-code: ${stacks.code};`);
  if (normalized.sans) variables.push('  --dsw-font-family: var(--dsh-claude-font-ui);');
  if (normalized.mono) {
    variables.push('  --ds-font-family-code: var(--dsh-claude-font-code);');
    variables.push('  --dsw-font-mono: var(--dsh-claude-font-code);');
  }
  if (variables.length > 0) {
    blocks.push([
      `${BODY} {`,
      ...variables,
      '}',
    ].join('\n'));
  }

  if (normalized.sans) {
    blocks.push([
      `${BODY} [data-composer-input] {`,
      '  font-family: var(--dsh-claude-font-ui);',
      '}',
    ].join('\n'));
  }

  if (normalized.serif) {
    blocks.push([
      `${MARKDOWN},`,
      `${MARKDOWN} :is(h1, h2, h3, h4, h5, h6, th, td),`,
      `${BODY} [data-phase='hero'] :is(.titleGroup, [class*='_titleGroup']) {`,
      '  font-family: var(--dsh-claude-font-prose);',
      '}',
    ].join('\n'));
  }

  return blocks.join('\n\n');
}

export { BODY as BODY_SELECTOR, MARKDOWN as MARKDOWN_SELECTOR };
