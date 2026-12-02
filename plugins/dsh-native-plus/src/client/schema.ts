
export interface Field {
  key: string;
  label: string;
  hint?: string;
  min: number;
  max: number;
  step: number;
  unit: string;
  default: number;
}

export const FIELDS: readonly Field[] = [
  { key: 'lineHeight', label: 'field.lineHeight', hint: 'hint.lineHeight', min: 1.4, max: 2, step: 0.05, unit: '×', default: 1.75 },
  { key: 'paragraphGap', label: 'field.paragraphGap', hint: 'hint.paragraphGap', min: 4, max: 24, step: 1, unit: 'px', default: 10 },
];

export const SWITCHES = [
  { key: 'bodyDecoration', label: 'field.bodyDecoration', default: true },
  { key: 'workspaceActivity', label: 'field.workspaceActivity', default: true },
] as const;

export type ConfigValue = string | number | boolean;

export type Config = Record<string, ConfigValue>;

export function defaultConfig(): Config {
  const out: Config = {};
  for (const field of FIELDS) out[field.key] = field.default;
  for (const field of SWITCHES) out[field.key] = field.default;
  return out;
}

export function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' && typeof value !== 'string') return fallback;
  if (typeof value === 'string' && value.trim() === '') return fallback;
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

export function normalizeConfig(raw: Partial<Record<string, unknown>> | undefined | null): Config {
  const source = raw ?? {};
  const out: Config = {};
  for (const field of FIELDS) {
    out[field.key] = clampNumber(source[field.key], field.min, field.max, field.default);
  }
  for (const field of SWITCHES) {
    out[field.key] = typeof source[field.key] === 'boolean' ? source[field.key] as boolean : field.default;
  }
  return out;
}
