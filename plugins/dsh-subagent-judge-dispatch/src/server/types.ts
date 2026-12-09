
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

export type FallbackReason =
  | 'unreachable'
  | 'timeout'
  | 'unmatched'
  | 'no-match'
  | 'incomplete'
  | 'unavailable-route';

export interface JudgeMetrics {
  judgeModel: string;
  optionCount: number;
  subjectLength: number;
}

export type JudgeOutcome =
  | {
    kind: 'matched';
    row: TypeRow;
    latencyMs: number;
    metrics: JudgeMetrics;
  }
  | {
    kind: 'fallback';
    reason: FallbackReason;
    latencyMs: number;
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

export type DispatchLogStatus = 'skipped' | 'kept' | 'applied';
export type DispatchLogStage = 'eligibility' | 'task' | 'judge' | 'preflight' | 'apply';
export type DispatchLogReason = FallbackReason | 'unconfigured' | 'no-authorized-route' | 'catalog-unavailable'
  | 'unidentified-task' | 'explicit-route' | 'recorded-route' | 'settings-changed' | 'credentials-unavailable'
  | 'fixed-unconfigured';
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
