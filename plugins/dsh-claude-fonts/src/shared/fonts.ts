export const ROUTE_PREFIX = '/dsh-claude-fonts';

export const FONTS_PATH = `${ROUTE_PREFIX}/fonts/`;

export const FONT_FILES = {
  'AnthropicSerifWebText.ttf': 'font/ttf',
  'AnthropicSansWebText.ttf': 'font/ttf',
  'AnthropicMonoWeb.ttf': 'font/ttf',
  'NotoSerifSC-Regular.woff2': 'font/woff2',
  'NotoSansSC-Regular.woff2': 'font/woff2',
} as const;

export type FontFile = keyof typeof FONT_FILES;

export const FONT_FAMILY = {
  serif: 'Anthropic Serif Web Text',
  sans: 'Anthropic Sans Web Text',
  mono: 'Anthropic Mono Web',
  cjkSerif: 'Noto Serif SC',
  cjkSans: 'Noto Sans SC',
} as const;
