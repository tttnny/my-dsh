import { normalizeThemeConfig, type ThemeConfig } from '../shared/config.ts';
import { CJK_UNICODE_RANGES, FONT_FAMILY, FONT_SPECS, FONTS_PATH } from '../shared/fonts.ts';
import type { FontFile, FontSpecEntry } from '../shared/fonts.ts';

const RELATIVE_FONTS = FONTS_PATH.startsWith('/') ? FONTS_PATH.slice(1) : FONTS_PATH;

export const ROOT_ATTRIBUTE = 'data-dsh-theme';

export const WARM_THEME = `html[${ROOT_ATTRIBUTE}] body:not([data-ds-dark-theme]) {
  --dsw-specific-sidebar-fill: #f4f3f1;
  --dsw-alias-bg-base: #f9f8f7;
  --dsw-alias-bg-layer-1: #fefefd;
  --dsw-alias-bg-layer-2: #f6f5f2;
  --dsw-alias-bg-layer-3: #fffffe;
  --dsw-alias-settings-card-fill: #fefefd;
  --dsw-specific-input-major: #fefefd;
  --dsw-alias-card-fill: #f5f4f2;
  --dsw-alias-card-fill-hover: #eeece8;
  --dsw-alias-card-tile-fill: rgb(254 254 253 / 74%);

  --dsw-alias-bg-module-platform: #efede9;
  --dsw-alias-bg-multi-select: #efede9;
  --dsw-alias-bg-overlay: #e9e7e2;
  --dsw-alias-bg-document-preview: #eeece8;
  --dsw-alias-bg-skeleton: rgb(42 38 32 / 5%);
  --dsw-specific-selector: #efede9;
  --dsw-specific-tip: #efede9;
  --dsw-specific-login-input: #f4f3f1;
  --dsw-specific-guide-hero: #dcd9d3;

  --dsw-alias-brand-primary: #3b6fde;
  --dsw-alias-brand-primary-invert: #3b6fde;
  --dsw-alias-brand-primary-new-colorprimary-new-color: #4176e6;
  --dsw-alias-brand-text: #3263d1;
  --dsw-alias-link: #3263d1;
  --dsw-alias-state-business-primary: #4176e6;
  --dsw-alias-state-business-tertiary: #e6effd;
  --dsw-alias-trajectory-accent: #4176e6;
  --dsw-specific-sidebar-right-flash: #4176e6;
  --dsw-alias-bg-document-selection: rgb(65 118 230 / 30%);

  --dsw-alias-button-primary-fill: #242321;
  --dsw-alias-button-primary-hover: #383633;
  --dsw-alias-button-primary-dimmed: #e5e2dc;
  --dsw-alias-button-info-fill: #4176e6;
  --dsw-alias-button-info-hover: #3263d1;
  --dsw-alias-button-contrast-fill: #5c5954;
  --dsw-alias-button-elevated-fill: #fefefd;
  --dsw-alias-button-floating-fill: #fefefd;
  --dsw-alias-button-floating-hover: #f2f0ec;
  --dsw-alias-button-ghost-active-fill: #e8effc;
  --dsw-alias-button-ghost-active-hover: #dde8fb;
  --dsw-alias-button-ghost-active-border: rgb(65 118 230 / 48%);
  --dsw-alias-appearance-selected-fill: #ebf2fd;
  --dsw-alias-appearance-selected-border: #4176e6;
  --dsw-alias-border-selected: rgb(65 118 230 / 55%);
  --dsw-specific-sidebar-nav-item-active: #e8effc;
  --dsw-specific-sidebar-nav-item-active-accent: #e1ebfc;

  --dsw-alias-interactive-bg-hover: rgb(42 38 32 / 5.5%);
  --dsw-alias-interactive-bg-active: rgb(42 38 32 / 9.5%);
  --dsw-alias-interactive-bg-hover-solid: #eeece8;
  --dsw-alias-interactive-bg-hover-accent: rgb(65 118 230 / 13%);
  --dsw-alias-interactive-bg-hover-danger: rgb(217 48 48 / 7%);

  --dsw-alias-label-primary: #262523;
  --dsw-alias-label-primary-dimmed: #333230;
  --dsw-alias-label-primary-bluish: #1e428a;
  --dsw-alias-label-primary-foreground: #ffffff;
  --dsw-alias-label-primary-inverted: #fefefd;
  --dsw-alias-label-on-color: #ffffff;
  --dsw-alias-label-secondary: #5d5b57;
  --dsw-alias-label-tertiary: #76736d;
  --dsw-alias-label-caption: #95918a;
  --dsw-alias-label-dimmed: #dddad4;
  --dsw-alias-label-document-preview: #5d5b57;
  --dsw-alias-label-shimmer: rgb(38 37 35 / 28%);
  --dsw-alias-label-deep-diving: color-mix(in srgb, #4176e6 72%, #1e3a6e);
  --dsw-alias-label-deep-diving-shimmer: color-mix(in srgb, #4176e6 35%, #1e3a6e);
  --dsw-alias-menu-icon: #45433f;

  --dsw-alias-border-l1: rgb(42 38 32 / 6%);
  --dsw-alias-border-l2: #e6e4e0;
  --dsw-alias-border-l2-darkmode-thin: rgb(42 38 32 / 10%);
  --dsw-alias-border-l3: rgb(42 38 32 / 14%);
  --dsw-alias-border-l4: rgb(42 38 32 / 18%);
  --dsw-alias-settings-card-stroke: rgb(42 38 32 / 11%);
  --dsw-elevation-stroke-color: rgb(42 38 32 / 11%);
  --dsw-shadow-lv1: 0 2px 4px 0 rgb(42 38 32 / 5%);
  --dsw-shadow-lv1-blur: 0 4px 12px 0 rgb(42 38 32 / 3%);
  --dsw-shadow-lv2: 0 4px 12px 0 rgb(42 38 32 / 3%), 0 2px 8px 0 rgb(42 38 32 / 5%);
  --dsw-shadow-lv3: 0 0 1px 0 rgb(42 38 32 / 18%), 0 0 4px 0 rgb(42 38 32 / 3%), 0 12px 32px 0 rgb(42 38 32 / 9%);

  --dsw-specific-bubble: #e2ecfc;
  --dsw-specific-bubble-highlight: #d2e2fb;
  --dsw-alias-markdown-code-block: #f4f2ee;
  --dsw-alias-markdown-code-block-banner: #ece9e3;
  --dsw-alias-markdown-code-segment-selected: #fefefd;
  --dsw-alias-markdown-code-segment-unselected: #ece9e3;
  --dsw-alias-markdown-inline-code: #eeece7;
  --dsw-alias-markdown-placeholder: #f1f0ed;
  --dsw-alias-markdown-tag: #efeeeb;
  --dsw-alias-markdown-citation: #e8effc;
  --dsw-alias-turn-trigger-bg: #f2f1ee;
  --dsw-alias-turn-trigger-bg-hover: rgb(42 38 32 / 7%);
  --dsw-linear-gradient-think: linear-gradient(180deg, #f9f8f7 20.19%, rgb(249 248 247 / 0%) 100%);
  --dsw-linear-think-select: linear-gradient(180deg, #efede9 20.19%, rgb(239 237 233 / 0%) 100%);
  --dsw-alias-file-diff-added-bg: #e7f3e9;
  --dsw-alias-file-diff-added-gutter: #eef7ef;
  --dsw-alias-file-diff-added-marker: #1b8f48;
  --dsw-alias-file-diff-deleted-bg: #fae8e4;
  --dsw-alias-file-diff-deleted-gutter: #fcf0ed;
  --dsw-alias-file-diff-deleted-marker: #c4342d;

  --np-panel-fill: #f2f0ec;
  --np-quote-fill: #f4f2ee;
  --np-quote-bar: #4176e6;
  --np-table-head: #f2f0ec;
  --np-inline-tint: #eeece7;
  --np-hairline: color-mix(in srgb, #4176e6 16%, #e4e1db);
  --np-rule: color-mix(in srgb, #4176e6 32%, transparent);
  --np-heading-color: color-mix(in srgb, #3263d1 82%, #262523);
  --np-list-marker: color-mix(in srgb, #3263d1 82%, #262523);
  --np-inline-code-glow: 0 1px 2px rgb(42 38 32 / 11%), 0 2px 6px rgb(42 38 32 / 6%);

  --dsw-alias-state-success-primary: #1e9e54;
  --dsw-alias-state-success-secondary: #3ec475;
  --dsw-alias-state-success-tertiary: #e6f6ec;
  --dsw-alias-state-warn-primary: #d98218;
  --dsw-alias-state-warn-secondary: #eca13c;
  --dsw-alias-state-warn-label: #b86b11;
  --dsw-alias-state-warn-tertiary: #fcf3e3;
  --dsw-alias-state-error-primary: #d93030;
  --dsw-alias-state-error-secondary: #e85d5d;
  --dsw-alias-state-idle-primary: #d0cdc7;
  --dsw-alias-chart-messages: #4176e6;
  --dsw-alias-chart-system: #a7a39b;
  --dsw-alias-chart-tools: #8b74e8;

  --dsw-menu-surface-fill: rgb(253 253 251 / 88%);
  --dsw-specific-menu: var(--dsw-menu-surface-fill);
  --dsw-alias-menu-group-header-fill: rgb(246 245 242 / 95%);
  --dsw-alias-switch-thumb: #fefefd;
  --dsw-alias-tooltip-bg: #262523;
  --dsw-alias-tooltip-label: #faf9f7;
  --dsw-alias-hovercard-bg: #262523;
  --dsw-alias-hovercard-label-primary: #faf9f7;
  --dsw-alias-hovercard-label-secondary: #d7d4ce;
  --dsw-alias-hovercard-label-tertiary: #aba8a1;
  --dsw-alias-toast-bg: #262523;
  --dsw-alias-toast-label: #faf9f7;
  --dsw-alias-toast-action: #84b1ff;
  --dsw-alias-scrollbar-bg-l1: #dfddd9;
  --dsw-alias-scrollbar-bg-l2: #d9d7d2;
  --dsw-alias-scrollbar-hover-l1: #cbc8c2;
  --dsw-alias-scrollbar-hover-l2: #c4c1ba;
  --dsw-alias-bg-mask-1: rgb(30 27 23 / 24%);
  --dsw-alias-bg-mask-2: rgb(30 27 23 / 12%);
  --dsw-alias-bg-mask-drop: rgb(249 248 247 / 78%);
  --dsw-alias-illustration-background: #f2f1ee;
  --dsw-alias-illustration-surface: #e8eef8;
  --dsw-alias-illustration-backing: #c6d4ec;
  --dsw-alias-illustration-detail: #bdcce7;

  --shiki-token-constant: #215ec2;
  --shiki-token-string: #257a3a;
  --shiki-token-comment: #7f7c76;
  --shiki-token-keyword: #be2d62;
  --shiki-token-parameter: #bd4e11;
  --shiki-token-function: #5b41c4;
  --shiki-token-string-expression: #257a3a;
  --shiki-token-punctuation: #55534e;
  --shiki-token-link: #3263d1;
  --dsw-alias-json-tree-hover: rgb(42 38 32 / 4.5%);
  --dsw-alias-json-tree-icon: #6b6862;
  --dsw-alias-json-tree-punctuation: #3a3936;
}
html[${ROOT_ATTRIBUTE}][data-platform='darwin'] body:not([data-ds-dark-theme]) {
  --dsw-specific-menu: rgb(252 252 250 / 95%);
  --dsw-specific-sidebar-glass-fill: rgb(254 253 251 / 62%);
  --dsw-specific-sidebar-glass-hover: rgb(254 253 251 / 42%);
  --dsw-specific-sidebar-tint: color-mix(in srgb, color-mix(in srgb, var(--dsw-specific-sidebar-fill) 96%, rgb(65 118 230)) 44%, transparent);
  --dsw-specific-sidebar-wash-top: rgb(65 118 230 / 6%);
  --dsw-specific-sidebar-wash-top-clear: rgb(65 118 230 / 0%);
  --dsw-specific-sidebar-wash-bottom: rgb(160 148 132 / 7%);
  --dsw-specific-sidebar-wash-bottom-clear: rgb(160 148 132 / 0%);
}
html[${ROOT_ATTRIBUTE}] body:not([data-ds-dark-theme]) [data-chat-flow-kind='user'] {
  --dsw-specific-bubble: #e2ecfc;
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
