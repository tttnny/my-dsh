/**
 * Shared shapes of the judgement half: one type row, one judgement outcome, one
 * log record.
 *
 * Everything here is a plain value so the decision core stays testable without
 * a Host: the wiring in `src/index.ts` is the only code that touches cordis.
 */

/** One row of the task-type list: what the judge reads, and what it selects. */
export interface TypeRow {
  stableId?: string;
  /**
   * Sequence number the page assigns and the judge answers with, counted over
   * the rows the judge is offered — switched on and filled in. 0 for a row that
   * is not offered, which has no number.
   */
  id: number;
  /** Whether this type takes part in judgements at all. */
  enabled: boolean;
  /** Free-form description the judge reads as this type's criterion. */
  description: string;
  /** Provider route of the model this type runs on. */
  provider: string;
  /** Model id interpreted by that provider. */
  model: string;
  /** Reasoning effort id this type runs at. */
  effort: string;
  /** Let the Host choose the model's configured effort when explicitly requested. */
  useDefaultEffort?: true;
}

/** Why a judgement did not produce a rewrite. */
export type FallbackReason =
  /** The judge endpoint could not be reached. */
  | 'unreachable'
  /** The judge did not answer inside the budget. */
  | 'timeout'
  /** The answer named no option this list offers. */
  | 'unmatched'
  /** The judge explicitly chose to keep the original route. */
  | 'no-match'
  /** The answer selected a row whose model or effort is not filled in. */
  | 'incomplete'
  /** The Host disallowed the route or could not resolve the exact model and effort. */
  | 'unavailable-route';

/** Structured information about a judge request, without its text. */
export interface JudgeMetrics {
  judgeModel: string;
  optionCount: number;
  subjectLength: number;
}

/** What the judge decided, and where the final route came from. */
export type JudgeOutcome =
  | {
    /** The judgement selected a usable row. */
    kind: 'matched';
    /** The row it selected. */
    row: TypeRow;
    /** How long the judgement call took, in milliseconds. */
    latencyMs: number;
    metrics: JudgeMetrics;
  }
  | {
    /** The judgement did not produce a rewrite. */
    kind: 'fallback';
    /** Why it did not. */
    reason: FallbackReason;
    /** How long the judgement call took, in milliseconds. */
    latencyMs: number;
    metrics?: JudgeMetrics;
  };

/** What one connectivity check found. */
export type ProbeOutcome =
  | { ok: true; latencyMs: number }
  | {
    ok: false;
    latencyMs: number;
    /** Why it failed. `unconfigured` means the address or model is missing. */
    reason: 'unconfigured' | 'unreachable' | 'timeout' | 'unmatched';
  };

export type DispatchLogStatus = 'skipped' | 'kept' | 'applied';
export type DispatchLogStage = 'eligibility' | 'task' | 'judge' | 'preflight' | 'apply';
export type DispatchLogReason = FallbackReason | 'unconfigured' | 'no-authorized-route'
  | 'unidentified-task' | 'explicit-route' | 'recorded-route' | 'settings-changed' | 'credentials-unavailable';
export type PhaseTimings = Partial<Record<DispatchLogStage, number>>;

/**
 * One row of the plugin's own log.
 *
 * The log is the only place a delegation's assigned route is visible: the
 * Host's native subagent list has no model column and plugins cannot add one.
 */
export interface LogEntry {
  id?: string;
  status?: DispatchLogStatus;
  stage?: DispatchLogStage;
  matchedTypeId?: number;
  matchedTypeKey?: string;
  phaseTimingsMs?: PhaseTimings;
  /** Opaque identifier of the selected configured row, absent in older records. */
  typeKey?: string;
  /** Type number the judgement returned, or null when none matched. */
  typeId: number | null;
  /** The selected criterion as it was when the judge answered. */
  typeDescription?: string;
  /** Original delegated task, without the label or judge-request truncation. */
  taskText?: string;
  /** Provider route the child was given, or the one it kept on a fallback. */
  provider: string;
  /** Model the child was given, or the model it kept on a fallback. */
  model: string;
  /** Effort the child was given, or the effort it kept on a fallback. */
  effort: string;
  /** Why it fell back; absent on a matched judgement. */
  reason?: DispatchLogReason;
  /** When the delegation was judged, as an epoch millisecond. */
  at: number;
  /** How long the judgement took, in milliseconds. */
  latencyMs: number;
  /** Request measurements, present when the judge request was attempted. */
  metrics?: JudgeMetrics;
}
