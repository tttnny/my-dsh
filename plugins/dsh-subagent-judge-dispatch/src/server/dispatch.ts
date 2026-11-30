/**
 * The decision half: given what the judge said, decide exactly what to write
 * onto a subagent's next model call — or write nothing at all.
 *
 * This module holds the one rule that matters most, so it is a pure function
 * that a test can drive directly: the original selection is kept whenever the
 * judgement ends without a usable row.
 */

import { isOfferedRow } from './judge-prompt.ts';
import type { FallbackReason, JudgeOutcome, TypeRow } from './types.ts';

/** The selected route, with an effort only when the row names one explicitly. */
export interface RouteRewrite {
  provider: string;
  model: string;
  reasoningEffort?: string;
}

/** What to write for one judged subagent. */
export type DispatchDecision =
  | { kind: 'rewrite'; rewrite: RouteRewrite }
  | { kind: 'none' };

/**
 * Turn a judgement into the rewrite it authorises.
 *
 * Selecting the model default omits reasoningEffort so the Host can resolve it
 * for the selected route.
 *
 * @param outcome - what the judge call produced.
 * @returns the rewrite, or `none` when the child must inherit unchanged.
 */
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

/**
 * Why a delegation ended up inheriting, as the log reports it.
 *
 * The judge answering nothing, the judge answering a number this list does not
 * have, an unreachable endpoint and an expired budget are four different fixes
 * for the reader — "it answered nothing" points at the endpoint, "no listed
 * type" points at the descriptions. A selected row that turned out to be switched
 * off or missing a field is a fifth: the judgement worked, the row it named was
 * not usable.
 *
 * A judgement that produced a rewrite has no reason at all.
 *
 * @param outcome - what the judge call produced.
 * @param decision - what was written for it.
 * @returns the reason to record, or undefined when the rewrite landed.
 */
export function outcomeReason(
  outcome: JudgeOutcome,
  decision: DispatchDecision,
): FallbackReason | undefined {
  if (decision.kind === 'rewrite') return undefined;
  if (outcome.kind !== 'matched') return outcome.reason;
  return 'incomplete';
}
