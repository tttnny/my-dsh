import type { LogEntry, ProbeOutcome } from './server/types.ts';

export const TAKEOVER_MODES = ['judge', 'fixed'] as const;
export type TakeoverMode = typeof TAKEOVER_MODES[number];
export const DEFAULT_TAKEOVER_MODE: TakeoverMode = 'judge';
export const DEFAULT_FORCE_ROUTE = true;
export const LEGACY_TAKEOVER_MODES = ['force', 'when-unspecified'] as const;
export type LegacyTakeoverMode = typeof LEGACY_TAKEOVER_MODES[number];
export type StoredTakeoverMode = TakeoverMode | LegacyTakeoverMode;
export function resolveTakeoverSettings(storedMode: unknown, storedForceRoute: unknown): {
  takeoverMode: TakeoverMode;
  forceRoute: boolean;
} {
  const forceRoute = typeof storedForceRoute === 'boolean' ? storedForceRoute
    : storedMode === 'force' ? true
      : storedMode === 'when-unspecified' ? false
        : DEFAULT_FORCE_ROUTE;
  return { takeoverMode: storedMode === 'fixed' ? 'fixed' : DEFAULT_TAKEOVER_MODE, forceRoute };
}
export const BUNDLE_NAME = '@lynn123411/dsh-subagent-judge-dispatch';

const BASE_PATH = '/api/dsh-subagent-judge-dispatch';
export const LOG_ROUTE_PATH = `${BASE_PATH}/log`;
export const PROBE_ROUTE_PATH = `${BASE_PATH}/probe`;
export const KEY_STATUS_ROUTE_PATH = `${BASE_PATH}/key-status`;

export type ProbeResult = ProbeOutcome;

export interface LogResult {
  entries: LogEntry[];
  recovered: boolean;
}
