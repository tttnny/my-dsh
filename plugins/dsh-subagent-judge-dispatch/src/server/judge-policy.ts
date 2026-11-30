import { readConfigRows, readConfigState, type PluginConfigRefs, type StoredRow } from './config.ts';
import { decideRewrite, outcomeReason, type RouteRewrite } from './dispatch.ts';
import type { JudgeBudget } from './judge-budget.ts';
import { judgeTaskType } from './judge-client.ts';
import { composeJudgeSubject, selectableRows } from './judge-prompt.ts';
import type { DispatchLogReason, JudgeMetrics, PhaseTimings, TypeRow } from './types.ts';

type JudgeSettings = ReturnType<typeof readConfigState>;
type JudgePlanFailure = 'unconfigured' | 'no-authorized-route';

interface ModelRoute {
  provider: string;
  model: string;
}

interface JudgePlan {
  url: string;
  model: string;
  rules: readonly TypeRow[];
  candidates: readonly TypeRow[];
}

type Match = { row: TypeRow; route: RouteRewrite; resolvedEffort?: string };
type JudgeResult = {
  metrics?: JudgeMetrics;
} & (
  | { kind: 'keep'; reason: DispatchLogReason; stage: 'judge' | 'preflight'; match?: Match }
  | { kind: 'ready'; match: Match }
);

export interface JudgeSubject {
  label: string;
  text: string;
}

interface JudgePolicyOptions {
  refs: PluginConfigRefs;
  allowedRoutes(): readonly ModelRoute[] | undefined;
  routeValidator(): ((route: RouteRewrite, signal: AbortSignal) => Promise<unknown>) | undefined;
  resolveKey(endpoint: string): Promise<string>;
}

/** Keep all decision rules common to creation and sample judgement. */
export function createJudgePolicy(options: JudgePolicyOptions) {
  let previousRows: readonly StoredRow[] | undefined;
  let previousSignature = '';
  let rules: readonly TypeRow[] = [];

  const settings = () => readConfigState(options.refs);

  function currentRules(): readonly TypeRow[] {
    const stored = options.refs.rows.get();
    if (stored !== previousRows) {
      previousRows = stored;
      const signature = JSON.stringify(stored);
      if (signature !== previousSignature) {
        previousSignature = signature;
        rules = selectableRows(readConfigRows(stored));
      }
    }
    return rules;
  }

  function allowedRoutes(): readonly ModelRoute[] {
    try {
      return options.routeValidator() === undefined ? [] : options.allowedRoutes() ?? [];
    } catch {
      // An enabled but invalid official settings document authorizes nothing.
      return [];
    }
  }

  const matches = (left: ModelRoute, right: ModelRoute) => left.provider === right.provider && left.model === right.model;
  const isAllowed = (route: ModelRoute) => allowedRoutes().some((pair) => matches(pair, route));
  const eligibleRows = (rows: readonly TypeRow[]) => {
    const allowed = allowedRoutes();
    // Keep the numbers the settings page assigned. Revoking a model does not relabel the other types.
    return rows.filter((row) => allowed.some((pair) => pair.provider === row.provider.trim() && pair.model === row.model.trim()));
  };

  function prepare(snapshot: JudgeSettings): JudgePlan | JudgePlanFailure {
    if (!snapshot.endpointUrl || !snapshot.judgeModel) return 'unconfigured';
    const rows = currentRules();
    if (rows.length === 0) return 'unconfigured';
    const candidates = eligibleRows(rows);
    return candidates.length === 0 ? 'no-authorized-route' : {
      url: snapshot.endpointUrl,
      model: snapshot.judgeModel,
      rules: rows,
      candidates,
    };
  }

  function planIsCurrent(plan: JudgePlan): boolean {
    const snapshot = settings();
    return snapshot.endpointUrl === plan.url && snapshot.judgeModel === plan.model && currentRules() === plan.rules;
  }

  async function evaluate(
    plan: JudgePlan, subject: JudgeSubject, budget: JudgeBudget, timings: PhaseTimings,
    checkTask: () => DispatchLogReason | undefined = () => undefined,
  ): Promise<JudgeResult> {
    const judgeStarted = performance.now();
    let apiKey: string;
    try {
      apiKey = await budget.run(() => options.resolveKey(plan.url));
    } catch {
      timings.judge = Math.round(performance.now() - judgeStarted);
      return { kind: 'keep', stage: 'judge', reason: budget.expired() ? 'timeout' : 'credentials-unavailable' };
    }

    const changed = planIsCurrent(plan) ? checkTask() : 'settings-changed';
    const candidates = changed === undefined ? eligibleRows(plan.candidates) : [];
    if (candidates.length === 0) {
      timings.judge = Math.round(performance.now() - judgeStarted);
      return { kind: 'keep', stage: 'judge', reason: changed ?? 'no-authorized-route' };
    }

    let rejectedBeforeSend: DispatchLogReason | undefined;
    const outcome = await judgeTaskType(
      { url: plan.url, model: plan.model, apiKey }, candidates,
      composeJudgeSubject(subject.label, subject.text), (url, init) => {
        rejectedBeforeSend = planIsCurrent(plan) ? checkTask() : 'settings-changed';
        if (rejectedBeforeSend === undefined && eligibleRows(candidates).length !== candidates.length) {
          rejectedBeforeSend = 'no-authorized-route';
        }
        if (rejectedBeforeSend !== undefined) throw new Error('Judgement changed before sending');
        return fetch(url, init);
      }, budget,
    );
    timings.judge = Math.round(performance.now() - judgeStarted);
    const decision = decideRewrite(outcome);
    const metrics = outcome.metrics;
    if (outcome.kind !== 'matched' || decision.kind !== 'rewrite') {
      return { kind: 'keep', stage: 'judge', reason: rejectedBeforeSend ?? outcomeReason(outcome, decision) ?? 'incomplete', metrics };
    }

    const match = { row: outcome.row, route: decision.rewrite };
    const preflightStarted = performance.now();
    try {
      const changed = planIsCurrent(plan) ? checkTask() : 'settings-changed';
      if (changed !== undefined) return { kind: 'keep', stage: 'preflight', reason: changed, match, metrics };
      const validate = options.routeValidator();
      if (validate === undefined || !isAllowed(match.route)) {
        return { kind: 'keep', stage: 'preflight', reason: 'unavailable-route', match, metrics };
      }
      const resolved = await budget.run((signal) => validate(match.route, signal));
      if (!isAllowed(match.route)) return { kind: 'keep', stage: 'preflight', reason: 'unavailable-route', match, metrics };
      const changedAfterValidation = planIsCurrent(plan) ? checkTask() : 'settings-changed';
      if (changedAfterValidation !== undefined) {
        return { kind: 'keep', stage: 'preflight', reason: changedAfterValidation, match, metrics };
      }
      budget.check();
      const effort = (resolved as { reasoningEffort?: unknown } | undefined)?.reasoningEffort;
      return { kind: 'ready', match: { ...match, resolvedEffort: typeof effort === 'string' ? effort : match.route.reasoningEffort }, metrics };
    } catch {
      return { kind: 'keep', stage: 'preflight', reason: budget.expired() ? 'timeout' : 'unavailable-route', match, metrics };
    } finally {
      timings.preflight = Math.round(performance.now() - preflightStarted);
    }
  }

  return { settings, prepare, evaluate, planIsCurrent, isAllowed, previewRows: () => eligibleRows(currentRules()) };
}
