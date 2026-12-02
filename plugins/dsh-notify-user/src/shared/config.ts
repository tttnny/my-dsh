
export const SETTINGS_NAMESPACE = 'dsh-notify-user';

export const NOTIFY_TOOL_NAME = 'notify_user';

export const DEFAULT_NUDGE_AFTER = 10;

export const MAX_NUDGE_AFTER = 100;

export const DEFAULT_RESET_ON_PROSE = true;

export const DEFAULT_COLLAPSIBLE = true;

export const DEFAULT_SUMMARY_ONLY = false;

export const DEFAULT_BODY_EXPANDED_BY_DEFAULT = false;

export const DEFAULT_SHOW_TIME = false;

export const SUMMARY_ONLY_FIELD = 'summaryOnly';

export const SUMMARY_RENDERS = ['card', 'prose'] as const;

export const DEFAULT_SUMMARY_RENDER = 'card';

export type SummaryRender = typeof SUMMARY_RENDERS[number];

export const CARD_PLACEMENTS = ['boundary', 'inline'] as const;

export type CardPlacement = typeof CARD_PLACEMENTS[number];

export const DEFAULT_CARD_PLACEMENT: CardPlacement = 'boundary';

export const DEFAULT_ENABLED = true;

export type SessionOverrides = Readonly<Record<string, boolean>>;

export function enabledFor(
  overrides: SessionOverrides | undefined,
  fallback: boolean,
  sessionId: string,
): boolean {
  const explicit = overrides?.[sessionId];
  return typeof explicit === 'boolean' ? explicit : fallback;
}

export function overridesAfterWrite(
  overrides: SessionOverrides | undefined,
  sessionId: string,
  enabled: boolean,
  fallback: boolean,
): SessionOverrides {
  const current = overrides ?? {};
  const hasEntry = Object.hasOwn(current, sessionId);
  if (enabled === fallback) {
    if (!hasEntry) return current;
    const next = { ...current };
    delete next[sessionId];
    return next;
  }
  if (hasEntry && current[sessionId] === enabled) return current;
  return { ...current, [sessionId]: enabled };
}
