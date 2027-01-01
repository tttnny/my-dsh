import type { Context } from '@deepseek-ai/cordis';
import type {} from '@deepseek-ai/dsh-agent';
import type {} from '@deepseek-ai/dsh-client-connection';
import type {} from '@deepseek-ai/dsh-credentials';
import type { ReasoningEffortId } from '@deepseek-ai/dsh-llm';
import type { SessionId } from '@deepseek-ai/dsh-session';
import type {} from '@deepseek-ai/dsh-session-persistence';
import type { SettingsPathOp } from '@deepseek-ai/dsh-settings';
import type {} from '@deepseek-ai/dsh-workspace';
import type { ProbeResult } from './contract.ts';
import { resolveSessionChoice, SETTINGS_NAMESPACE } from './enablement.ts';
import type { PluginConfigRefs } from './server/config.ts';
import {
  hasRecordedRoute,
  isSubagent,
  readDelegatedTask,
  resolveRootSessionId,
  type SessionLike,
} from './server/identity.ts';
import { JudgeBudget } from './server/judge-budget.ts';
import { probeJudge } from './server/judge-client.ts';
import { createJudgeCredentials } from './server/judge-credentials.ts';
import { createJudgePolicy } from './server/judge-policy.ts';
import { LOG_PAGE_LIMIT, LogStore } from './server/log-store.ts';
import { createFetchRoutes } from './server/router.ts';
import type { DispatchLogReason, DispatchLogStage, DispatchLogStatus, JudgeMetrics, LogEntry, PhaseTimings, TypeRow } from './server/types.ts';
import { PstackRuntime } from './pstack/runtime.ts';

export const name = SETTINGS_NAMESPACE;

export const inject = ['credentials', 'sessions'];

export { Config } from './server/config.ts';

interface ModelRoute {
  provider: string;
  model: string;
}

interface RouteSelection extends ModelRoute {
  reasoningEffort?: string;
}

const JUDGED_LIMIT = 500;
const ROOT_ID_CACHE_LIMIT = 512;

class JudgedChildren {
  private readonly seen = new Set<string>();

  add(id: string): void {
    this.seen.add(id);
    if (this.seen.size <= JUDGED_LIMIT) return;
    const oldest = this.seen.values().next();
    if (!oldest.done) this.seen.delete(oldest.value);
  }

  has(id: string): boolean {
    return this.seen.has(id);
  }
}

export function apply(ctx: Context, config: PluginConfigRefs): void {
  const log = new LogStore();
  const lifetime = new AbortController();
  const judged = new JudgedChildren();
  const rootIds = new Map<string, string>();
  void log.init();
  const pstack = new PstackRuntime(ctx, config);
  ctx.effect(() => () => pstack.dispose(), 'dsh-subagent-modes: pstack cleanup');
  ctx.on('agent/disposed', ({ agent }) => { pstack.handleDisposed(agent); });
  (ctx.on as (event: string, listener: () => void) => void)('loader/volatile-update', () => { void pstack.reconcile(); });

  const credentials = createJudgeCredentials(ctx.credentials);
  const policy = createJudgePolicy({
    refs: config,
    llm: () => ctx.get('llm'),
    resolveKey: credentials.resolve,
  });

  const cancelWith = (signal?: AbortSignal) => signal === undefined
    ? lifetime.signal : AbortSignal.any([signal, lifetime.signal]);

  ctx.inject(['settings'], (child) => {
    child.effect(
      () => child.settings.configure({ auto: false }, child.fiber),
      'dsh-subagent-judge-dispatch: settings page policy'
    );
    const dropOverrides = async (ids: readonly string[]): Promise<void> => {
      const overrides = config.sessionOverrides.get();
      if (overrides === null || typeof overrides !== 'object') return;
      const gone = ids.filter((id) => Object.hasOwn(overrides, id));
      if (gone.length === 0 || typeof child.settings.mutate !== 'function') return;
      const ops: SettingsPathOp[] = gone.map((id) => ({ op: 'unset', path: ['sessionOverrides', id] }));
      await child.settings.mutate(SETTINGS_NAMESPACE, ops);
      for (const id of gone) {
        for (const [parentId, rootId] of rootIds) {
          if (parentId === id || rootId === id) rootIds.delete(parentId);
        }
      }
    };
    child.on('workspace/session-deleted', async ({ sessionIds }) => {
      try {
        await dropOverrides(sessionIds);
      } catch {
      }
    });
    const pruneGoneOverrides = async (): Promise<void> => {
      const overrides = config.sessionOverrides.get();
      if (overrides === null || typeof overrides !== 'object') return;
      const ids = Object.keys(overrides);
      if (ids.length === 0) return;
      const persistence = ctx.get('sessionPersistence');
      if (persistence === undefined) return;
      const gone: string[] = [];
      for (const id of ids) {
        if (ctx.sessions.get(id as SessionId) !== undefined) continue;
        try {
          const snapshot = await persistence.stat(id as SessionId);
          if (snapshot === undefined) gone.push(id);
        } catch {
        }
      }
      if (gone.length > 0) await dropOverrides(gone);
    };
    void pruneGoneOverrides().catch(() => {});
  });

  ctx.on('agent/created', async ({ agent, source, signal }): Promise<undefined> => {
    if (agent !== undefined) await pstack.handleCreated(agent);
    const cancellation = cancelWith(signal);
    if (agent === undefined || !isSubagent(agent) || judged.has(agent.id) || cancellation.aborted) return;
    if (await pstack.isPstackAgent(agent)) return;
    if (source !== 'startup' && source !== 'resume') return;
    const resumed = source === 'resume';

    const budget = new JudgeBudget(cancellation);
    const timings: PhaseTimings = {};
    let rootId: string | undefined;
    let taskText: string | undefined;
    let stage: DispatchLogStage = 'eligibility';
    const hasOverrides = (settings: ReturnType<typeof policy.settings>) => Object.keys(settings.sessionOverrides ?? {}).length > 0;
    const sessionSettings = (settings: ReturnType<typeof policy.settings>) => {
      if (rootId === undefined && hasOverrides(settings)) return undefined;
      const resolved = resolveSessionChoice({
        overrides: settings.sessionOverrides, enabled: settings.enabled, mode: settings.takeoverMode,
        forceRoute: settings.forceRoute, sessionId: rootId,
      });
      return resolved.choice === 'off' || resolved.choice === 'pstack'
        ? undefined : { ...settings, takeoverMode: resolved.choice, forceRoute: resolved.forceRoute };
    };
    const dispatchEnabled = (settings: ReturnType<typeof policy.settings>) => sessionSettings(settings) !== undefined;
    const finish = (
      status: DispatchLogStatus, reason?: DispatchLogReason, matched?: TypeRow, metrics?: JudgeMetrics, selected?: RouteSelection,
    ) => {
      const now = policy.settings();
      if (cancellation.aborted || !now.logEnabled || !dispatchEnabled(now)) return undefined;
      log.append(buildEntry({
        route: selected ?? agent.model.current(), status, stage, reason, matched, metrics,
        taskText: now.logDetails ? taskText : undefined, details: now.logDetails,
        timings, latencyMs: budget.elapsed(),
      }));
      return undefined;
    };

    try {
      let settings = policy.settings();
      const resolveRoot = hasOverrides(settings);
      if (!resolveRoot && !settings.enabled) return;
      if (resumed && hasRecordedRoute(agent.session, resumed)) return;
      const lookup = (id: string) => ctx.sessions.get(id as SessionId) as SessionLike | undefined;
      const parentId = agent.session.header.parentSession;
      if (resolveRoot && parentId) {
        const cached = rootIds.get(parentId);
        if (cached !== undefined) {
          rootId = cached;
        } else {
          rootId = await budget.run(() => resolveRootSessionId(parentId, async (id) => {
            budget.check();
            return lookup(id)?.header ?? (await ctx.get('sessionPersistence')?.stat(id as SessionId))?.header;
          }));
          if (rootId !== undefined) {
            if (rootIds.size >= ROOT_ID_CACHE_LIMIT) {
              const oldest = rootIds.keys().next();
              if (!oldest.done) rootIds.delete(oldest.value);
            }
            rootIds.set(parentId, rootId);
          }
        }
        settings = policy.settings();
      }
      if (judged.has(agent.id)) return;
      const session = sessionSettings(settings);
      if (session === undefined) return;
      if (session.takeoverMode !== 'fixed' && !policy.hasRules()) return;

      const plan = policy.prepare(session);
      timings.eligibility = budget.elapsed();
      if (typeof plan === 'string') return finish('skipped', plan);

      let hasExplicitModel = false;
      const checkTask = (): DispatchLogReason | undefined => {
        const current = sessionSettings(policy.settings());
        if (current === undefined || (hasExplicitModel && !current.forceRoute)) {
          return 'settings-changed';
        }
        if (hasRecordedRoute(agent.session, resumed)) return 'recorded-route';
      };
      const readSession = () => sessionSettings(policy.settings());
      let result: Awaited<ReturnType<typeof policy.evaluate>>;
      if (plan.kind === 'judge') {
        stage = 'task';
        let started = performance.now();
        const task = readDelegatedTask(agent, lookup, resumed);
        timings.task = Math.round(performance.now() - started);
        if (task === undefined) {
          return finish('skipped', hasRecordedRoute(agent.session, resumed) ? 'recorded-route' : 'unidentified-task');
        }
        hasExplicitModel = task.hasExplicitModel;
        if (hasExplicitModel && !session.forceRoute) return finish('skipped', 'explicit-route');
        judged.add(agent.id);
        taskText = task.text;
        stage = 'judge';
        result = await policy.evaluate(plan, { label: task.label, text: task.text }, budget, timings, checkTask, readSession);
      } else {
        stage = 'task';
        const started = performance.now();
        const task = readDelegatedTask(agent, lookup, resumed);
        timings.task = Math.round(performance.now() - started);
        if (task !== undefined) taskText = task.text;
        judged.add(agent.id);
        stage = 'preflight';
        result = await policy.evaluateFixed(plan, budget, timings, checkTask, readSession);
      }

      if (result.kind === 'keep') {
        stage = result.stage;
        return finish('kept', result.reason, result.match?.row, result.metrics);
      }

      stage = 'apply';
      const started = performance.now();
      const { row, route } = result.match;
      let reason: DispatchLogReason | undefined;
      try {
        reason = await policy.checkFinalRoute(plan, route, budget, checkTask, readSession);
        budget.check();
        if (reason === undefined) {
          const current = readSession();
          reason = current === undefined || !policy.planIsCurrent(plan, current) ? 'settings-changed' : checkTask();
        }
        if (reason === undefined) agent.model.select({
          provider: route.provider,
          model: route.model,
          ...(route.reasoningEffort !== undefined ? { reasoningEffort: route.reasoningEffort as ReasoningEffortId } : {}),
        });
      } catch {
        reason = budget.expired() ? 'timeout' : 'unavailable-route';
      } finally {
        timings.apply = Math.round(performance.now() - started);
      }
      if (reason !== undefined) return finish('kept', reason, row, result.metrics);
      finish('applied', undefined, row, result.metrics, { ...route, reasoningEffort: result.match.resolvedEffort });
    } catch {
      if (!budget.expired()) return;
      try { finish('kept', 'timeout'); } catch {  }
    } finally {
      budget.dispose();
    }
  });

  ctx.inject(['connection'], (connectionCtx) => {
    const routes = createFetchRoutes({
      log: () => log.readLatestWithRecovery(LOG_PAGE_LIMIT),
      probe: async (signal): Promise<ProbeResult> => {
        const snapshot = policy.settings();
        const budget = new JudgeBudget(cancelWith(signal));
        try {
          if (!snapshot.endpointUrl || !snapshot.judgeModel) return { ok: false, reason: 'unconfigured', latencyMs: 0 };
          const apiKey = await budget.run(() => credentials.resolve(snapshot.endpointUrl));
          const current = policy.settings();
          if (current.endpointUrl !== snapshot.endpointUrl || current.judgeModel !== snapshot.judgeModel) {
            return { ok: false, reason: 'settings-changed', latencyMs: budget.elapsed() };
          }
          return await probeJudge({ url: snapshot.endpointUrl, model: snapshot.judgeModel, apiKey }, fetch, budget);
        } catch {
          return { ok: false, reason: budget.expired() ? 'timeout' : 'credentials-unavailable', latencyMs: budget.elapsed() };
        } finally {
          budget.dispose();
        }
      },
    });
    const disposers = routes.map((route) => connectionCtx.connection.fetch.register(route));
    return () => {
      for (const dispose of disposers) void Promise.resolve(dispose()).catch(() => {});
    };
  });

  ctx.effect(
    () => () => {
      lifetime.abort();
      return log.flush();
    },
    'dsh-subagent-judge-dispatch: judgement log flush',
  );
}

function buildEntry({ route, status, stage, reason, matched, metrics, taskText, details, timings, latencyMs }: {
  route?: RouteSelection;
  status: DispatchLogStatus;
  stage: DispatchLogStage;
  reason?: DispatchLogReason;
  matched?: TypeRow;
  metrics?: JudgeMetrics;
  taskText?: string;
  details: boolean;
  timings: PhaseTimings;
  latencyMs: number;
}): LogEntry {
  return {
    status, stage, reason, metrics,
    typeId: status === 'applied' ? matched?.id ?? null : null,
    ...matched && { matchedTypeId: matched.id, matchedTypeKey: matched.stableId },
    ...status === 'applied' && matched?.stableId && { typeKey: matched.stableId },
    ...details && matched && { typeDescription: matched.description },
    taskText, phaseTimingsMs: timings,
    provider: route?.provider ?? '',
    model: route?.model ?? '',
    effort: route?.reasoningEffort ?? '',
    at: Date.now(),
    latencyMs,
  };
}
