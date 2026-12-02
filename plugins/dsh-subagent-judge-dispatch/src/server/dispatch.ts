
import { isOfferedRow } from './judge-prompt.ts';
import type { FallbackReason, JudgeOutcome, TypeRow } from './types.ts';

export interface RouteRewrite {
  provider: string;
  model: string;
  reasoningEffort?: string;
}

export type DispatchDecision =
  | { kind: 'rewrite'; rewrite: RouteRewrite }
  | { kind: 'none' };

export function decideRewrite(outcome: JudgeOutcome): DispatchDecision {
  if (outcome.kind !== 'matched') return { kind: 'none' };
  const row: TypeRow = outcome.row;
  if (!isOfferedRow(row)) return { kind: 'none' };
  return {
    kind: 'rewrite',
    rewrite: {
      provider: row.provider.trim(),
      model: row.model.trim(),
      ...(row.useDefaultEffort === true ? {} : { reasoningEffort: row.effort.trim() }),
    },
  };
}

export function outcomeReason(
  outcome: JudgeOutcome,
  decision: DispatchDecision,
): FallbackReason | undefined {
  if (decision.kind === 'rewrite') return undefined;
  if (outcome.kind !== 'matched') return outcome.reason;
  return 'incomplete';
}
