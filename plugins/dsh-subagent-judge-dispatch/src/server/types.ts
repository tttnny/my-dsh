
export interface TypeRow {
  stableId?: string;
  id: number;
  enabled: boolean;
  description: string;
  provider: string;
  model: string;
  effort: string;
  useDefaultEffort?: true;
}

export const FALLBACK_REASONS = ['unreachable', 'timeout', 'unmatched', 'incomplete', 'unavailable-route'] as const;
export type FallbackReason = typeof FALLBACK_REASONS[number];

export interface JudgeMetrics {
  judgeModel: string;
  optionCount: number;
  subjectLength: number;
}

export type JudgeOutcome =
  | {
    kind: 'matched';
    row: TypeRow;
    metrics: JudgeMetrics;
  }
  | {
    kind: 'fallback';
    reason: FallbackReason;
    metrics?: JudgeMetrics;
  };

export type ProbeOutcome =
  | { ok: true; latencyMs: number }
  | {
    ok: false;
    latencyMs: number;
    reason: 'unconfigured' | 'unreachable' | 'timeout' | 'unmatched'
      | 'credentials-unavailable' | 'settings-changed' | 'authentication' | 'rate-limited' | 'server-error' | 'http-error';
    httpStatus?: number;
  };

export const DISPATCH_LOG_STATUSES = ['skipped', 'kept', 'applied'] as const;
export type DispatchLogStatus = typeof DISPATCH_LOG_STATUSES[number];
export const DISPATCH_LOG_STAGES = ['eligibility', 'task', 'judge', 'preflight', 'apply'] as const;
export type DispatchLogStage = typeof DISPATCH_LOG_STAGES[number];
export const DISPATCH_LOG_REASONS = [
  ...FALLBACK_REASONS,
  'unconfigured', 'no-authorized-route', 'catalog-unavailable',
  'unidentified-task', 'explicit-route', 'recorded-route', 'settings-changed', 'credentials-unavailable',
  'fixed-unconfigured',
] as const;
export type DispatchLogReason = typeof DISPATCH_LOG_REASONS[number];
export type PhaseTimings = Partial<Record<DispatchLogStage, number>>;

export interface LogEntry {
  id?: string;
  status?: DispatchLogStatus;
  stage?: DispatchLogStage;
  matchedTypeId?: number;
  matchedTypeKey?: string;
  phaseTimingsMs?: PhaseTimings;
  typeKey?: string;
  typeId: number | null;
  typeDescription?: string;
  taskText?: string;
  provider: string;
  model: string;
  effort: string;
  reason?: DispatchLogReason;
  at: number;
  latencyMs: number;
  metrics?: JudgeMetrics;
}
