export const ROUTE_PREFIX = '/dsh-claude-fonts';

export const FONTS_PATH = `${ROUTE_PREFIX}/fonts/`;

export const FONT_FAMILY = {
  serif: 'Anthropic Serif Web Text',
  sans: 'Anthropic Sans Web Text',
  mono: 'Anthropic Mono Web',
  cjkSerif: 'Noto Serif SC',
  cjkSans: 'Noto Sans SC',
} as const;

export const FONT_ROLE_KEYS = ['serif', 'sans', 'mono'] as const;

export type FontRole = (typeof FONT_ROLE_KEYS)[number];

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

export interface FontSpec {
  readonly file: string;
  readonly family: string;
  readonly mime: 'font/ttf' | 'font/woff2';
  readonly format: 'truetype' | 'woff2';
  readonly cssWeight: string;
  readonly osWeight: number;
  readonly subfamily: string;
  readonly minBytes: number;
  readonly cjk: boolean;
  readonly roles: readonly FontRole[];
  readonly preload: boolean;
}


export const FONT_SPECS = [
  {
    file: 'AnthropicSerifWebText.ttf',
    family: FONT_FAMILY.serif,
    mime: 'font/ttf',
    format: 'truetype',
    cssWeight: '400',
    osWeight: 400,
    subfamily: 'Regular',
    minBytes: 50_000,
    cjk: false,
    roles: ['serif'],
    preload: true,
  },
  {
    file: 'AnthropicSansWebText.ttf',
    family: FONT_FAMILY.sans,
    mime: 'font/ttf',
    format: 'truetype',
    cssWeight: '400',
    osWeight: 400,
    subfamily: 'Regular',
    minBytes: 50_000,
    cjk: false,
    roles: ['sans'],
    preload: true,
  },
  {
    file: 'AnthropicMonoWeb.ttf',
    family: FONT_FAMILY.mono,
    mime: 'font/ttf',
    format: 'truetype',
    cssWeight: '400',
    osWeight: 400,
    subfamily: 'Regular',
    minBytes: 50_000,
    cjk: false,
    roles: ['mono'],
    preload: true,
  },
  {
    file: 'NotoSerifSC-Medium.woff2',
    family: FONT_FAMILY.cjkSerif,
    mime: 'font/woff2',
    format: 'woff2',
    cssWeight: '400 500',
    osWeight: 500,
    subfamily: 'Medium',
    minBytes: 1_000_000,
    cjk: true,
    roles: ['serif'],
    preload: false,
  },
  {
    file: 'NotoSerifSC-Bold.woff2',
    family: FONT_FAMILY.cjkSerif,
    mime: 'font/woff2',
    format: 'woff2',
    cssWeight: '600 900',
    osWeight: 700,
    subfamily: 'Bold',
    minBytes: 1_000_000,
    cjk: true,
    roles: ['serif'],
    preload: false,
  },
  {
    file: 'NotoSansSC-Regular.woff2',
    family: FONT_FAMILY.cjkSans,
    mime: 'font/woff2',
    format: 'woff2',
    cssWeight: '400',
    osWeight: 400,
    subfamily: 'Regular',
    minBytes: 1_000_000,
    cjk: true,
    roles: ['sans', 'mono'],
    preload: false,
  },
  {
    file: 'NotoSansSC-Medium.woff2',
    family: FONT_FAMILY.cjkSans,
    mime: 'font/woff2',
    format: 'woff2',
    cssWeight: '500',
    osWeight: 500,
    subfamily: 'Medium',
    minBytes: 1_000_000,
    cjk: true,
    roles: ['sans', 'mono'],
    preload: false,
  },
  {
    file: 'NotoSansSC-Bold.woff2',
    family: FONT_FAMILY.cjkSans,
    mime: 'font/woff2',
    format: 'woff2',
    cssWeight: '600 900',
    osWeight: 700,
    subfamily: 'Bold',
    minBytes: 1_000_000,
    cjk: true,
    roles: ['sans', 'mono'],
    preload: false,
  },
] as const satisfies readonly FontSpec[];

export type FontSpecEntry = (typeof FONT_SPECS)[number];

export type FontFile = FontSpecEntry['file'];

export const FONT_FILES = Object.fromEntries(
  FONT_SPECS.map((spec) => [spec.file, spec.mime]),
) as Readonly<Record<FontFile, FontSpec['mime']>>;
