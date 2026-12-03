import { readConfigRows, readConfigState, type PluginConfigRefs, type StoredRow } from './config.ts';
import { decideRewrite, outcomeReason, type RouteRewrite } from './dispatch.ts';
import type { JudgeBudget } from './judge-budget.ts';
import { judgeTaskType } from './judge-client.ts';
import { composeJudgeSubject, selectableRows } from './judge-prompt.ts';
import type { DispatchLogReason, JudgeMetrics, PhaseTimings, TypeRow } from './types.ts';

type JudgeSettings = ReturnType<typeof readConfigState>;

export interface JudgeLlm {
  isModelInCatalog(provider: string, model: string): Promise<boolean>;
  resolveCallConfig(route: RouteRewrite, signal: AbortSignal): Promise<unknown>;
}

interface JudgePlan {
  url: string;
  model: string;
  rules: readonly TypeRow[];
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
  llm(): JudgeLlm | undefined;
  resolveKey(endpoint: string): Promise<string>;
}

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

  async function isInCatalog(route: RouteRewrite, budget: JudgeBudget): Promise<boolean> {
    try {
      return await budget.run(async () => {
        const llm = options.llm();
        if (llm === undefined) return false;
        const listed = await llm.isModelInCatalog(route.provider, route.model);
        return listed === true && options.llm() === llm;
      });
    } catch {
      budget.check();
      return false;
    }
  }

  async function eligibleRows(rows: readonly TypeRow[], budget: JudgeBudget): Promise<TypeRow[]> {
    const lookups = new Map<string, Promise<boolean>>();
    const available = await Promise.all(rows.map((row) => {
      const route = { provider: row.provider.trim(), model: row.model.trim() };
      const key = JSON.stringify([route.provider, route.model]);
      const existing = lookups.get(key);
      if (existing !== undefined) return existing;
      const lookup = isInCatalog(route, budget);
      lookups.set(key, lookup);
      return lookup;
    }));
    return rows.filter((_row, index) => available[index]);
  }

  function prepare(snapshot: JudgeSettings): JudgePlan | 'unconfigured' {
    if (!snapshot.endpointUrl || !snapshot.judgeModel) return 'unconfigured';
    const rows = currentRules();
    if (rows.length === 0) return 'unconfigured';
    return {
      url: snapshot.endpointUrl,
      model: snapshot.judgeModel,
      rules: rows,
    };
  }

  function planIsCurrent(plan: JudgePlan): boolean {
    const snapshot = settings();
    return snapshot.endpointUrl === plan.url && snapshot.judgeModel === plan.model && currentRules() === plan.rules;
  }

  async function previewRows(snapshot: JudgeSettings, budget: JudgeBudget): Promise<TypeRow[]> {
    const plan = { url: snapshot.endpointUrl, model: snapshot.judgeModel, rules: currentRules() };
    const rows = await eligibleRows(plan.rules, budget);
    budget.check();
    if (!planIsCurrent(plan)) throw new Error('Judgement settings changed while preparing the preview');
    return rows;
  }

  async function checkFinalRoute(
    plan: JudgePlan, route: RouteRewrite, budget: JudgeBudget,
    checkTask: () => DispatchLogReason | undefined = () => undefined,
  ): Promise<DispatchLogReason | undefined> {
    const stale = () => planIsCurrent(plan) ? checkTask() : 'settings-changed';
    try {
      const changed = stale();
      if (changed !== undefined) return changed;
      const listed = await isInCatalog(route, budget);
      return stale() ?? (listed ? undefined : 'unavailable-route');
    } catch {
      return budget.expired() ? 'timeout' : 'unavailable-route';
    }
  }

  async function evaluate(
    plan: JudgePlan, subject: JudgeSubject, budget: JudgeBudget, timings: PhaseTimings,
    checkTask: () => DispatchLogReason | undefined = () => undefined,
  ): Promise<JudgeResult> {
    const stale = () => planIsCurrent(plan) ? checkTask() : 'settings-changed';
    const judgeStarted = performance.now();
    let outcome;
    let rejectedBeforeSend: DispatchLogReason | undefined;
    try {
      let apiKey: string;
      try {
        apiKey = await budget.run(() => options.resolveKey(plan.url));
      } catch {
        return { kind: 'keep', stage: 'judge', reason: budget.expired() ? 'timeout' : 'credentials-unavailable' };
      }
      const changed = stale();
      if (changed !== undefined) return { kind: 'keep', stage: 'judge', reason: changed };
      const candidates = await eligibleRows(plan.rules, budget);
      const changedAfterLookup = stale();
      if (changedAfterLookup !== undefined || candidates.length === 0) {
        return { kind: 'keep', stage: 'judge', reason: changedAfterLookup ?? 'no-authorized-route' };
      }
      outcome = await judgeTaskType(
        { url: plan.url, model: plan.model, apiKey }, candidates,
        composeJudgeSubject(subject.label, subject.text), (url, init) => {
          rejectedBeforeSend = stale();
          if (rejectedBeforeSend !== undefined) throw new Error('Judgement changed before sending');
          budget.check();
          return fetch(url, init);
        }, budget,
      );
    } catch {
      return { kind: 'keep', stage: 'judge', reason: budget.expired() ? 'timeout' : 'no-authorized-route' };
    } finally {
      timings.judge = Math.round(performance.now() - judgeStarted);
    }
    const decision = decideRewrite(outcome);
    const metrics = outcome.metrics;
    if (outcome.kind !== 'matched' || decision.kind !== 'rewrite') {
      return { kind: 'keep', stage: 'judge', reason: rejectedBeforeSend ?? outcomeReason(outcome, decision) ?? 'incomplete', metrics };
    }

    const match = { row: outcome.row, route: decision.rewrite };
    const preflightStarted = performance.now();
    try {
      const changed = stale();
      if (changed !== undefined) return { kind: 'keep', stage: 'preflight', reason: changed, match, metrics };
      const llm = options.llm();
      if (llm === undefined || !await isInCatalog(match.route, budget)) {
        return { kind: 'keep', stage: 'preflight', reason: 'unavailable-route', match, metrics };
      }
      const changedAfterLookup = stale();
      if (changedAfterLookup !== undefined) {
        return { kind: 'keep', stage: 'preflight', reason: changedAfterLookup, match, metrics };
      }
      if (options.llm() !== llm) return { kind: 'keep', stage: 'preflight', reason: 'unavailable-route', match, metrics };
      const resolved = await budget.run((signal) => llm.resolveCallConfig(match.route, signal));
      const changedAfterValidation = stale();
      if (changedAfterValidation !== undefined) {
        return { kind: 'keep', stage: 'preflight', reason: changedAfterValidation, match, metrics };
      }
      if (options.llm() !== llm) return { kind: 'keep', stage: 'preflight', reason: 'unavailable-route', match, metrics };
      const effort = (resolved as { reasoningEffort?: unknown } | undefined)?.reasoningEffort;
      return { kind: 'ready', match: { ...match, resolvedEffort: typeof effort === 'string' ? effort : match.route.reasoningEffort }, metrics };
    } catch {
      return { kind: 'keep', stage: 'preflight', reason: budget.expired() ? 'timeout' : 'unavailable-route', match, metrics };
    } finally {
      timings.preflight = Math.round(performance.now() - preflightStarted);
    }
  }

  return { settings, prepare, evaluate, planIsCurrent, checkFinalRoute, previewRows };
}
