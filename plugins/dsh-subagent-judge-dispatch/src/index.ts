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
import { createJudgePolicy } from './server/judge-policy.ts';
import { buildJudgeRequest, buildPreview, composeJudgeSubject, formatJudgeRequest } from './server/judge-prompt.ts';
import { LogStore } from './server/log-store.ts';
import { createFetchRoutes } from './server/router.ts';
import type { DispatchLogReason, DispatchLogStage, DispatchLogStatus, JudgeMetrics, LogEntry, PhaseTimings, TypeRow } from './server/types.ts';

/**
 * Stable Cordis loader name; the same literal as the `id` of this plugin's row
 * in `cordis.patch.yml` and as its settings namespace.
 */
export const name = SETTINGS_NAMESPACE;

/**
 * Declared services. `credentials` is the DSH-owned secret surface the judge key
 * is read through. `sessions` finds the task the parent delegated. The Fetch
 * routes ride Connection's authenticated transport, which only a Web carrier composes, so they are taken
 * through `ctx.inject` and the plugin still loads without one.
 */
export const inject = ['credentials', 'sessions'];

export { Config } from './server/config.ts';
export { JUDGE_API_KEY_REF } from './server/credentials.ts';

/** Minimal structural shape of this plugin's own `settings` usage. */
interface SettingsLike {
  configure(presentation: { auto?: boolean }, owner?: unknown): () => void;
}

/**
 * The Host context surface this plugin uses.
 *
 * Declared structurally rather than by extending `Context`: the fields read here
 * (`inject` with a narrower dependency list, `on` for one waterfall event) are a
 * subset with a deliberately looser signature, and widening `inject` to satisfy
 * the interface would hide the services this plugin actually declares through
 * the exported `inject` table.
 */
interface HostContext {
  credentials: CredentialsServiceLike;
  sessions: { get(id: string): unknown };
  settings: SettingsLike;
  fiber: unknown;
  get(name: 'sessionPersistence'): { stat(id: string): Promise<{ header: SessionHeaderLike } | undefined> } | undefined;
  get(name: 'subagentModelSelection'): { allowedRoutes(): readonly ModelRoute[] | undefined } | undefined;
  get(name: 'llm'): { resolveCallConfig(selection: RouteSelection, signal?: AbortSignal): Promise<unknown> } | undefined;
  on(event: string, listener: (...args: any[]) => unknown): () => void;
  effect(factory: () => void | (() => void | Promise<void>), label?: string): unknown;
  inject(names: string[] | string, callback: (ctx: HostContext) => void | (() => void)): void;
}

/** The route a child runs on; the three fields travel together. */
interface ModelRoute {
  provider: string;
  model: string;
}

interface RouteSelection extends ModelRoute {
  reasoningEffort?: string;
}

/** The Agent model face this plugin uses: read the inherited route, select the judged one. */
interface AgentModelLike {
  current(): RouteSelection | undefined;
  select(selection: RouteSelection): void;
}

/** Which Agent fields this plugin reads when a child is created. */
interface RequestAgent {
  id: string;
  options: { subagentDepth?: number };
  session: SessionLike;
  model: AgentModelLike;
}

/** How many judged children to remember before forgetting the oldest. */
const JUDGED_LIMIT = 500;

/**
 * The set of children already judged, bounded so a long-running instance cannot
 * grow without limit.
 *
 * Insertion order is eviction order: a `Set` iterates oldest-first, so the one
 * entry that goes is always the earliest judgement. Forgetting a very old child
 * costs at most one extra judgement should it somehow make another request,
 * which is strictly better than an unbounded map keyed by every subagent ever
 * delegated.
 */
class JudgedChildren {
  private readonly seen = new Set<string>();

  /** Record a child as judged, forgetting the oldest entry past the cap. */
  add(id: string): void {
    this.seen.add(id);
    if (this.seen.size <= JUDGED_LIMIT) return;
    const oldest = this.seen.values().next();
    if (!oldest.done) this.seen.delete(oldest.value);
  }

  /** Whether this child has already been judged. */
  has(id: string): boolean {
    return this.seen.has(id);
  }
}

/**
 * Mount the host half: judge every subagent once, write the route the judgement
 * chose, and keep the log the Plugins page reads.
 *
 * @param ctx - DSH Host context.
 * @param config - this plugin's runtime-resolved Config (every field a live ref).
 */
export function apply(ctx: HostContext, config: PluginConfigRefs): void {
  const log = new LogStore();
  const lifetime = new AbortController();
  const judged = new JudgedChildren();
  void log.init();

  const credentials = createJudgeCredentials(ctx.credentials, config.endpointUrl.get());
  const policy = createJudgePolicy({
    refs: config,
    allowedRoutes: () => ctx.get('subagentModelSelection')?.allowedRoutes(),
    routeValidator: () => {
      const llm = ctx.get('llm');
      return llm?.resolveCallConfig.bind(llm);
    },
    resolveKey: credentials.resolve,
  });

  const cancelWith = (signal?: AbortSignal) => signal === undefined
    ? lifetime.signal : AbortSignal.any([signal, lifetime.signal]);

  // Settings are read and written through the Plugins page's own card; DSH must
  // not also derive a generic settings form for the same entry.
  ctx.inject(['settings'], (child) => {
    child.effect(
      () => child.settings.configure({ auto: false }, child.fiber),
      'dsh-subagent-judge-dispatch: settings page policy'
    );
  });

  /**
   * The delegation hook: one judgement per subagent, then the route it chose.
   *
   * Runs on `agent/created`, which the Host awaits before releasing the child's
   * queued work: the route selected here is the one the child's first step
   * prepares with.
   *
   * Never throws and never cancels: every failure path writes nothing, which is
   * what makes a judge outage cost latency and nothing else. The judgement is
   * awaited because the Host awaits this hook, so it can add up to the judge
   * budget to that one delegation.
   */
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
    const finish = (
      status: DispatchLogStatus, reason?: DispatchLogReason, matched?: TypeRow, metrics?: JudgeMetrics, selected?: RouteSelection,
    ) => {
      const now = policy.settings();
      if (cancellation.aborted || !now.logEnabled || !enabledFor(now.sessionOverrides, now.enabled, rootId)) return;
      log.append(buildEntry({
        route: selected ?? agent.model.current(), status, stage, reason, matched, metrics,
        taskText: now.logDetails ? taskText : undefined, details: now.logDetails,
        timings, latencyMs: budget.elapsed(),
      }));
    };

    try {
      let settings = policy.settings();
      const hasOverrides = Object.keys(settings.sessionOverrides ?? {}).length > 0;
      if (!hasOverrides && !settings.enabled) return;
      const lookup = (id: string) => ctx.sessions.get(id) as SessionLike | undefined;
      const parentId = agent.session.header.parentSession;
      if (hasOverrides && parentId) {
        rootId = await budget.run(() => resolveRootSessionId(parentId, async (id) => {
          budget.check();
          return lookup(id)?.header ?? (await ctx.get('sessionPersistence')?.stat(id))?.header;
        }));
        settings = policy.settings();
      }
      if (judged.has(agent.id) || !enabledFor(settings.sessionOverrides, settings.enabled, rootId)) return;

      const plan = policy.prepare(settings);
      timings.eligibility = budget.elapsed();
      if (typeof plan === 'string') return finish('skipped', plan);

      stage = 'task';
      let started = performance.now();
      const task = readDelegatedTask(agent, lookup, resumed);
      timings.task = Math.round(performance.now() - started);
      if (task === undefined) {
        return finish('skipped', hasRecordedRoute(agent.session, resumed) ? 'recorded-route' : 'unidentified-task');
      }
      if (task.explicitRoute) return finish('skipped', 'explicit-route');
      judged.add(agent.id);
      taskText = task.text;

      const checkTask = (): DispatchLogReason | undefined => {
        const current = policy.settings();
        if ((rootId === undefined && !hasOverrides && Object.keys(current.sessionOverrides ?? {}).length > 0)
          || !enabledFor(current.sessionOverrides, current.enabled, rootId)) return 'settings-changed';
        if (hasRecordedRoute(agent.session, resumed)) return 'recorded-route';
      };
      stage = 'judge';
      const result = await policy.evaluate(plan, { label: task.label, text: task.text }, budget, timings, checkTask);
      if (result.kind === 'keep') {
        stage = result.stage;
        return finish('kept', result.reason, result.match?.row, result.metrics);
      }

      stage = 'apply';
      started = performance.now();
      const { row, route } = result.match;
      let reason: DispatchLogReason | undefined;
      try {
        budget.check();
        reason = policy.planIsCurrent(plan) ? checkTask() : 'settings-changed';
        if (reason === undefined && !policy.isAllowed(route)) reason = 'unavailable-route';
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
      try { finish('kept', 'timeout'); } catch { /* Recording never interrupts creation. */ }
    } finally {
      budget.dispose();
    }
  });

  // Connection's /api transport is
  // composed by a Web carrier; without one the plugin loads and simply has no
  // HTTP surface.
  ctx.inject(['connection'], (connectionCtx) => {
    const routes = createFetchRoutes({
      log: () => log.readLatest(),
      preview: (subject) => {
        const rows = policy.previewRows();
        const model = policy.settings().judgeModel;
        return subject === undefined ? buildPreview(rows, model)
          : formatJudgeRequest(buildJudgeRequest(rows, model, composeJudgeSubject(subject.label, subject.text)));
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
            return { ok: false, reason: 'unconfigured', latencyMs: budget.elapsed() };
          }
          return await probeJudge({ url: snapshot.endpointUrl, model: snapshot.judgeModel, apiKey }, fetch, budget);
        } catch {
          return { ok: false, reason: budget.expired() ? 'timeout' : 'unreachable', latencyMs: budget.elapsed() };
        } finally {
          budget.dispose();
        }
      },
      sample: async (task, signal, expectedOrigin): Promise<SampleResult> => {
        const snapshot = policy.settings();
        if (expectedOrigin !== undefined && expectedOrigin !== judgeOrigin(snapshot.endpointUrl)) {
          return { ok: false, reason: 'settings-changed' };
        }
        const plan = policy.prepare(snapshot);
        if (typeof plan === 'string') return { ok: false, reason: plan };
        const budget = new JudgeBudget(cancelWith(signal));
        try {
          const result = await policy.evaluate(plan, task, budget, {});
          if (result.kind === 'ready') return { ok: true, typeId: result.match.row.id, route: result.match.route, valid: true };
          return {
            ok: false, reason: result.reason,
            ...result.match && { typeId: result.match.row.id, route: result.match.route, valid: false },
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

  // 每次追加都立刻开写；卸载时再等一次在飞的写落地，卸载不丢最后那条。
  ctx.effect(
    () => () => {
      lifetime.abort();
      return log.flush();
    },
    'dsh-subagent-judge-dispatch: judgement log flush',
  );
}

/**
 * Build the log row for one judged delegation.
 *
 * A fallback row reports the route the child actually keeps — the main agent's
 * resolved provider, model and effort — rather than a blank, because the point
 * of the row is what the child ran on.
 */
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
