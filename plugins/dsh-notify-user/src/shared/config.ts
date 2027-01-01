
export const SETTINGS_NAMESPACE = 'dsh-notify-user';

export const NOTIFY_TOOL_NAME = 'notify_user';

export const NUDGE_SOURCE_KIND = 'notify-user-nudge';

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

export function resolveNudgeThreshold(mode: NudgeMode, value: unknown): number {
  const threshold = isThreshold(value) ? value : DEFAULT_NUDGE_AFTER[mode];
  return Math.min(MAX_NUDGE_AFTER, Math.max(0, Math.floor(threshold)));
}

export const DEFAULT_COLLAPSIBLE = true;

export const DEFAULT_SUMMARY_ONLY = true;

export const DEFAULT_BODY_EXPANDED_BY_DEFAULT = true;

export const DEFAULT_SHOW_TIME = false;

export const SUMMARY_ONLY_FIELD = 'summaryOnly';

export const SUMMARY_RENDERS = ['card', 'prose'] as const;

export type SummaryRender = typeof SUMMARY_RENDERS[number];

export const DEFAULT_SUMMARY_RENDER: SummaryRender = 'card';


export function normalizeSummaryRender(value: unknown): SummaryRender {
  if (value === 'card' || value === 'blue') return 'card';
  if (value === 'prose') return 'prose';
  return DEFAULT_SUMMARY_RENDER;
}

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

export interface SubagentSignals {

  readonly origin?: string;

  readonly addressedSubagent?: boolean;

  readonly delegationDepth?: number;
}


export function isSubagent(signals: SubagentSignals): boolean {
  if (signals.origin === 'subagent') return true;
  if (signals.addressedSubagent === true) return true;
  return typeof signals.delegationDepth === 'number' && signals.delegationDepth > 0;
}
