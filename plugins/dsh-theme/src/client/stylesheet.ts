import { normalizeThemeConfig, type ThemeConfig } from '../shared/config.ts';
import { CJK_UNICODE_RANGES, FONT_FAMILY, FONT_SPECS, FONTS_PATH } from '../shared/fonts.ts';
import type { FontFile, FontSpecEntry } from '../shared/fonts.ts';
import { FEATURE_ATTRIBUTES, INLINE_STROKE_ATTRIBUTE, INLINE_TINT_ATTRIBUTE, MARKDOWN_ATTRIBUTE } from './conversation/settings.ts';

const RELATIVE_FONTS = FONTS_PATH.startsWith('/') ? FONTS_PATH.slice(1) : FONTS_PATH;

export const ROOT_ATTRIBUTE = 'data-dsh-theme';

const LIGHT = `html[${ROOT_ATTRIBUTE}] body:not([data-ds-dark-theme])`;

function warmFeature(attribute: string): string {
  return `:is(
    html[${ROOT_ATTRIBUTE}][data-native-plus='on'][${attribute}] body:not([data-ds-dark-theme]) [data-chat-flow-kind='assistant-step']:not([data-chat-group-part='reasoning']),
    ${LIGHT} .dsh-np-preview[data-native-plus='on'][${attribute}]
  )`;
}

const LIGHT_MARKDOWN = `${warmFeature(MARKDOWN_ATTRIBUTE)} :is(.markdown, [class*='_markdown'])`;
const LIGHT_QUOTES = warmFeature(FEATURE_ATTRIBUTES.quotes);
const LIGHT_CODE = warmFeature(FEATURE_ATTRIBUTES.codeBlocks);
const LIGHT_INLINE = warmFeature(FEATURE_ATTRIBUTES.inlineCode);
const LIGHT_TABS = `html[${ROOT_ATTRIBUTE}][data-native-plus='on'][${FEATURE_ATTRIBUTES.headerTabs}] body:not([data-ds-dark-theme]) [data-conversation-tabs]`;
const CHANGES = `:is(
  html[${ROOT_ATTRIBUTE}][data-native-plus='on'][${FEATURE_ATTRIBUTES.changedFiles}] body:not([data-ds-dark-theme]) [data-changed-files]:where(:not(.dsh-np-preview *)),
  ${LIGHT} .dsh-np-preview[${FEATURE_ATTRIBUTES.changedFiles}] [data-changed-files]
)`;

export const WARM_THEME = `${LIGHT} {
  background-color: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);

  --dsh-warm-prose-ink: #100f0b;
  --dsh-warm-process-ink: #949087;
  --dsh-warm-inline-fill: #eeedea;
  --dsh-warm-inline-ink: #302e2a;
  --dsh-warm-code-ink: #14130f;
  --dsh-warm-bubble-ink: #14294e;
  --dsh-warm-added-ink: #0b6e38;

  --dsw-specific-sidebar-fill: #f2f0ea;
  --dsw-alias-bg-base: #faf9f6;
  --dsw-alias-bg-layer-1: #ffffff;
  --dsw-alias-bg-layer-2: #f6f4ef;
  --dsw-alias-bg-layer-3: #ffffff;
  --dsw-alias-settings-card-fill: #ffffff;
  --dsw-specific-input-major: #ffffff;
  --dsw-alias-card-fill: #f1eee8;
  --dsw-alias-card-fill-hover: #e9e5dd;
  --dsw-alias-card-tile-fill: #ffffff;

  --dsw-alias-bg-module-platform: #eae7e0;
  --dsw-alias-bg-multi-select: #eae7e0;
  --dsw-alias-bg-overlay: #e6e2da;
  --dsw-alias-bg-document-preview: #eeece6;
  --dsw-alias-bg-skeleton: rgb(42 38 32 / 5%);
  --dsw-specific-selector: #eae7e0;
  --dsw-specific-tip: #eae7e0;
  --dsw-specific-login-input: #f2f0ea;
  --dsw-specific-guide-hero: #dcd9d3;

  --dsw-alias-brand-primary: #1d4bb3;
  --dsw-alias-brand-primary-invert: #1d4bb3;
  --dsw-alias-brand-primary-new-colorprimary-new-color: #1d4bb3;
  --dsw-alias-brand-text: #1d4bb3;
  --dsw-focus-ring-color: #1d4bb3;
  --dsw-alias-link: #1d4bb3;
  --dsw-alias-state-business-primary: #1d4bb3;
  --dsw-alias-state-business-tertiary: #e8effc;
  --dsw-alias-trajectory-accent: #1d4bb3;
  --dsw-specific-sidebar-right-flash: #1d4bb3;
  --dsw-alias-bg-document-selection: rgb(29 75 179 / 26%);

  --dsw-alias-button-primary-fill: #242321;
  --dsw-alias-button-primary-hover: #383633;
  --dsw-alias-button-primary-dimmed: #e8e4dd;
  --dsw-alias-button-info-fill: #1d4bb3;
  --dsw-alias-button-info-hover: #153d99;
  --dsw-alias-button-contrast-fill: #5c5954;
  --dsw-alias-button-elevated-fill: #ffffff;
  --dsw-alias-button-floating-fill: #ffffff;
  --dsw-alias-button-floating-hover: #f1eee8;
  --dsw-alias-button-ghost-active-fill: #e8effc;
  --dsw-alias-button-ghost-active-hover: #dce6fb;
  --dsw-alias-button-ghost-active-border: rgb(29 75 179 / 45%);
  --dsw-alias-appearance-selected-fill: #e8effc;
  --dsw-alias-appearance-selected-border: #1d4bb3;
  --dsw-alias-border-selected: rgb(29 75 179 / 55%);
  --dsw-specific-sidebar-nav-item-active: #e8effc;
  --dsw-specific-sidebar-nav-item-active-accent: #dbe6fa;

  --dsw-alias-interactive-bg-hover: rgb(42 38 32 / 5.5%);
  --dsw-alias-interactive-bg-active: rgb(42 38 32 / 9.5%);
  --dsw-alias-interactive-bg-hover-solid: #e9e5dd;
  --dsw-alias-interactive-bg-hover-accent: rgb(29 75 179 / 10%);
  --dsw-alias-interactive-bg-hover-danger: rgb(179 38 30 / 8%);

  --dsw-alias-label-primary: #17150f;
  --dsw-alias-label-primary-dimmed: #2a2721;
  --dsw-alias-label-primary-bluish: #1a3f83;
  --dsw-alias-label-primary-foreground: #ffffff;
  --dsw-alias-label-primary-inverted: #ffffff;
  --dsw-alias-label-on-color: #ffffff;
  --dsw-alias-label-secondary: #403d36;
  --dsw-alias-label-tertiary: #59554d;
  --dsw-alias-label-caption: #6c675e;
  --dsw-alias-label-dimmed: #bcb6ab;
  --dsw-alias-label-document-preview: #403d36;
  --dsw-alias-label-shimmer: rgb(38 37 35 / 28%);
  --dsw-alias-label-deep-diving: color-mix(in srgb, #1d4bb3 72%, #16305e);
  --dsw-alias-label-deep-diving-shimmer: color-mix(in srgb, #1d4bb3 35%, #16305e);
  --dsw-alias-menu-icon: #45433f;

  --dsw-alias-border-l1: rgb(48 42 32 / 10%);
  --dsw-alias-border-l2: #ddd8ce;
  --dsw-alias-border-l2-darkmode-thin: rgb(42 38 32 / 10%);
  --dsw-alias-border-l3: #cfc8bb;
  --dsw-alias-border-l4: #b9b1a2;
  --dsw-alias-settings-card-stroke: rgb(42 38 32 / 11%);
  --dsw-elevation-stroke-color: rgb(42 38 32 / 11%);
  --dsw-shadow-lv1: 0 2px 4px 0 rgb(42 38 32 / 5%);
  --dsw-shadow-lv1-blur: 0 4px 12px 0 rgb(42 38 32 / 3%);
  --dsw-shadow-lv2: 0 4px 12px 0 rgb(42 38 32 / 3%), 0 2px 8px 0 rgb(42 38 32 / 5%);
  --dsw-shadow-lv3: 0 0 1px 0 rgb(42 38 32 / 18%), 0 0 4px 0 rgb(42 38 32 / 3%), 0 12px 32px 0 rgb(42 38 32 / 9%);

  --dsw-specific-bubble: #e2ebfb;
  --dsw-specific-bubble-highlight: #d6e3fa;
  --dsw-alias-markdown-code-block: #f1eee8;
  --dsw-alias-markdown-code-block-banner: #f1eee8;
  --dsw-alias-markdown-code-segment-selected: #ffffff;
  --dsw-alias-markdown-code-segment-unselected: #e9e5dd;
  --dsw-alias-markdown-placeholder: #f1f0ed;
  --dsw-alias-markdown-tag: #efebe4;
  --dsw-alias-markdown-citation: #e8effc;
  --dsw-alias-turn-trigger-bg: #f2f1ee;
  --dsw-alias-turn-trigger-bg-hover: rgb(42 38 32 / 7%);
  --dsw-linear-gradient-think: linear-gradient(180deg, #faf9f6 20.19%, rgb(250 249 246 / 0%) 100%);
  --dsw-linear-think-select: linear-gradient(180deg, #eae7e0 20.19%, rgb(234 231 224 / 0%) 100%);
  --dsw-alias-file-diff-added-bg: #e7f3e9;
  --dsw-alias-file-diff-added-gutter: #eef7ef;
  --dsw-alias-file-diff-added-marker: #1b8f48;
  --dsw-alias-file-diff-deleted-bg: #fae8e4;
  --dsw-alias-file-diff-deleted-gutter: #fcf0ed;
  --dsw-alias-file-diff-deleted-marker: #c4342d;

  --dsw-alias-state-success-primary: #0d7a41;
  --dsw-alias-state-success-secondary: #2fa05e;
  --dsw-alias-state-success-tertiary: #e8f4ec;
  --dsw-alias-state-warn-primary: #c27414;
  --dsw-alias-state-warn-secondary: #dfa040;
  --dsw-alias-state-warn-label: #b86b11;
  --dsw-alias-state-warn-tertiary: #fbf2e2;
  --dsw-alias-state-error-primary: #b3261e;
  --dsw-alias-state-error-secondary: #cf4a43;
  --dsw-alias-state-idle-primary: #c7c2b8;
  --dsw-alias-chart-messages: #1d4bb3;
  --dsw-alias-chart-system: #a7a39b;
  --dsw-alias-chart-tools: #8b74e8;

  --dsw-menu-surface-fill: rgb(253 253 251 / 88%);
  --dsw-specific-menu: var(--dsw-menu-surface-fill);
  --dsw-alias-menu-group-header-fill: rgb(246 245 242 / 95%);
  --dsw-alias-switch-thumb: #ffffff;
  --dsw-alias-tooltip-bg: #17150f;
  --dsw-alias-tooltip-label: #faf9f7;
  --dsw-alias-hovercard-bg: #17150f;
  --dsw-alias-hovercard-label-primary: #faf9f7;
  --dsw-alias-hovercard-label-secondary: #d7d4ce;
  --dsw-alias-hovercard-label-tertiary: #aba8a1;
  --dsw-alias-toast-bg: #17150f;
  --dsw-alias-toast-label: #faf9f7;
  --dsw-alias-toast-action: #84b1ff;
  --dsw-alias-scrollbar-bg-l1: #d6d1c7;
  --dsw-alias-scrollbar-bg-l2: #cbc5b9;
  --dsw-alias-scrollbar-hover-l1: #c6c0b4;
  --dsw-alias-scrollbar-hover-l2: #bdb6a8;
  --dsw-alias-bg-mask-1: rgb(30 27 23 / 24%);
  --dsw-alias-bg-mask-2: rgb(30 27 23 / 12%);
  --dsw-alias-bg-mask-drop: rgb(250 249 246 / 78%);
  --dsw-alias-illustration-background: #f2f1ee;
  --dsw-alias-illustration-surface: #e8eef8;
  --dsw-alias-illustration-backing: #c6d4ec;
  --dsw-alias-illustration-detail: #bdcce7;

  --shiki-token-constant: #8a4b12;
  --shiki-token-string: #0b6e38;
  --shiki-token-comment: #7c776e;
  --shiki-token-keyword: #9a2a56;
  --shiki-token-parameter: #a15a17;
  --shiki-token-function: #1d4bb3;
  --shiki-token-string-expression: #0b6e38;
  --shiki-token-punctuation: #59554d;
  --shiki-token-link: #1d4bb3;
  --dsw-alias-json-tree-hover: rgb(42 38 32 / 4.5%);
  --dsw-alias-json-tree-icon: #6b6862;
  --dsw-alias-json-tree-punctuation: #3a3936;
}
html[${ROOT_ATTRIBUTE}][data-platform='darwin'] body:not([data-ds-dark-theme]) {
  --dsw-specific-menu: rgb(252 252 250 / 95%);
  --dsw-specific-sidebar-glass-fill: rgb(254 253 251 / 62%);
  --dsw-specific-sidebar-glass-hover: rgb(254 253 251 / 42%);
  --dsw-specific-sidebar-tint: color-mix(in srgb, color-mix(in srgb, var(--dsw-specific-sidebar-fill) 96%, rgb(29 75 179)) 44%, transparent);
  --dsw-specific-sidebar-wash-top: rgb(29 75 179 / 6%);
  --dsw-specific-sidebar-wash-top-clear: rgb(29 75 179 / 0%);
  --dsw-specific-sidebar-wash-bottom: rgb(160 148 132 / 7%);
  --dsw-specific-sidebar-wash-bottom-clear: rgb(160 148 132 / 0%);
}
html[${ROOT_ATTRIBUTE}][data-native-plus='on'] body:not([data-ds-dark-theme]),
${LIGHT} .dsh-np-preview[data-native-plus='on'] {
  --np-panel-fill: #f1eee8;
  --np-table-head: #f1eee8;
  --np-quote-fill: #f4f2ec;
  --np-quote-bar: #1d4bb3;
  --np-inline-tint: #c6c4bf;
  --np-code-block: #f1eee8;
  --np-code-banner: #f1eee8;
  --np-hairline: rgb(29 75 179 / 28%);
  --np-rule: rgb(29 75 179 / 36%);
  --np-inline-code-glow: 0 1px 2px rgb(42 38 32 / 11%), 0 2px 6px rgb(42 38 32 / 6%);
}

${LIGHT_MARKDOWN} {
  color: var(--dsh-warm-prose-ink);
}
${LIGHT_MARKDOWN} :is(h1, h2) {
  color: #0e0d09;
  border-bottom: 1px solid var(--dsw-alias-border-l2);
  padding-bottom: 8px;
}
${LIGHT_MARKDOWN} :is(h3, h4) { color: var(--dsw-alias-label-primary); }
${LIGHT_MARKDOWN} strong { color: #090805; }
${warmFeature(FEATURE_ATTRIBUTES.tables)} :is(th, td) { color: var(--dsw-alias-label-primary); }
${warmFeature(FEATURE_ATTRIBUTES.rules)} hr { border-color: var(--dsw-alias-border-l2); }
${LIGHT_MARKDOWN} :is(a, .G5Nw3G_fileLink) {
  color: var(--dsw-alias-link);
  text-decoration: underline rgb(29 75 179 / 40%);
  text-underline-offset: 3px;
}
${LIGHT_MARKDOWN} :is(a, .G5Nw3G_fileLink):hover {
  color: #153d99;
  text-decoration-color: currentColor;
}
${warmFeature(INLINE_TINT_ATTRIBUTE)} {
  --dsh-warm-inline-fill: var(--np-inline-tint);
  --dsh-warm-inline-ink: var(--dsw-alias-label-primary);
}
${warmFeature(INLINE_STROKE_ATTRIBUTE)} { --dsh-inline-stroke: rgb(48 42 32 / 18%); }
${LIGHT_INLINE} code:not(pre code) {
  padding: 0 6px;
  background-color: var(--dsh-warm-inline-fill);
  color: var(--dsh-warm-inline-ink);
  border: 1px solid var(--dsh-inline-stroke, transparent);
}
${LIGHT_CODE} .md-code-block {
  background-color: var(--dsw-alias-markdown-code-block);
  --shiki-foreground: var(--dsh-warm-code-ink);
  color: var(--shiki-foreground);
}
${LIGHT_CODE} .md-code-block > :has(> [data-code-block-banner]) {
  background-color: var(--dsw-alias-markdown-code-block);
}
${LIGHT_CODE} .md-code-block [data-code-block-banner] {
  background-color: var(--dsw-alias-markdown-code-block-banner);
  border-bottom: none;
  color: #35322b;
}
${LIGHT_CODE} [data-code-block-banner] .Cv2Uha_infostring { color: inherit; }
${LIGHT_CODE} .md-code-block pre {
  background: transparent !important;
  color: var(--shiki-foreground) !important;
}
${LIGHT_CODE} .md-code-block pre code { background: transparent; border: 0; }

${LIGHT_QUOTES} blockquote {
  color: #2b2822;
  box-shadow: 0 0 0 1px #e0dbd2, 0 2px 10px rgb(40 32 20 / 5%);
}
${LIGHT_QUOTES} blockquote blockquote {
  background: #f8f6f2;
  box-shadow: inset 0 0 0 1px #e0dbd2;
}

${LIGHT} :is([data-chat-flow-kind='user'], [data-chat-flow-kind='steering']) .ve6bba_bubble {
  color: var(--dsh-warm-bubble-ink);
  border: 1px solid rgb(29 75 179 / 20%);
  box-shadow: 0 1px 2px rgb(24 40 80 / 6%);
}
${LIGHT} [role='switch'][aria-checked='true'] { background-color: #000000; }

${LIGHT} [data-process-activity] { font-size: var(--dsh-content-font-size-secondary, 13px); }
${LIGHT} [data-process-activity],
${LIGHT} [data-chat-flow-kind] [data-disclosure-row] {
  --dsw-alias-label-tertiary: var(--dsh-warm-process-ink);
  --dsw-alias-label-caption: var(--dsw-alias-label-tertiary);
}
${LIGHT} [data-process-activity]:is(:hover, :focus-visible),
${LIGHT} [data-chat-flow-kind] [data-disclosure-row]:is(:hover, :focus-visible) {
  --dsw-alias-label-tertiary: var(--dsw-alias-label-secondary);
}

${LIGHT} .uV2eYG_card {
  background-color: var(--dsw-specific-input-major);
  border: 1px solid #dbd5ca;
  box-shadow: 0 8px 24px rgb(40 32 20 / 8%);
}
${LIGHT} [data-shortcut-modal='settings'] nav button[aria-current='true'] {
  box-shadow: inset 0 0 0 1px var(--dsw-alias-button-ghost-active-border);
}
${LIGHT} [data-row-key][role='treeitem'][aria-selected='true'],
${LIGHT_TABS} [role='tab'][aria-selected='true'] {
  background-color: rgb(29 75 179 / 11%);
}
${LIGHT_TABS} [role='tab'][aria-selected='true'] { color: var(--dsw-alias-link); }
${LIGHT}::selection, ${LIGHT} ::selection { background: #c5d7fb; color: #0c1c3a; }
${LIGHT} :focus-visible { outline: 2px solid rgb(29 75 179 / 65%); outline-offset: 2px; }

${CHANGES} { border: 0; }
${CHANGES} .hz8-rW_title { color: var(--dsw-alias-label-primary); font-weight: 600; }
${CHANGES} :is(.hz8-rW_row, .hz8-rW_path) { color: #2b2822; }
${CHANGES} .hz8-rW_row:hover { background-color: rgb(48 42 32 / 5%); }
${CHANGES} .hz8-rW_tile { border-color: rgb(29 75 179 / 26%); color: var(--dsw-alias-link); }
${CHANGES} .hz8-rW_added { color: var(--dsh-warm-added-ink); }
${CHANGES} .hz8-rW_toggle:hover { color: var(--dsw-alias-link); }`;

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
