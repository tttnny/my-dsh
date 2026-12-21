import { DEFAULT_TAKEOVER_MODE, LEGACY_TAKEOVER_MODES, TAKEOVER_MODES, type TakeoverMode } from './contract.ts';

export const DEFAULT_ENABLED = true;
export const SETTINGS_NAMESPACE = 'dsh-subagent-judge-dispatch';

export const SESSION_CHOICES = ['off', ...TAKEOVER_MODES] as const;
export type SessionChoice = typeof SESSION_CHOICES[number];
export type LegacySessionChoice = typeof LEGACY_TAKEOVER_MODES[number];
export type SessionOverrides = Readonly<Record<string, SessionChoice | LegacySessionChoice | boolean>>;

export function isSessionChoice(value: unknown): value is SessionChoice {
  return typeof value === 'string' && (SESSION_CHOICES as readonly string[]).includes(value);
}

function normalizeSessionChoice(value: unknown): SessionChoice | undefined {
  if (isSessionChoice(value)) return value;
  return typeof value === 'string' && (LEGACY_TAKEOVER_MODES as readonly string[]).includes(value) ? 'judge' : undefined;
}

export function choiceFor(
  overrides: unknown, enabled: boolean, mode: TakeoverMode, sessionId?: string,
): SessionChoice {
  const fallback: SessionChoice = enabled ? mode : 'off';
  if (sessionId === undefined || overrides === null || typeof overrides !== 'object'
    || !Object.hasOwn(overrides, sessionId)) return fallback;
  const choice = (overrides as Record<string, unknown>)[sessionId];
  if (choice === true) return mode;
  if (choice === false) return 'off';
  return normalizeSessionChoice(choice) ?? fallback;
}

export function enabledFor(overrides: unknown, fallback: boolean, sessionId?: string): boolean {
  return choiceFor(overrides, fallback, DEFAULT_TAKEOVER_MODE, sessionId) !== 'off';
}
