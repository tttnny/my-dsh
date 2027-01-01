import { LEGACY_TAKEOVER_MODES, TAKEOVER_MODES, type TakeoverMode } from './contract.ts';

export const DEFAULT_ENABLED = true;
export const SETTINGS_NAMESPACE = 'dsh-subagent-judge-dispatch';

export const SESSION_CHOICES = ['off', ...TAKEOVER_MODES] as const;
export type SessionChoice = typeof SESSION_CHOICES[number];
export type LegacySessionChoice = typeof LEGACY_TAKEOVER_MODES[number];
export type SessionOverrides = Readonly<Record<string, SessionChoice | LegacySessionChoice | boolean>>;

export function isSessionChoice(value: unknown): value is SessionChoice {
  return typeof value === 'string' && (SESSION_CHOICES as readonly string[]).includes(value);
}

export interface ResolvedSessionChoice {
  choice: SessionChoice;
  forceRoute: boolean;
}

export interface SessionChoiceQuery {
  overrides: unknown;
  enabled: boolean;
  mode: TakeoverMode;
  forceRoute: boolean;
  sessionId?: string;
}

export function resolveSessionChoice({
  overrides, enabled, mode, forceRoute, sessionId,
}: SessionChoiceQuery): ResolvedSessionChoice {
  const fallback: ResolvedSessionChoice = { choice: enabled ? mode : 'off', forceRoute };
  if (sessionId === undefined || overrides === null || typeof overrides !== 'object'
    || !Object.hasOwn(overrides, sessionId)) return fallback;
  const value = (overrides as Record<string, unknown>)[sessionId];
  if (value === true || value === 'judge') return { choice: 'judge', forceRoute };
  if (value === false || value === 'off') return { choice: 'off', forceRoute };
  if (value === 'fixed') return { choice: 'fixed', forceRoute };
  if (value === 'pstack') return { choice: 'pstack', forceRoute };
  if (value === 'force') return { choice: 'judge', forceRoute: true };
  if (value === 'when-unspecified') return { choice: 'judge', forceRoute: false };
  return fallback;
}

export interface SessionChoiceSettings {
  sessionOverrides: unknown;
  enabled: boolean;
  takeoverMode: TakeoverMode;
  forceRoute: boolean;
}

export function resolveSessionChoiceFor(settings: SessionChoiceSettings, sessionId?: string): ResolvedSessionChoice {
  return resolveSessionChoice({
    overrides: settings.sessionOverrides,
    enabled: settings.enabled,
    mode: settings.takeoverMode,
    forceRoute: settings.forceRoute,
    sessionId,
  });
}
