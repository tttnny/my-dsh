import type { RouteRewrite } from './server/dispatch.ts';
import type { DispatchLogReason, LogEntry, ProbeOutcome } from './server/types.ts';

export const TAKEOVER_MODES = ['force', 'when-unspecified', 'fixed'] as const;
export type TakeoverMode = typeof TAKEOVER_MODES[number];
export const DEFAULT_TAKEOVER_MODE: TakeoverMode = 'force';
export const BUNDLE_NAME = '@lynn123411/dsh-subagent-judge-dispatch';

const BASE_PATH = '/api/dsh-subagent-judge-dispatch';
export const LOG_ROUTE_PATH = `${BASE_PATH}/log`;
export const PREVIEW_ROUTE_PATH = `${BASE_PATH}/preview`;
export const PROBE_ROUTE_PATH = `${BASE_PATH}/probe`;
export const SAMPLE_ROUTE_PATH = `${BASE_PATH}/sample`;
export const KEY_STATUS_ROUTE_PATH = `${BASE_PATH}/key-status`;

export type ProbeResult = ProbeOutcome;

export interface LogResult {
  entries: LogEntry[];
  recovered: boolean;
}

export interface SampleResult {
  ok: boolean;
  reason?: DispatchLogReason | 'write';
  typeId?: number | null;
  valid?: boolean;
  route?: RouteRewrite;
}
