import type { Context } from '@deepseek-ai/cordis';
import z from '@deepseek-ai/schemastery';
import type { PreStepDecision, RequestErrorAction } from '@deepseek-ai/dsh-agent';
import type { StreamChunk } from '@deepseek-ai/dsh-llm';
import type { Session } from '@deepseek-ai/dsh-session';
import type {} from '@deepseek-ai/dsh-token-meter';
import { boundFreshTools, groupImageOffload } from './history.js';
import { reportMessages } from './reports.js';
import { accountForZero, projectReferences } from './requests.js';
import { CheckpointReplay } from './checkpoint.js';
import { compactBeforeInput } from './pressure.js';
import { recoveryStore } from './recovery.js';

export const name = 'dsh-agy-cache';
export const inject = ['agents', 'llm', 'tokenMeter', 'attachments'];

const defaults = { toolChars: 4096, reportChars: 12000, recentToolImages: 0, groupScreenshots: true, referenceBytes: 128000, resumeCompaction: true, restoreCache: true };
export const Config = z.object({
  restoreCache: z.boolean().default(defaults.restoreCache),
  preflightCompaction: z.boolean().default(true),
  resumeCompaction: z.boolean().default(defaults.resumeCompaction),
  toolChars: z.number().step(1).min(2048).max(8192).default(defaults.toolChars),
  reportChars: z.number().step(1).min(2048).max(64000).default(defaults.reportChars),
  recentToolImages: z.number().step(1).min(0).max(100).default(defaults.recentToolImages),
  groupScreenshots: z.boolean().default(defaults.groupScreenshots),
  referenceBytes: z.number().step(1).min(0).max(160000).default(defaults.referenceBytes),
});

function target(route?: { provider: string; model: string }): boolean {
  return route?.provider === 'magpie' && /^agy-tui\/[^/\s]+$/.test(route.model);
}

async function* after(ready: Promise<void>, send: () => AsyncIterable<StreamChunk>) {
  await ready;
  yield* send();
}

export function apply(ctx: Context, options: Partial<typeof defaults> & { preflightCompaction?: boolean } = {}): void {
  const config = { ...defaults, ...options };
  const previews = new WeakMap<Session, Set<string>>();
  const replay = config.resumeCompaction && config.referenceBytes ? new CheckpointReplay() : undefined;
  const store = config.restoreCache ? recoveryStore(ctx, config.referenceBytes) : undefined;
  const loading = new WeakMap<Session, Promise<void>>();
  const ready = new WeakSet<Session>();
  function restore(session: Session) {
    if (!store || ready.has(session)) return;
    let pending = loading.get(session);
    if (pending) return pending;
    pending = store.load(session).then(async saved => {
      if (!saved) return;
      if (saved.previews.length) previews.set(session, new Set(saved.previews));
      if (saved.checkpoint) await replay?.restore(session, saved.checkpoint);
    }).catch(() => ctx.logger.warn('agy-tui skipped invalid recovery state')).finally(() => {
      ready.add(session);
      loading.delete(session);
    });
    loading.set(session, pending);
    return pending;
  }
  const persist = (s: Session) => store?.save(s, previews.get(s), replay?.index(s));
  if (replay) ctx.on('session/event', (s, event) => {
    replay.observe(s, event);
    if (event.type === 'compaction/end' && ready.has(s)) void persist(s);
  });
  ctx.on('agent/pre-step', async ({ agent, messages, turn, step, modelSelection, signal }, next): Promise<PreStepDecision> => {
    if (target(modelSelection) && target(agent.session.requestHeader()?.config)) {
      if (!signal.aborted) await restore(agent.session);
      if (step === 1 && replay && config.preflightCompaction !== false && messages?.length
        && modelSelection.model === agent.session.requestHeader()?.config.model) {
        try { await compactBeforeInput(ctx, agent, messages, signal); }
        catch (error) { if (!signal.aborted) ctx.logger.warn('agy-tui early compaction skipped', error); }
      }
      try {
        await boundFreshTools(agent.session, turn, step, signal, config.toolChars,
          message => ctx.tokenMeter.estimateMessage(message), config.groupScreenshots ? ctx.attachments : undefined,
          error => ctx.logger.warn('agy-tui screenshot grouping skipped', error));
      } catch (error) {
        if (!signal.aborted) ctx.logger.warn('agy-tui tool preview skipped', error);
      }
    }
    return next();
  }, { prepend: true });

  ctx.on('agent/request-error', async ({ agent, failure, provider, signal }, next): Promise<RequestErrorAction> => {
    if (!config.recentToolImages || provider !== 'magpie' || failure.code !== 'IMAGE_OFFLOAD_REQUIRED' || signal.aborted
      || !target(agent.session.requestHeader()?.config)) return next();
    const session = agent.session;
    const from = session.seq;
    const decision = await next();
    if (decision?.kind !== 'retry' || signal.aborted) return decision;
    try {
      const events = await session.readEvents(from);
      if (!signal.aborted && events.some(event => event.type === 'image/offload')) {
        groupImageOffload(session, config.recentToolImages);
      }
    } catch (error) {
      if (!signal.aborted) ctx.logger.warn('agy-tui image batching skipped', error);
    }
    return decision;
  }, { prepend: true });

  ctx.on('llm/stream', function (request, next): AsyncIterable<StreamChunk> {
    if (!target(request) || request.signal?.aborted) return next();
    const session = request.sessionId && (!request.purpose || request.purpose === 'compaction')
      ? ctx.agents.get(request.sessionId)?.session : undefined;
    const dispatch = () => {
      if (request.signal?.aborted) return next();
      const oldSize = session && previews.get(session)?.size;
      const before = session && replay?.index(session);
      let messages = reportMessages(request, config.reportChars);
      let reasoningEffort = request.reasoningEffort;
      if (!messages) {
        try {
          const preview = (exclude?: ReadonlyMap<string, unknown>) => projectReferences(request, config.referenceBytes, () => session, previews, exclude);
          if (session) messages = replay?.project(request, session, preview);
          if (messages && request.purpose === 'compaction' && !reasoningEffort) {
            const route = session?.requestHeader()?.config;
            if (route?.provider === request.provider && route.model === request.model) reasoningEffort = route.reasoningEffort;
          }
          messages ??= preview();
        } catch (error) {
          ctx.logger.warn('agy-tui reference projection skipped', error);
        }
      }
      const changed = session && (oldSize !== previews.get(session)?.size || before !== replay?.index(session));
      const durable = changed && session && persist(session);
      const send = () => messages ? this.stream({ ...request, ...(reasoningEffort ? { reasoningEffort } : {}), messages }) : accountForZero(next());
      return durable ? after(durable, send) : send();
    };
    const pending = session && restore(session);
    return pending ? after(pending, dispatch) : dispatch();
  }, { prepend: true });
}
