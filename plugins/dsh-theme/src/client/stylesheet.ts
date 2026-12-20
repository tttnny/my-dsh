import { normalizeThemeConfig, type ThemeConfig } from '../shared/config.ts';
import { CJK_UNICODE_RANGES, FONT_FAMILY, FONT_SPECS, FONTS_PATH } from '../shared/fonts.ts';
import type { FontFile, FontSpecEntry } from '../shared/fonts.ts';
export const ROOT_ATTRIBUTE = 'data-dsh-theme';

declare const __DSH_FONT_HASHES__: Readonly<Record<string, string>>;

const RELATIVE_FONTS = FONTS_PATH.startsWith('/') ? FONTS_PATH.slice(1) : FONTS_PATH;

const ENHANCEMENT_TOKENS = `html[data-dsh-theme][data-native-plus='on'] body:not([data-ds-dark-theme]),
html[data-dsh-theme] body:not([data-ds-dark-theme]) .dsh-np-preview[data-native-plus='on'] {
  --dsh-np-heading-ink: var(--dsw-alias-label-primary);
  --dsh-np-code-ink: var(--dsw-alias-label-primary);
  --dsh-np-code-banner-ink: var(--dsw-alias-label-secondary);
  --dsh-np-quote-ink: var(--dsw-alias-label-primary);
  --dsh-np-quote-shadow: var(--dsw-elevation-panel);
  --dsh-np-quote-nested-fill: color-mix(in srgb, var(--np-quote-fill) 70%, var(--dsw-alias-bg-base));
  --dsh-np-quote-nested-shadow: inset 0 0 0 1px var(--dsw-alias-border-l3);
  --dsh-np-changed-ink: var(--dsw-alias-label-primary);
  --dsh-np-changed-hover: var(--dsw-alias-interactive-bg-hover);
  --dsh-np-changed-tile-border: color-mix(in srgb, var(--dsw-alias-link) 26%, transparent);
  --dsh-np-added-ink: var(--dsw-alias-state-success-primary);
  --dsh-np-bubble-ink: var(--dsw-alias-label-primary);
  --dsh-np-bubble-muted: var(--dsw-alias-label-secondary);
  --dsh-np-bubble-border: var(--dsw-alias-border-l2);
  --dsh-np-bubble-shadow: var(--dsw-shadow-lv1);
  --dsh-np-question-divider: var(--dsw-alias-border-l1);
  --dsh-np-process-ink: var(--dsw-alias-label-tertiary);
  --dsh-np-card-border: var(--dsw-alias-border-l2);
  --dsh-np-card-shadow: var(--dsw-shadow-lv2);
}`;

const ENHANCEMENT_RULES = `:is(
    html[data-dsh-theme][data-native-plus='on'][data-np-headings] body:not([data-ds-dark-theme]) [data-chat-flow-kind='assistant-step']:not([data-chat-group-part='reasoning']),
    html[data-dsh-theme] body:not([data-ds-dark-theme]) .dsh-np-preview[data-native-plus='on'][data-np-headings]
  ) :is(.markdown, [class*='_markdown']) :is(h1, h2) {
  color: var(--dsh-np-heading-ink);
  border-bottom: 1px solid var(--dsw-alias-border-l2);
  padding-bottom: 8px;}
:is(
    html[data-dsh-theme][data-native-plus='on'][data-np-headings] body:not([data-ds-dark-theme]) [data-chat-flow-kind='assistant-step']:not([data-chat-group-part='reasoning']),
    html[data-dsh-theme] body:not([data-ds-dark-theme]) .dsh-np-preview[data-native-plus='on'][data-np-headings]
  ) :is(.markdown, [class*='_markdown']) :is(h3, h4) { color: var(--dsw-alias-label-primary);}
:is(
    html[data-dsh-theme][data-native-plus='on'][data-np-tables] body:not([data-ds-dark-theme]) [data-chat-flow-kind='assistant-step']:not([data-chat-group-part='reasoning']),
    html[data-dsh-theme] body:not([data-ds-dark-theme]) .dsh-np-preview[data-native-plus='on'][data-np-tables]
  ) :is(th, td) { color: var(--dsw-alias-label-primary);}
:is(
    html[data-dsh-theme][data-native-plus='on'][data-np-rules] body:not([data-ds-dark-theme]) [data-chat-flow-kind='assistant-step']:not([data-chat-group-part='reasoning']),
    html[data-dsh-theme] body:not([data-ds-dark-theme]) .dsh-np-preview[data-native-plus='on'][data-np-rules]
  ) hr { border-color: var(--dsw-alias-border-l2);}
:is(
    html[data-dsh-theme][data-native-plus='on'][data-np-code] body:not([data-ds-dark-theme]) [data-chat-flow-kind='assistant-step']:not([data-chat-group-part='reasoning']),
    html[data-dsh-theme] body:not([data-ds-dark-theme]) .dsh-np-preview[data-native-plus='on'][data-np-code]
  ) .md-code-block {
  background-color: var(--dsw-alias-markdown-code-block);
  --shiki-foreground: var(--dsh-np-code-ink);
  color: var(--shiki-foreground);}
:is(
    html[data-dsh-theme][data-native-plus='on'][data-np-code] body:not([data-ds-dark-theme]) [data-chat-flow-kind='assistant-step']:not([data-chat-group-part='reasoning']),
    html[data-dsh-theme] body:not([data-ds-dark-theme]) .dsh-np-preview[data-native-plus='on'][data-np-code]
  ) .md-code-block > :has(> [data-code-block-banner]) {
  background-color: var(--dsw-alias-markdown-code-block);}
:is(
    html[data-dsh-theme][data-native-plus='on'][data-np-code] body:not([data-ds-dark-theme]) [data-chat-flow-kind='assistant-step']:not([data-chat-group-part='reasoning']),
    html[data-dsh-theme] body:not([data-ds-dark-theme]) .dsh-np-preview[data-native-plus='on'][data-np-code]
  ) .md-code-block [data-code-block-banner] {
  background-color: var(--dsw-alias-markdown-code-block-banner);
  border-bottom: none;
  color: var(--dsh-np-code-banner-ink);}
:is(
    html[data-dsh-theme][data-native-plus='on'][data-np-code] body:not([data-ds-dark-theme]) [data-chat-flow-kind='assistant-step']:not([data-chat-group-part='reasoning']),
    html[data-dsh-theme] body:not([data-ds-dark-theme]) .dsh-np-preview[data-native-plus='on'][data-np-code]
  ) [data-code-block-banner] .Cv2Uha_infostring { color: inherit;}
:is(
    html[data-dsh-theme][data-native-plus='on'][data-np-code] body:not([data-ds-dark-theme]) [data-chat-flow-kind='assistant-step']:not([data-chat-group-part='reasoning']),
    html[data-dsh-theme] body:not([data-ds-dark-theme]) .dsh-np-preview[data-native-plus='on'][data-np-code]
  ) .md-code-block pre {
  background: transparent !important;
  color: var(--shiki-foreground) !important;}
:is(
    html[data-dsh-theme][data-native-plus='on'][data-np-code] body:not([data-ds-dark-theme]) [data-chat-flow-kind='assistant-step']:not([data-chat-group-part='reasoning']),
    html[data-dsh-theme] body:not([data-ds-dark-theme]) .dsh-np-preview[data-native-plus='on'][data-np-code]
  ) .md-code-block pre code { background: transparent; border: 0;}
:is(
    html[data-dsh-theme][data-native-plus='on'][data-np-quotes] body:not([data-ds-dark-theme]) [data-chat-flow-kind='assistant-step']:not([data-chat-group-part='reasoning']),
    html[data-dsh-theme] body:not([data-ds-dark-theme]) .dsh-np-preview[data-native-plus='on'][data-np-quotes]
  ) blockquote {
  color: var(--dsh-np-quote-ink);
  box-shadow: var(--dsh-np-quote-shadow);}
:is(
    html[data-dsh-theme][data-native-plus='on'][data-np-quotes] body:not([data-ds-dark-theme]) [data-chat-flow-kind='assistant-step']:not([data-chat-group-part='reasoning']),
    html[data-dsh-theme] body:not([data-ds-dark-theme]) .dsh-np-preview[data-native-plus='on'][data-np-quotes]
  ) blockquote blockquote {
  background: var(--dsh-np-quote-nested-fill);
  box-shadow: var(--dsh-np-quote-nested-shadow);}
:is(
  html[data-dsh-theme][data-native-plus='on'][data-np-changed-files] body:not([data-ds-dark-theme]) [data-changed-files]:where(:not(.dsh-np-preview *)),
  html[data-dsh-theme] body:not([data-ds-dark-theme]) .dsh-np-preview[data-np-changed-files] [data-changed-files]
) { border: 0; background-color: var(--dsh-np-body-fill, var(--dsw-alias-bg-layer-1));}
:is(
  html[data-dsh-theme][data-native-plus='on'][data-np-changed-files] body:not([data-ds-dark-theme]) [data-changed-files]:where(:not(.dsh-np-preview *)),
  html[data-dsh-theme] body:not([data-ds-dark-theme]) .dsh-np-preview[data-np-changed-files] [data-changed-files]
) .hz8-rW_title { color: var(--dsw-alias-label-primary); font-weight: 600;}
:is(
  html[data-dsh-theme][data-native-plus='on'][data-np-changed-files] body:not([data-ds-dark-theme]) [data-changed-files]:where(:not(.dsh-np-preview *)),
  html[data-dsh-theme] body:not([data-ds-dark-theme]) .dsh-np-preview[data-np-changed-files] [data-changed-files]
) :is(.hz8-rW_row, .hz8-rW_path) { color: var(--dsh-np-changed-ink);}
:is(
  html[data-dsh-theme][data-native-plus='on'][data-np-changed-files] body:not([data-ds-dark-theme]) [data-changed-files]:where(:not(.dsh-np-preview *)),
  html[data-dsh-theme] body:not([data-ds-dark-theme]) .dsh-np-preview[data-np-changed-files] [data-changed-files]
) .hz8-rW_row:hover { background-color: var(--dsh-np-changed-hover);}
:is(
  html[data-dsh-theme][data-native-plus='on'][data-np-changed-files] body:not([data-ds-dark-theme]) [data-changed-files]:where(:not(.dsh-np-preview *)),
  html[data-dsh-theme] body:not([data-ds-dark-theme]) .dsh-np-preview[data-np-changed-files] [data-changed-files]
) .hz8-rW_tile { border-color: var(--dsh-np-changed-tile-border); color: var(--dsw-alias-link);}
:is(
  html[data-dsh-theme][data-native-plus='on'][data-np-changed-files] body:not([data-ds-dark-theme]) [data-changed-files]:where(:not(.dsh-np-preview *)),
  html[data-dsh-theme] body:not([data-ds-dark-theme]) .dsh-np-preview[data-np-changed-files] [data-changed-files]
) .hz8-rW_added { color: var(--dsh-np-added-ink);}
:is(
  html[data-dsh-theme][data-native-plus='on'][data-np-changed-files] body:not([data-ds-dark-theme]) [data-changed-files]:where(:not(.dsh-np-preview *)),
  html[data-dsh-theme] body:not([data-ds-dark-theme]) .dsh-np-preview[data-np-changed-files] [data-changed-files]
) .hz8-rW_toggle:hover { color: var(--dsw-alias-link);}`;

const ENHANCEMENT_SURFACE_RULES = `html[data-dsh-theme][data-native-plus='on'][data-np-bubbles] body:not([data-ds-dark-theme]) :is([data-chat-flow-kind='user'], [data-chat-flow-kind='steering'], [data-chat-flow-kind='question-reply']) .ve6bba_bubble {
  color: var(--dsh-np-bubble-ink);
  border: 1px solid var(--dsh-np-bubble-border);
  box-shadow: var(--dsh-np-bubble-shadow);}
html[data-dsh-theme][data-native-plus='on'][data-np-question-reply] body:not([data-ds-dark-theme]) [data-question-reply] dl > div + div {
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid var(--dsh-np-question-divider);}
html[data-dsh-theme][data-native-plus='on'][data-np-question-reply] body:not([data-ds-dark-theme]) [data-question-reply] dt {
  color: var(--dsh-np-bubble-muted);
  font-size: var(--dsh-content-font-size-secondary, 13px);
  line-height: calc(19px + var(--dsh-content-font-delta, 0px));}
html[data-dsh-theme][data-native-plus='on'][data-np-question-reply] body:not([data-ds-dark-theme]) [data-question-reply] dt > span:first-child:not(:last-child) {
  font-size: calc(var(--dsh-content-font-size-secondary, 13px) - 1px);
  font-weight: 500;
  letter-spacing: 0.01em;}
html[data-dsh-theme][data-native-plus='on'][data-np-question-reply] body:not([data-ds-dark-theme]) [data-question-reply] dd {
  margin-top: 6px;
  color: var(--dsh-np-bubble-ink);
  font-weight: 500;}
html[data-dsh-theme] [role='switch'][aria-checked='true'] { background-color: #000000;}
html[data-dsh-theme][data-native-plus='on'][data-np-process-activity] body:not([data-ds-dark-theme]) [data-process-activity] { font-size: var(--dsh-content-font-size-secondary, 13px);}
html[data-dsh-theme][data-native-plus='on'][data-np-process-activity] body:not([data-ds-dark-theme]) [data-process-activity],
html[data-dsh-theme][data-native-plus='on'][data-np-process-activity] body:not([data-ds-dark-theme]) [data-chat-flow-kind] [data-disclosure-row] {
  --dsw-alias-label-tertiary: var(--dsh-np-process-ink);
  --dsw-alias-label-caption: var(--dsw-alias-label-tertiary);}
html[data-dsh-theme][data-native-plus='on'][data-np-process-activity] body:not([data-ds-dark-theme]) [data-process-activity]:is(:hover, :focus-visible),
html[data-dsh-theme][data-native-plus='on'][data-np-process-activity] body:not([data-ds-dark-theme]) [data-chat-flow-kind] [data-disclosure-row]:is(:hover, :focus-visible) {
  --dsw-alias-label-tertiary: var(--dsw-alias-label-secondary);}
html[data-dsh-theme][data-native-plus='on'][data-np-cards] body:not([data-ds-dark-theme]) .uV2eYG_card {
  background-color: var(--dsw-specific-input-major);
  border: 1px solid var(--dsh-np-card-border);
  box-shadow: var(--dsh-np-card-shadow);}
html[data-dsh-theme][data-native-plus='on'][data-np-settings-nav] body:not([data-ds-dark-theme]) [data-shortcut-modal='settings'] nav button[aria-current='true'] {
  box-shadow: inset 0 0 0 1px var(--dsw-alias-button-ghost-active-border);}`;

export const THEME_COLOR_CSS = `html[data-dsh-theme] body:not([data-ds-dark-theme]) {
  --dsh-np-selected-fill: var(--dsw-alias-interactive-bg-hover-accent);
  --dsh-np-selection-fill: var(--dsw-alias-bg-document-selection);
  --dsh-np-selection-ink: var(--dsw-alias-label-primary);
}
html[data-dsh-theme] body:not([data-ds-dark-theme]) [data-row-key][role='treeitem'][aria-selected='true'],
html[data-dsh-theme][data-np-header-tabs] body:not([data-ds-dark-theme]) [data-conversation-tabs] [role='tab'][aria-selected='true'] {
  background-color: var(--dsh-np-selected-fill);}
html[data-dsh-theme][data-np-header-tabs] body:not([data-ds-dark-theme]) [data-conversation-tabs] [role='tab'][aria-selected='true'] { color: var(--dsw-alias-link);}
html[data-dsh-theme] body:not([data-ds-dark-theme])::selection, html[data-dsh-theme] body:not([data-ds-dark-theme]) ::selection { background: var(--dsh-np-selection-fill); color: var(--dsh-np-selection-ink);}`;

export const ENHANCEMENT_THEME = `${ENHANCEMENT_TOKENS}\n${ENHANCEMENT_RULES}\n${ENHANCEMENT_SURFACE_RULES}`;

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

export function fontUrl(file: string): string {
  const hash = typeof __DSH_FONT_HASHES__ === 'undefined' ? undefined : __DSH_FONT_HASHES__[file];
  return `${RELATIVE_FONTS}${file}${hash === undefined ? '' : `?v=${hash}`}`;
}

function face(spec: FontSpecEntry): string {
  return [
    '@font-face {',
    `  font-family: '${spec.family}';`,
    `  src: url('${fontUrl(spec.file)}') format('${spec.format}');`,
    `  font-weight: ${spec.cssWeight};`,
    '  font-style: normal;',
    '  font-display: swap;',
    ...(spec.cjk ? [`  unicode-range: ${CJK_RANGE};`] : []),
    '}',
  ].join('\n');
}

export const FONT_FACE_CSS = FONT_SPECS.map(face).join('\n\n');

export const FONT_ATTRIBUTE = 'data-dsh-fonts';

const FONT_BODY = `html[${ROOT_ATTRIBUTE}][${FONT_ATTRIBUTE}='on'] body`;
const FONT_MARKDOWN = `${FONT_BODY} [data-chat-flow-kind='assistant-step'] :is(.markdown, [class*='_markdown'])`;

export const FONT_APPLICATION_CSS = `${FONT_BODY} {
  --dsw-font-family: var(--dsh-claude-font-ui);
  --ds-font-family-code: var(--dsh-claude-font-code);
  --dsw-font-mono: var(--dsh-claude-font-code);
}
${FONT_BODY} [data-composer-input] {
  font-family: var(--dsh-claude-font-ui);
}
${FONT_MARKDOWN},
${FONT_MARKDOWN} :is(h1, h2, h3, h4, h5, h6, th, td),
${FONT_BODY} [data-phase='hero'] :is(.titleGroup, [class*='_titleGroup']) {
  font-family: var(--dsh-claude-font-prose);
}`;

export interface FontTokenPair { readonly light: string; readonly dark: string }

export type FontTokenOverrides = Record<string, FontTokenPair>;

export function fontTokenOverrides(lists: Partial<UserFontLists> = {}): FontTokenOverrides {
  const stacks = resolveFontStacks(lists);
  const pair = (value: string): FontTokenPair => ({ light: value, dark: value });
  return {
    '--dsh-claude-font-prose': pair(stacks.prose),
    '--dsh-claude-font-ui': pair(stacks.ui),
    '--dsh-claude-font-code': pair(stacks.code),
  };
}

export const OBSIDIAN_FONT_STACKS: FontStacks = Object.freeze({
  prose: 'ui-sans-serif, -apple-system, BlinkMacSystemFont, system-ui, "Segoe UI", "Google Sans Flex", Roboto, "Inter Variable", "Inter", "Apple Color Emoji", "Segoe UI Emoji", "Segoe UI Symbol", sans-serif',
  ui: 'ui-sans-serif, -apple-system, BlinkMacSystemFont, system-ui, "Segoe UI", "Google Sans Flex", Roboto, "Inter Variable", "Inter", "Apple Color Emoji", "Segoe UI Emoji", "Segoe UI Symbol", sans-serif',
  code: 'ui-monospace, SFMono-Regular, "Cascadia Mono", "Roboto Mono", "DejaVu Sans Mono", "Liberation Mono", Menlo, Monaco, "Consolas", "Source Code Pro", monospace',
});

export function obsidianFontTokenOverrides(): FontTokenOverrides {
  const pair = (value: string): FontTokenPair => ({ light: value, dark: value });
  return {
    '--dsh-claude-font-prose': pair(OBSIDIAN_FONT_STACKS.prose),
    '--dsh-claude-font-ui': pair(OBSIDIAN_FONT_STACKS.ui),
    '--dsh-claude-font-code': pair(OBSIDIAN_FONT_STACKS.code),
  };
}

export function preloadFiles(config: Partial<ThemeConfig> | undefined): readonly FontFile[] {
  if (normalizeThemeConfig(config).fontPreset !== 'claude') return [];
  return FONT_SPECS.filter((spec) => spec.preload).map((spec) => spec.file);
}

export { BODY as BODY_SELECTOR, MARKDOWN as MARKDOWN_SELECTOR };
