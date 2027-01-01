import { normalizeThemeConfig, type ThemeConfig } from '../shared/config.ts';
import { CJK_UNICODE_RANGES, FONT_FAMILY, FONT_SPECS, FONTS_PATH } from '../shared/fonts.ts';
import type { FontFile, FontSpecEntry } from '../shared/fonts.ts';

export const ROOT_ATTRIBUTE = 'data-dsh-theme';

declare const __DSH_FONT_HASHES__: Readonly<Record<string, string>>;

const RELATIVE_FONTS = FONTS_PATH.startsWith('/') ? FONTS_PATH.slice(1) : FONTS_PATH;
const MD = "div[class*='_markdown']";

function chatScope(attribute: string): string {
  return `:is(html[data-dsh-theme][data-native-plus='on'][${attribute}] [data-chat-flow-kind='assistant-step']:not([data-chat-group-part='reasoning']), .dsh-np-preview[data-native-plus='on'][${attribute}])`;
}

function mdScope(attribute: string): string {
  return `${chatScope(attribute)} ${MD}`;
}

function pageScope(attribute: string): string {
  return `html[data-dsh-theme][data-native-plus='on'][${attribute}]`;
}

const ENHANCEMENT_TOKENS = `html[data-dsh-theme] body {
  --dsh-np-code-banner-ink: var(--dsw-alias-label-secondary);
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
}`;

const CF_HEAD = ':is([data-changed-files] > :is(button, div):first-child, [data-changed-files] > span:first-child > :is(button, div))';
const CF_TILE = `${CF_HEAD} > span:first-child`;
const CF_TITLES = `${CF_HEAD} > span:nth-child(2)`;
const CF_TITLE = `${CF_TITLES} > span:first-child`;
const CF_STAT = `${CF_TITLES} > span:nth-child(2)`;
const CF_COUNTS = `${CF_STAT} > span:first-child`;

function blockRules(): string {
  const scope = mdScope('data-np-blocks');
  return [
    `${scope} div:has(> table) { border-radius: var(--dsw-radius-lg); background: var(--np-table-head); box-shadow: var(--dsw-elevation-panel); }`,
    `${scope} div.md-table-wide:has(> table) { width: fit-content; max-width: 100%; }`,
    `${scope} tbody { background: var(--dsh-np-body-fill, var(--dsw-alias-bg-layer-1)); }`,
    `${scope} thead { background: var(--np-table-head); }`,
    `${scope} :is(th, td) { color: var(--dsw-alias-label-primary); }`,
    `${scope} th { background: var(--np-table-head); }`,
    `${scope} th:first-child, ${scope} td:first-child { padding-left: 16px; }`,
    `${scope} th:last-child, ${scope} td:last-child { padding-right: 16px; }`,
    `${scope} tbody > tr:last-child > td { border-bottom: 0; }`,
    `${scope} img, .dsh-np-preview[data-np-blocks] .dsh-np-preview-image { box-shadow: var(--dsw-elevation-panel); }`,
  ].join('\n');
}

function codeRules(): string {
  const scope = mdScope('data-np-code');
  return [
    `${scope} .md-code-block { background-color: var(--np-code-block); box-shadow: var(--dsw-elevation-panel); }`,
    `${scope} .md-code-block > :has(> [data-code-block-banner]) { background-color: var(--np-code-banner); }`,
    `${scope} .md-code-block [data-code-block-banner] { background-color: var(--np-code-banner); border-bottom: var(--dsh-hairline-width, 0.5px) solid var(--np-hairline); color: var(--dsh-np-code-banner-ink); }`,
    `${scope} [data-code-block-banner] :is([data-text-interaction-exclude], [class*='_language']) { color: inherit; }`,
    `${scope} .md-code-block pre { background: transparent !important; }`,
    `${scope} .md-code-block pre code { background: transparent; border: 0; }`,
    `${scope} [data-line-numbers], ${scope} [data-line-numbers] .line::before { color: var(--dsw-alias-label-caption); }`,
  ].join('\n');
}

function fileCardGeometryRules(): string {
  const root = '.dsh-np-preview';
  return [
    `${root} [data-changed-files] { display: flex; flex-direction: column; min-width: 0; overflow: hidden; border: 0.5px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-lg); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); }`,
    `${root} ${CF_HEAD} { display: flex; align-items: center; gap: 10px; box-sizing: border-box; width: 100%; height: 60px; margin: 0; padding: 8px 10px; font: inherit; text-align: left; }`,
    `${root} ${CF_TILE} { display: grid; place-items: center; flex: none; width: 40px; height: 40px; box-sizing: border-box; border: 0.5px solid var(--dsw-alias-border-l1); border-radius: var(--dsw-radius-sm); background: var(--dsw-alias-card-tile-fill); color: var(--dsw-alias-link); }`,
    `${root} ${CF_TITLES} { display: flex; flex: 1; flex-direction: column; min-width: 0; }`,
    `${root} ${CF_TITLE} { overflow: hidden; font-size: 13px; font-weight: 500; line-height: 20px; text-overflow: ellipsis; white-space: nowrap; }`,
    `${root} ${CF_STAT} { display: inline-flex; font-size: 10px; line-height: 16px; color: var(--dsw-alias-label-tertiary); }`,
    `${root} ${CF_COUNTS} { display: inline-flex; gap: 6px; font-family: var(--ds-font-family-code); }`,
    `${root} ${CF_COUNTS} > span:first-child { color: var(--dsw-alias-state-success-primary); }`,
    `${root} ${CF_COUNTS} > span:nth-child(2) { color: var(--dsw-alias-state-error-primary); }`,
  ].join('\n');
}

function fileCardEnhancementRules(): string {
  const scope = 'html[data-dsh-theme][data-np-changed-files]';
  const cardBody = `${scope} :is([data-changed-files], [data-presented-file])`;
  return [
    `${scope} [data-changed-files] { border-color: transparent; background-color: var(--dsh-np-body-fill, var(--dsw-alias-bg-layer-1)); box-shadow: var(--dsw-elevation-panel); }`,
    `${scope} [data-presented-file] { border-color: transparent; box-shadow: var(--dsw-elevation-panel); }`,
    `${scope} ${CF_TITLE} { color: var(--dsw-alias-label-primary); }`,
    `${cardBody} :is([class*='_row'], [class*='_path']) { color: var(--dsh-np-changed-ink); }`,
    `${cardBody} [class*='_row']:hover { background-color: var(--dsh-np-changed-hover); }`,
    `${scope} ${CF_TILE} { border-color: var(--dsh-np-changed-tile-border); }`,
    `${cardBody} [class*='_added'] { color: var(--dsh-np-added-ink); }`,
    `${cardBody} [class*='_toggle']:hover { color: var(--dsw-alias-link); }`,
  ].join('\n');
}

function bubbleRules(): string {
  const scope = pageScope('data-np-bubbles');
  const flows = ":is([data-chat-flow-kind='user'], [data-chat-flow-kind='steering'], [data-submission-echo], [data-pending-steering], [data-inbox-admitting])";
  const questionBubble = `${scope} [data-question-reply] > [class*='_bubbleWidth'] > div`;
  const bubble = `${scope} ${flows} [data-message-bubble], ${questionBubble}`;
  const fitted = `${scope} ${flows} [data-message-bubble]:has(> [class*='_lines'])`;
  const questionFitted = `${questionBubble}:has(> [class*='_lines'])`;
  const fittedSurface = `${fitted}, ${questionFitted}`;
  return [
    `${bubble} { color: var(--dsh-np-bubble-ink); border: 1px solid var(--dsh-np-bubble-border); box-shadow: var(--dsh-np-bubble-shadow); }`,
    `${fittedSurface} { border: 0; border-right: 1px solid var(--dsh-np-bubble-border); box-shadow: none; }`,
    `${fitted} > [class*='_lines'], ${questionFitted} > [class*='_lines'] { box-shadow: inset 0 0 0 1px var(--dsh-np-bubble-border), var(--dsh-np-bubble-shadow); }`,
    `${scope} [data-question-reply] dl > div + div { margin-top: 10px; padding-top: 10px; border-top: 1px solid var(--dsh-np-question-divider); }`,
    `${scope} [data-question-reply] dt { color: var(--dsh-np-bubble-muted); font-size: var(--dsh-content-font-size-secondary, 13px); line-height: calc(19px + var(--dsh-content-font-delta, 0px)); }`,
    `${scope} [data-question-reply] dt > span:first-child:not(:last-child) { font-size: calc(var(--dsh-content-font-size-secondary, 13px) - 1px); font-weight: 500; letter-spacing: 0.01em; }`,
    `${scope} [data-question-reply] dd { margin-top: 6px; color: var(--dsh-np-bubble-ink); font-weight: 500; }`,
  ].join('\n');
}

function processRules(): string {
  const scope = 'html[data-dsh-theme]';
  return [
    `${scope} [data-process-activity] { --dsw-alias-label-tertiary: var(--dsh-np-process-ink); }`,
    `${scope} [data-chat-flow-kind] [data-disclosure-row] { --dsw-alias-label-tertiary: var(--dsh-np-process-ink); }`,
    `${scope} :is([data-process-activity], [data-chat-flow-kind] [data-disclosure-row]):is(:hover, :focus-visible) { --dsw-alias-label-tertiary: var(--dsw-alias-label-secondary); }`,
  ].join('\n');
}

const MARKDOWN_ENHANCEMENT_CSS = [blockRules(), codeRules(), fileCardGeometryRules(), fileCardEnhancementRules()].join('\n');

export const THEME_COLOR_CSS = `html[data-dsh-theme] body {
  --dsh-np-selected-fill: var(--dsw-alias-interactive-bg-hover-accent);
  --dsh-np-selection-fill: var(--dsw-alias-bg-document-selection);
  --dsh-np-selection-ink: var(--dsw-alias-label-primary);
}
html[data-dsh-theme] body [data-row-key][role='treeitem'][aria-selected='true'], html[data-dsh-theme][data-np-header-tabs] body [data-conversation-tabs] [role='tab'][aria-selected='true'] { background-color: var(--dsh-np-selected-fill); }
html[data-dsh-theme][data-np-header-tabs] body [data-conversation-tabs] [role='tab'][aria-selected='true'] { color: var(--dsw-alias-link); }
html[data-dsh-theme] body::selection, html[data-dsh-theme] body ::selection { background: var(--dsh-np-selection-fill); color: var(--dsh-np-selection-ink); }`;

export const ENHANCEMENT_THEME = [ENHANCEMENT_TOKENS, MARKDOWN_ENHANCEMENT_CSS, bubbleRules(), processRules()].join('\n');

const BODY = `html[${ROOT_ATTRIBUTE}] body`;
const MARKDOWN = `${BODY} [data-chat-flow-kind='assistant-step'] ${MD}`;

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
  let quote: '\"' | "'" | null = null;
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
    if (character === '\"' || character === "'") {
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
  specific: readonly string[],
  primary: string,
  cjk: string | undefined,
  generic: readonly string[],
  defaultVariable: string,
  fallback: string,
): string {
  const pluginFonts = cjk === undefined ? [`'${primary}'`] : [`'${primary}'`, `'${cjk}'`];
  const tail = generic.length > 0 ? generic : [`var(${defaultVariable}, ${fallback})`];
  return [...specific, ...pluginFonts, ...tail].join(', ');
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
      text.specific, FONT_FAMILY.sans, undefined, text.generic,
      '--dsh-font-family-text-default', 'sans-serif',
    ),
    code: composeStack(
      code.specific, FONT_FAMILY.mono, undefined, code.generic,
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
const FONT_MARKDOWN = `${FONT_BODY} [data-chat-flow-kind='assistant-step'] ${MD}`;

export const FONT_APPLICATION_CSS = `${FONT_BODY} {
  --dsw-font-family: var(--dsh-claude-font-ui);
  --ds-font-family-code: var(--dsh-claude-font-code);
  --dsw-font-mono: var(--dsh-claude-font-code);
}
${FONT_BODY} [data-composer-input] {
  font-family: var(--dsh-claude-font-ui);
}
${FONT_MARKDOWN}, ${FONT_MARKDOWN} :is(h1, h2, h3, h4, h5, h6, th, td), ${FONT_BODY} [data-phase='hero'] :is(.titleGroup, [class*='_titleGroup']) {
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

export function preloadFiles(config: Partial<ThemeConfig> | undefined): readonly FontFile[] {
  if (normalizeThemeConfig(config).fontPreset !== 'claude') return [];
  return FONT_SPECS.filter((spec) => spec.preload).map((spec) => spec.file);
}

export { BODY as BODY_SELECTOR, MARKDOWN as MARKDOWN_SELECTOR };
