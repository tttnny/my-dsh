import type { HostConnectionHandle } from '@deepseek-ai/dsh-client-connection';
import type { ProbeResult, SampleResult } from './contract.ts';
import { enabledFor, SETTINGS_NAMESPACE } from './enablement.ts';
import type { PluginConfigRefs } from './server/config.ts';
import { judgeOrigin, type CredentialsServiceLike } from './server/credentials.ts';
import {
  hasRecordedRoute,
  isSubagent,
  readDelegatedTask,
  resolveRootSessionId,
  type SessionHeaderLike,
  type SessionLike,
} from './server/identity.ts';
import { JudgeBudget } from './server/judge-budget.ts';
import { probeJudge } from './server/judge-client.ts';
import { createJudgeCredentials } from './server/judge-credentials.ts';
import { createJudgePolicy, type JudgeLlm } from './server/judge-policy.ts';
import { buildJudgeRequest, buildPreview, composeJudgeSubject, formatJudgeRequest } from './server/judge-prompt.ts';
import { LogStore } from './server/log-store.ts';
import { createFetchRoutes } from './server/router.ts';
import type { DispatchLogReason, DispatchLogStage, DispatchLogStatus, JudgeMetrics, LogEntry, PhaseTimings, TypeRow } from './server/types.ts';

export const name = SETTINGS_NAMESPACE;

export const inject = ['credentials', 'sessions'];

export { Config } from './server/config.ts';
export { JUDGE_API_KEY_REF } from './server/credentials.ts';

interface SettingsLike {
  configure(presentation: { auto?: boolean }, owner?: unknown): () => void;
}

interface HostContext {
  credentials: CredentialsServiceLike;
  sessions: { get(id: string): unknown };
  settings: SettingsLike;
  fiber: unknown;
  get(name: 'sessionPersistence'): { stat(id: string): Promise<{ header: SessionHeaderLike } | undefined> } | undefined;
  get(name: 'llm'): JudgeLlm | undefined;
  on(event: string, listener: (...args: any[]) => unknown): () => void;
  effect(factory: () => void | (() => void | Promise<void>), label?: string): unknown;
  inject(names: string[] | string, callback: (ctx: HostContext) => void | (() => void)): void;
}

interface ModelRoute {
  provider: string;
  model: string;
}

interface RouteSelection extends ModelRoute {
  reasoningEffort?: string;
}

interface AgentModelLike {
  current(): RouteSelection | undefined;
  select(selection: RouteSelection): void;
}

interface RequestAgent {
  id: string;
  options: { subagentDepth?: number };
  session: SessionLike;
  model: AgentModelLike;
}

const JUDGED_LIMIT = 500;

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

export function apply(ctx: HostContext, config: PluginConfigRefs): void {
  const log = new LogStore();
  const lifetime = new AbortController();
  const judged = new JudgedChildren();
  void log.init();

  const credentials = createJudgeCredentials(ctx.credentials, config.endpointUrl.get());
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
  });

  ctx.on('agent/created', async ({ agent, source, signal }: {
    agent?: RequestAgent; source: string; signal?: AbortSignal;
  }) => {
    const cancellation = cancelWith(signal);
    if (agent === undefined || !isSubagent(agent) || judged.has(agent.id) || cancellation.aborted) return;
    if (source !== 'startup' && source !== 'resume') return;
    const resumed = source === 'resume';

    const budget = new JudgeBudget(cancellation);
    const timings: PhaseTimings = {};
    let rootId: string | undefined;
    let taskText: string | undefined;
    let stage: DispatchLogStage = 'eligibility';
    const hasOverrides = (settings: ReturnType<typeof policy.settings>) => Object.keys(settings.sessionOverrides ?? {}).length > 0;
    const dispatchEnabled = (settings: ReturnType<typeof policy.settings>) =>
      (rootId !== undefined || !hasOverrides(settings)) && enabledFor(settings.sessionOverrides, settings.enabled, rootId);
    const finish = (
      status: DispatchLogStatus, reason?: DispatchLogReason, matched?: TypeRow, metrics?: JudgeMetrics, selected?: RouteSelection,
    ) => {
      const now = policy.settings();
      if (cancellation.aborted || !now.logEnabled || !dispatchEnabled(now)) return;
      log.append(buildEntry({
        route: selected ?? agent.model.current(), status, stage, reason, matched, metrics,
        taskText: now.logDetails ? taskText : undefined, details: now.logDetails,
        timings, latencyMs: budget.elapsed(),
      }));
    };

    try {
      let settings = policy.settings();
      const resolveRoot = hasOverrides(settings);
      if (!resolveRoot && !settings.enabled) return;
      if (resumed && hasRecordedRoute(agent.session, resumed)) return;
      const lookup = (id: string) => ctx.sessions.get(id) as SessionLike | undefined;
      const parentId = agent.session.header.parentSession;
      if (resolveRoot && parentId) {
        rootId = await budget.run(() => resolveRootSessionId(parentId, async (id) => {
          budget.check();
          return lookup(id)?.header ?? (await ctx.get('sessionPersistence')?.stat(id))?.header;
        }));
        settings = policy.settings();
      }
      if (judged.has(agent.id) || !dispatchEnabled(settings)) return;
      if (settings.takeoverMode !== 'fixed' && !policy.hasRules()) return;

      const plan = policy.prepare(settings);
      timings.eligibility = budget.elapsed();
      if (typeof plan === 'string') return finish('skipped', plan);

      let hasExplicitModel = false;
      const checkTask = (): DispatchLogReason | undefined => {
        const current = policy.settings();
        if (!dispatchEnabled(current) || (hasExplicitModel && current.takeoverMode === 'when-unspecified')) {
          return 'settings-changed';
        }
        if (hasRecordedRoute(agent.session, resumed)) return 'recorded-route';
      };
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
        if (hasExplicitModel && settings.takeoverMode === 'when-unspecified') return finish('skipped', 'explicit-route');
        judged.add(agent.id);
        taskText = task.text;
        stage = 'judge';
        result = await policy.evaluate(plan, { label: task.label, text: task.text }, budget, timings, checkTask);
      } else {
        stage = 'task';
        const started = performance.now();
        const task = readDelegatedTask(agent, lookup, resumed);
        timings.task = Math.round(performance.now() - started);
        if (task !== undefined) taskText = task.text;
        judged.add(agent.id);
        stage = 'preflight';
        result = await policy.evaluateFixed(plan, budget, timings, checkTask);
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
        reason = await policy.checkFinalRoute(plan, route, budget, checkTask);
        budget.check();
        reason ??= policy.planIsCurrent(plan) ? checkTask() : 'settings-changed';
        if (reason === undefined) agent.model.select(route);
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
      log: () => log.readLatestWithRecovery(),
      preview: async (subject, signal) => {
        const snapshot = policy.settings();
        const budget = new JudgeBudget(cancelWith(signal));
        try {
          const rows = await policy.previewRows(snapshot, budget);
          return subject === undefined ? buildPreview(rows, snapshot.judgeModel)
            : formatJudgeRequest(buildJudgeRequest(rows, snapshot.judgeModel, composeJudgeSubject(subject.label, subject.text)));
        } finally {
          budget.dispose();
        }
      },
      keyConfigured: () => credentials.configured(policy.settings().endpointUrl),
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
      sample: async (task, signal, expectedOrigin): Promise<SampleResult> => {
        const snapshot = policy.settings();
        const fixed = snapshot.takeoverMode === 'fixed';
        if (!fixed && expectedOrigin !== undefined && expectedOrigin !== judgeOrigin(snapshot.endpointUrl)) {
          return { ok: false, reason: 'settings-changed' };
        }
        const plan = policy.prepare(snapshot);
        if (typeof plan === 'string') return { ok: false, reason: plan };
        const budget = new JudgeBudget(cancelWith(signal));
        try {
          const result = plan.kind === 'fixed'
            ? await policy.evaluateFixed(plan, budget, {})
            : await policy.evaluate(plan, task, budget, {});
          if (result.kind === 'ready') {
            const { row, route } = result.match;
            const reason = await policy.checkFinalRoute(plan, route, budget)
              ?? (policy.planIsCurrent(plan) ? undefined : 'settings-changed');
            return reason === undefined ? { ok: true, ...(row !== undefined ? { typeId: row.id } : {}), route, valid: true }
              : { ok: false, reason, ...(row !== undefined ? { typeId: row.id } : {}), route, valid: false };
          }
          return {
            ok: false, reason: result.reason,
            ...(result.match?.row !== undefined
              ? { typeId: result.match.row.id, route: result.match.route, valid: false } : {}),
          };
        } finally {
          budget.dispose();
        }
      },
    });
    const disposers = routes.map((route) =>
      (connectionCtx as HostContext & { connection: HostConnectionHandle }).connection.fetch.register(route)
    );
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
