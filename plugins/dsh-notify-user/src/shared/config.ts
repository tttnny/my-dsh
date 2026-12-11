
export const SETTINGS_NAMESPACE = 'dsh-notify-user';

export const NOTIFY_TOOL_NAME = 'notify_user';

export const NUDGE_THRESHOLD_FIELDS = {
  ptc: 'nudgeAfterPtc',
  native: 'nudgeAfterNative',
} as const;

export type NudgeMode = keyof typeof NUDGE_THRESHOLD_FIELDS;

export const DEFAULT_NUDGE_AFTER = { ptc: 15, native: 20 } as const;

export const MAX_NUDGE_AFTER = 100;

function isThreshold(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

export function resolveNudgeThreshold(mode: NudgeMode, value: unknown, legacy: unknown): number {
  const threshold = isThreshold(value) ? value : isThreshold(legacy) ? legacy : DEFAULT_NUDGE_AFTER[mode];
  return Math.min(MAX_NUDGE_AFTER, Math.max(0, Math.floor(threshold)));
}

export const DEFAULT_RESET_ON_PROSE = true;

export const DEFAULT_COLLAPSIBLE = true;

export const DEFAULT_SUMMARY_ONLY = true;

export const DEFAULT_BODY_EXPANDED_BY_DEFAULT = true;

export const DEFAULT_SHOW_TIME = false;

export const SUMMARY_ONLY_FIELD = 'summaryOnly';

export const SUMMARY_RENDERS = ['card', 'blue', 'prose'] as const;

export const DEFAULT_SUMMARY_RENDER = 'blue';

export type SummaryRender = typeof SUMMARY_RENDERS[number];

export const CARD_PLACEMENTS = ['boundary', 'inline'] as const;

export type CardPlacement = typeof CARD_PLACEMENTS[number];

export const DEFAULT_CARD_PLACEMENT: CardPlacement = 'boundary';

export const DEFAULT_ENABLED = false;

export type SessionOverrides = Readonly<Record<string, boolean>>;

export function enabledFor(
  overrides: SessionOverrides | undefined,
  fallback: boolean,
  sessionId: string,
): boolean {
  const explicit = overrides !== undefined && Object.hasOwn(overrides, sessionId) ? overrides[sessionId] : undefined;
  return typeof explicit === 'boolean' ? explicit : fallback;
}
