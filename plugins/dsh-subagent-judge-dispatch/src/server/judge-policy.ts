import { symbols } from '@deepseek-ai/cordis';
import {
  readConfigRows, readConfigState, type FixedRouteConfig, type PluginConfigRefs, type StoredRow,
} from './config.ts';
import { decideRewrite, outcomeReason, type RouteRewrite } from './dispatch.ts';
import type { JudgeBudget } from './judge-budget.ts';
import { judgeTaskType } from './judge-client.ts';
import { composeJudgeSubject, selectableRows } from './judge-prompt.ts';
import type { DispatchLogReason, JudgeMetrics, PhaseTimings, TypeRow } from './types.ts';

type JudgeSettings = ReturnType<typeof readConfigState>;

export interface JudgeLlm {
  listModels(provider: string): Promise<readonly { id: string }[]>;
  resolveCallConfig(route: RouteRewrite, signal: AbortSignal): Promise<unknown>;
}

interface JudgePlan {
  kind: 'judge';
  url: string;
  model: string;
  forceRoute: boolean;
  rules: readonly TypeRow[];
}

interface FixedPlan {
  kind: 'fixed';
  selection: FixedRouteConfig;
  route: RouteRewrite;
}

type DispatchPlan = JudgePlan | FixedPlan;

type Match = { row?: TypeRow; route: RouteRewrite; resolvedEffort?: string };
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
  catalogCacheTtlMs?: number;
  now?(): number;
}

const CATALOG_CACHE_TTL_MS = 3000;
const CATALOG_CACHE_MAX_PER_SERVICE = 64;

function serviceIdentity(llm: JudgeLlm | undefined): object {
  return ((llm as (JudgeLlm & { [key: symbol]: unknown }) | undefined)?.[symbols.original] ?? llm) as object;
}

export function createJudgePolicy(options: JudgePolicyOptions) {
  let previousRows: readonly StoredRow[] | undefined;
  let previousSignature = '';
  let rules: readonly TypeRow[] = [];
  const ttlMs = options.catalogCacheTtlMs ?? CATALOG_CACHE_TTL_MS;
  const now = options.now ?? Date.now;
  const catalogCache = new WeakMap<object, Map<string, { expiresAt: number; promise: Promise<readonly { id: string }[]> }>>();

  const settings = () => readConfigState(options.refs);
  const isCurrentLlm = (llm: JudgeLlm) => serviceIdentity(options.llm()) === serviceIdentity(llm);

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

  function cachedListModels(llm: JudgeLlm, provider: string, fresh: boolean): Promise<readonly { id: string }[]> {
    const identity = serviceIdentity(llm);
    let entries = catalogCache.get(identity);
    if (entries === undefined) {
      entries = new Map();
      catalogCache.set(identity, entries);
    }
    const cached = entries.get(provider);
    if (fresh !== true && cached !== undefined) {
      if (cached.expiresAt > now()) {
        entries.delete(provider);
        entries.set(provider, cached);
        return cached.promise;
      }
      entries.delete(provider);
    }
    const promise = Promise.resolve().then(() => llm.listModels(provider));
    const entry = { expiresAt: now() + ttlMs, promise };
    entries.delete(provider);
    if (entries.size >= CATALOG_CACHE_MAX_PER_SERVICE) {
      const oldest = entries.keys().next();
      if (!oldest.done) entries.delete(oldest.value);
    }
    entries.set(provider, entry);
    void promise.catch(() => {
      if (entries.get(provider) === entry) entries.delete(provider);
    });
    return promise;
  }

  async function readCatalog(
    provider: string, llm: JudgeLlm | undefined, budget: JudgeBudget, fresh = false,
  ): Promise<Set<string> | undefined> {
    if (llm === undefined) return undefined;
    try {
      const models = await budget.run(() => cachedListModels(llm, provider, fresh));
      return new Set(models.map(({ id }) => id));
    } catch (error) {
      budget.check();
      if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'NO_ADAPTER') {
        return new Set();
      }
      return undefined;
    }
  }

  async function eligibleRows(rows: readonly TypeRow[], budget: JudgeBudget) {
    const llm = options.llm();
    const providers = new Set(rows.map((row) => row.provider.trim()));
    const catalogs = new Map(await Promise.all(Array.from(providers, async (provider) =>
      [provider, await readCatalog(provider, llm, budget)] as const,
    )));
    if (llm === undefined || !isCurrentLlm(llm)) return { rows: [], failed: providers.size > 0 };
    return {
      rows: rows.filter((row) => catalogs.get(row.provider.trim())?.has(row.model.trim())),
      failed: Array.from(catalogs.values()).some((catalog) => catalog === undefined),
    };
  }

  async function checkCatalog(route: RouteRewrite, llm: JudgeLlm | undefined, budget: JudgeBudget, fresh = false) {
    const catalog = await readCatalog(route.provider, llm, budget, fresh);
    if (llm === undefined || catalog === undefined || !isCurrentLlm(llm)) return 'catalog-unavailable';
    return catalog.has(route.model) ? undefined : 'unavailable-route';
  }

  function fixedRouteOf(selection: FixedRouteConfig): RouteRewrite | undefined {
    const provider = selection.provider.trim();
    const model = selection.model.trim();
    const effort = selection.effort.trim();
    if (provider === '' || model === '' || (selection.useDefaultEffort !== true && effort === '')) return undefined;
    return {
      provider,
      model,
      ...(selection.useDefaultEffort === true ? {} : { reasoningEffort: effort }),
    };
  }

  function sameFixedSelection(left: FixedRouteConfig, right: FixedRouteConfig): boolean {
    return left.provider === right.provider && left.model === right.model
      && left.effort === right.effort && left.useDefaultEffort === right.useDefaultEffort;
  }

  function prepare(snapshot: JudgeSettings): DispatchPlan | 'unconfigured' | 'fixed-unconfigured' {
    if (snapshot.takeoverMode === 'fixed') {
      const route = fixedRouteOf(snapshot.fixedRoute);
      return route === undefined ? 'fixed-unconfigured' : { kind: 'fixed', selection: snapshot.fixedRoute, route };
    }
    if (!snapshot.endpointUrl || !snapshot.judgeModel) return 'unconfigured';
    const rows = currentRules();
    if (rows.length === 0) return 'unconfigured';
    return {
      kind: 'judge',
      url: snapshot.endpointUrl,
      model: snapshot.judgeModel,
      forceRoute: snapshot.forceRoute,
      rules: rows,
    };
  }

  function planIsCurrent(plan: DispatchPlan, snapshot: JudgeSettings = settings()): boolean {
    if (plan.kind === 'fixed') {
      return snapshot.takeoverMode === 'fixed' && sameFixedSelection(snapshot.fixedRoute, plan.selection);
    }
    if (snapshot.takeoverMode === 'fixed') return false;
    return snapshot.forceRoute === plan.forceRoute
      && snapshot.endpointUrl === plan.url && snapshot.judgeModel === plan.model && currentRules() === plan.rules;
  }

  async function checkFinalRoute(
    plan: DispatchPlan, route: RouteRewrite, budget: JudgeBudget,
    checkTask: () => DispatchLogReason | undefined = () => undefined,
    readSettings: () => JudgeSettings | undefined = settings,
  ): Promise<DispatchLogReason | undefined> {
    const stale = () => {
      const current = readSettings();
      return current === undefined || !planIsCurrent(plan, current) ? 'settings-changed' : checkTask();
    };
    try {
      const changed = stale();
      if (changed !== undefined) return changed;
      const reason = await checkCatalog(route, options.llm(), budget, true);
      return stale() ?? reason;
    } catch {
      return budget.expired() ? 'timeout' : 'unavailable-route';
    }
  }

  async function validateRoute(
    route: RouteRewrite, budget: JudgeBudget, stale: () => DispatchLogReason | undefined,
  ): Promise<{ reason?: DispatchLogReason; resolvedEffort?: string }> {
    try {
      const changed = stale();
      if (changed !== undefined) return { reason: changed };
      const llm = options.llm();
      if (llm === undefined) return { reason: 'catalog-unavailable' };
      const catalogReason = await checkCatalog(route, llm, budget);
      if (catalogReason !== undefined) return { reason: catalogReason };
      const changedAfterLookup = stale();
      if (changedAfterLookup !== undefined) return { reason: changedAfterLookup };
      if (!isCurrentLlm(llm)) return { reason: 'unavailable-route' };
      const resolved = await budget.run((signal) => llm.resolveCallConfig(route, signal));
      const changedAfterValidation = stale();
      if (changedAfterValidation !== undefined) return { reason: changedAfterValidation };
      if (!isCurrentLlm(llm)) return { reason: 'unavailable-route' };
      const effort = (resolved as { reasoningEffort?: unknown } | undefined)?.reasoningEffort;
      return { resolvedEffort: typeof effort === 'string' ? effort : route.reasoningEffort };
    } catch {
      return { reason: budget.expired() ? 'timeout' : 'unavailable-route' };
    }
  }

  async function evaluate(
    plan: JudgePlan, subject: JudgeSubject, budget: JudgeBudget, timings: PhaseTimings,
    checkTask: () => DispatchLogReason | undefined = () => undefined,
    readSettings: () => JudgeSettings | undefined = settings,
  ): Promise<JudgeResult> {
    const stale = () => {
      const current = readSettings();
      return current === undefined || !planIsCurrent(plan, current) ? 'settings-changed' : checkTask();
    };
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
      if (changedAfterLookup !== undefined || candidates.rows.length === 0) {
        return { kind: 'keep', stage: 'judge', reason: changedAfterLookup ?? (candidates.failed ? 'catalog-unavailable' : 'no-authorized-route') };
      }
      outcome = await judgeTaskType(
        { url: plan.url, model: plan.model, apiKey }, candidates.rows,
        composeJudgeSubject(subject.label, subject.text), (url, init) => {
          rejectedBeforeSend = stale();
          if (rejectedBeforeSend !== undefined) throw new Error('Judgement changed before sending');
          budget.check();
          return fetch(url, init);
        }, budget,
      );
    } catch {
      return { kind: 'keep', stage: 'judge', reason: budget.expired() ? 'timeout' : 'catalog-unavailable' };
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
      const validation = await validateRoute(match.route, budget, stale);
      if (validation.reason !== undefined) {
        return { kind: 'keep', stage: 'preflight', reason: validation.reason, match, metrics };
      }
      return { kind: 'ready', match: { ...match, resolvedEffort: validation.resolvedEffort }, metrics };
    } finally {
      timings.preflight = Math.round(performance.now() - preflightStarted);
    }
  }

  async function evaluateFixed(
    plan: FixedPlan, budget: JudgeBudget, timings: PhaseTimings,
    checkTask: () => DispatchLogReason | undefined = () => undefined,
    readSettings: () => JudgeSettings | undefined = settings,
  ): Promise<JudgeResult> {
    const stale = () => {
      const current = readSettings();
      return current === undefined || !planIsCurrent(plan, current) ? 'settings-changed' : checkTask();
    };
    const preflightStarted = performance.now();
    try {
      const validation = await validateRoute(plan.route, budget, stale);
      if (validation.reason !== undefined) return { kind: 'keep', stage: 'preflight', reason: validation.reason };
      return { kind: 'ready', match: { route: plan.route, resolvedEffort: validation.resolvedEffort } };
    } finally {
      timings.preflight = Math.round(performance.now() - preflightStarted);
    }
  }

  return {
    settings, prepare, evaluate, evaluateFixed, planIsCurrent, checkFinalRoute,
    hasRules: () => currentRules().length > 0,
  };
}
