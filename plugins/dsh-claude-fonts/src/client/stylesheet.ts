import { FONT_FAMILY, FONTS_PATH } from '../shared/fonts.ts';

const RELATIVE_FONTS = FONTS_PATH.startsWith('/') ? FONTS_PATH.slice(1) : FONTS_PATH;

const SERIF_STACK = [
  `'${FONT_FAMILY.serif}'`,
  `'${FONT_FAMILY.cjkSerif}'`,
  "'Noto Serif CJK SC'",
  "'Source Han Serif SC'",
  "'Songti SC'",
  "'STSong'",
  "'SimSun'",
  'serif',
].join(', ');

const SANS_STACK = [
  `'${FONT_FAMILY.sans}'`,
  `'${FONT_FAMILY.cjkSans}'`,
  '-apple-system',
  'BlinkMacSystemFont',
  "'Segoe UI'",
  "'PingFang SC'",
  "'Hiragino Sans GB'",
  "'Microsoft YaHei'",
  "'Source Han Sans SC'",
  "'Helvetica Neue'",
  'Helvetica',
  'Arial',
  'sans-serif',
].join(', ');

const MONO_STACK = [
  `'${FONT_FAMILY.mono}'`,
  `'${FONT_FAMILY.cjkSans}'`,
  'ui-monospace',
  "'SF Mono'",
  "'JetBrains Mono'",
  "'Fira Code'",
  'Consolas',
  "'Liberation Mono'",
  'Menlo',
  'Courier',
  "'PingFang SC'",
  "'Microsoft YaHei'",
  'monospace',
].join(', ');

const CJK_RANGE = [
  'U+2E80-2EFF',
  'U+3000-303F',
  'U+31C0-31EF',
  'U+3400-4DBF',
  'U+4E00-9FFF',
  'U+F900-FAFF',
  'U+FE10-FE1F',
  'U+FE30-FE4F',
  'U+FF00-FFEF',
].join(', ');

function face(family: string, file: string, format: 'truetype' | 'woff2', unicodeRange?: string): string {
  return [
    '@font-face {',
    `  font-family: '${family}';`,
    `  src: url('${RELATIVE_FONTS}${file}') format('${format}');`,
    '  font-weight: 400;',
    '  font-style: normal;',
    '  font-display: swap;',
    ...(unicodeRange === undefined ? [] : [`  unicode-range: ${unicodeRange};`]),
    '}',
  ].join('\n');
}

export const STYLESHEET = [
  face(FONT_FAMILY.serif, 'AnthropicSerifWebText.ttf', 'truetype'),
  face(FONT_FAMILY.sans, 'AnthropicSansWebText.ttf', 'truetype'),
  face(FONT_FAMILY.mono, 'AnthropicMonoWeb.ttf', 'truetype'),
  face(FONT_FAMILY.cjkSerif, 'NotoSerifSC-Regular.woff2', 'woff2', CJK_RANGE),
  face(FONT_FAMILY.cjkSans, 'NotoSansSC-Regular.woff2', 'woff2', CJK_RANGE),
  [
    'html body {',
    `  --dsh-claude-font-prose: ${SERIF_STACK};`,
    `  --dsh-claude-font-ui: ${SANS_STACK};`,
    `  --dsh-claude-font-code: ${MONO_STACK};`,
    '  --dsw-font-family: var(--dsh-claude-font-ui);',
    '  --ds-font-family-code: var(--dsh-claude-font-code);',
    '  --dsw-font-mono: var(--dsh-claude-font-code);',
    '}',
  ].join('\n'),
  [
    'html[data-dsh-claude-fonts] body :is(h1, h2, h3, h4) {',
    '  font-family: var(--dsh-claude-font-prose);',
    '}',
  ].join('\n'),
  [
    "html[data-dsh-claude-fonts] body :is([class*='_navTitle'], [class*='_titleCluster'] [class*='_crumbCurrent']) {",
    '  font-family: var(--dsh-claude-font-prose);',
    '}',
  ].join('\n'),
  [
    'html[data-dsh-claude-fonts] body :is(input, textarea, select, [contenteditable]) {',
    '  font-family: var(--dsh-claude-font-ui);',
    '}',
  ].join('\n'),
  [
    "html[data-dsh-claude-fonts] body [data-queue-dock] :is([class*='_count'], [class*='_preview']) {",
    '  font-family: var(--dsh-claude-font-ui);',
    '}',
  ].join('\n'),
  [
    "html body [data-chat-flow-kind='assistant-step'] [class*='_markdown'] {",
    '  font-family: var(--dsh-claude-font-prose);',
    '}',
  ].join('\n'),
  [
    "html body [data-chat-flow-kind='assistant-step'] [class*='_markdown'] :is(h1, h2, h3, h4, h5, h6, table, th, td) {",
    '  font-family: var(--dsh-claude-font-prose);',
    '}',
  ].join('\n'),
  [
    'html body [data-chat-flow] {',
    '  -webkit-text-stroke: 0.25px currentColor;',
    '}',
  ].join('\n'),
  [
    'html body [data-chat-flow] :is(h1, h2, h3, h4, h5, h6, strong, b) {',
    '  -webkit-text-stroke: 0.4px currentColor;',
    '}',
  ].join('\n'),
  [
    'html body [data-chat-flow] :is(code, pre, kbd, samp) {',
    '  -webkit-text-stroke: 0;',
    '}',
  ].join('\n'),
  [
    "html body [data-phase='hero'] [class*='_titleGroup'] {",
    '  font-family: var(--dsh-claude-font-prose);',
    '}',
  ].join('\n'),
].join('\n\n');
