export const ROUTE_PREFIX = '/dsh-claude-fonts';

export const FONTS_PATH = `${ROUTE_PREFIX}/fonts/`;

export const FONT_FILES = {
  'AnthropicSerifWebText.ttf': 'font/ttf',
  'AnthropicSansWebText.ttf': 'font/ttf',
  'AnthropicMonoWeb.ttf': 'font/ttf',
  'NotoSerifSC-Medium.woff2': 'font/woff2',
  'NotoSerifSC-Bold.woff2': 'font/woff2',
  'NotoSansSC-Regular.woff2': 'font/woff2',
  'NotoSansSC-Medium.woff2': 'font/woff2',
  'NotoSansSC-Bold.woff2': 'font/woff2',
} as const;

export type FontFile = keyof typeof FONT_FILES;

export const FONT_FAMILY = {
  serif: 'Anthropic Serif Web Text',
  sans: 'Anthropic Sans Web Text',
  mono: 'Anthropic Mono Web',
  cjkSerif: 'Noto Serif SC',
  cjkSans: 'Noto Sans SC',
} as const;

export const CJK_UNICODE_RANGES = [
  'U+3000-303F',
  'U+3400-4DBF',
  'U+4E00-9FFF',
  'U+FE10-FE1F',
  'U+FE30-FE4F',
  'U+FF01-FF60',
  'U+FFE0-FFE6',
  'U+20000-2CEAF',
] as const;
