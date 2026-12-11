import { CJK_UNICODE_RANGES, FONT_FAMILY, FONTS_PATH } from '../shared/fonts.ts';

const RELATIVE_FONTS = FONTS_PATH.startsWith('/') ? FONTS_PATH.slice(1) : FONTS_PATH;

function familyStack(role: 'text' | 'code', family: string, cjk: string, fallback: string): string {
  return `var(--dsh-font-family-${role}, '${family}'), '${family}', '${cjk}', var(--dsh-font-family-${role}-default, ${fallback})`;
}

const SERIF_STACK = familyStack('text', FONT_FAMILY.serif, FONT_FAMILY.cjkSerif, 'serif');
const SANS_STACK = familyStack('text', FONT_FAMILY.sans, FONT_FAMILY.cjkSans, 'sans-serif');
const MONO_STACK = familyStack('code', FONT_FAMILY.mono, FONT_FAMILY.cjkSans, 'monospace');
const CJK_RANGE = CJK_UNICODE_RANGES.join(', ');
const BODY = 'html[data-dsh-claude-fonts] body';
const MARKDOWN = `${BODY} [data-chat-flow-kind='assistant-step'] :is(.markdown, [class*='_markdown'])`;

function face(
  family: string,
  file: string,
  format: 'truetype' | 'woff2',
  weight: string,
  unicodeRange?: string,
): string {
  return [
    '@font-face {',
    `  font-family: '${family}';`,
    `  src: url('${RELATIVE_FONTS}${file}') format('${format}');`,
    `  font-weight: ${weight};`,
    '  font-style: normal;',
    '  font-display: swap;',
    ...(unicodeRange === undefined ? [] : [`  unicode-range: ${unicodeRange};`]),
    '}',
  ].join('\n');
}

export const STYLESHEET = [
  face(FONT_FAMILY.serif, 'AnthropicSerifWebText.ttf', 'truetype', '400'),
  face(FONT_FAMILY.sans, 'AnthropicSansWebText.ttf', 'truetype', '400'),
  face(FONT_FAMILY.mono, 'AnthropicMonoWeb.ttf', 'truetype', '400'),
  face(FONT_FAMILY.cjkSerif, 'NotoSerifSC-Medium.woff2', 'woff2', '400 500', CJK_RANGE),
  face(FONT_FAMILY.cjkSerif, 'NotoSerifSC-Bold.woff2', 'woff2', '600 900', CJK_RANGE),
  face(FONT_FAMILY.cjkSans, 'NotoSansSC-Regular.woff2', 'woff2', '400', CJK_RANGE),
  face(FONT_FAMILY.cjkSans, 'NotoSansSC-Medium.woff2', 'woff2', '500', CJK_RANGE),
  face(FONT_FAMILY.cjkSans, 'NotoSansSC-Bold.woff2', 'woff2', '600 900', CJK_RANGE),
  [
    `${BODY} {`,
    `  --dsh-claude-font-prose: ${SERIF_STACK};`,
    `  --dsh-claude-font-ui: ${SANS_STACK};`,
    `  --dsh-claude-font-code: ${MONO_STACK};`,
    '  --dsw-font-family: var(--dsh-claude-font-ui);',
    '  --ds-font-family-code: var(--dsh-claude-font-code);',
    '  --dsw-font-mono: var(--dsh-claude-font-code);',
    '  --dsh-font-mono: var(--dsh-claude-font-code);',
    '}',
  ].join('\n'),
  [
    `${BODY} [data-composer-input] {`,
    '  font-family: var(--dsh-claude-font-ui);',
    '}',
  ].join('\n'),
  [
    `${MARKDOWN},`,
    `${MARKDOWN} :is(h1, h2, h3, h4, h5, h6, th, td),`,
    `${BODY} [data-phase='hero'] :is(.titleGroup, [class*='_titleGroup']) {`,
    '  font-family: var(--dsh-claude-font-prose);',
    '}',
  ].join('\n'),
].join('\n\n');
