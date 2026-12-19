import type { Context } from '@deepseek-ai/cordis';
import z from '@deepseek-ai/schemastery';
import type { PreStepDecision, RequestErrorAction } from '@deepseek-ai/dsh-agent';
import type { GenerateOptions, RequestMessage, StreamChunk, ToolSchema } from '@deepseek-ai/dsh-llm';
import type {} from '@deepseek-ai/dsh-token-meter';
import { boundFreshTools, groupImageOffload } from './history.ts';
import { accountForZero, canonicalizeToolHistory, canonicalizeTools, createReferenceCache, createToolSchemaCache, projectReferences } from './requests.ts';
import { prepareCompaction, safeCompactionStream } from './compaction.ts';
import { compactBeforeInput } from './pressure.ts';
import { DEFAULT_REPORT_BYTES, ReportThreads } from './reports.ts';
import { createHandoffGate, handoffKey, registerSessionHeaders, target } from './session-scope.ts';

export const name = 'dsh-agy-cache';
export const inject = ['agents', 'llm', 'tokenMeter', 'attachments'];

const defaults = {
  toolChars: 8192,
  recentToolImages: 0,
  groupScreenshots: true,
  referenceBytes: 128000,
  cacheCompaction: true,
  preflightCompaction: true,
  continueReports: true,
  reportBytes: DEFAULT_REPORT_BYTES,
  sessionAffinity: true,
};

const rawConfig = z.object({
  cacheCompaction: z.boolean().default(defaults.cacheCompaction),
  preflightCompaction: z.boolean().default(defaults.preflightCompaction),
  continueReports: z.boolean().default(defaults.continueReports),
  reportBytes: z.number().step(1).min(0).max(120000).default(defaults.reportBytes),
  sessionAffinity: z.boolean().default(defaults.sessionAffinity),
  toolChars: z.number().step(1).min(2048).max(8192).default(defaults.toolChars),
  recentToolImages: z.number().step(1).min(0).max(100).default(defaults.recentToolImages),
  groupScreenshots: z.boolean().default(defaults.groupScreenshots),
  referenceBytes: z.number().step(1).min(0).max(160000).default(defaults.referenceBytes),
});

const baseValidate = rawConfig['~standard'].validate;
Object.defineProperty(rawConfig, '~standard', {
  value: {
    version: 1,
    vendor: 'schemastery',
    validate(value: unknown) {
      const normalized = value && typeof value === 'object' && !Array.isArray(value)
        && (value as Record<string, unknown>).cacheCompaction === undefined
        && typeof (value as Record<string, unknown>).resumeCompaction === 'boolean'
        ? { ...(value as Record<string, unknown>), cacheCompaction: (value as Record<string, unknown>).resumeCompaction }
        : value;
      return baseValidate(normalized);
    },
  },
  configurable: true,
});

export const Config = rawConfig;

type Presets = {
  serviceFor(agent: { ctx: Context }, name: 'toolResultPruner'): { config?: { thresholdChars?: number } } | undefined;
};

type PluginOptions = Partial<typeof defaults> & { resumeCompaction?: boolean };

export function apply(ctx: Context, options: PluginOptions = {}): void {
  const config = {
    ...defaults,
    ...options,
    cacheCompaction: options.cacheCompaction ?? options.resumeCompaction ?? defaults.cacheCompaction,
  };
  const refCache = createReferenceCache();
  const toolCache = createToolSchemaCache();
  const reports = config.continueReports || config.reportBytes > 0 ? new ReportThreads() : undefined;
  const gate = createHandoffGate();
  const rewritten = new WeakSet<GenerateOptions<string>>();

  registerSessionHeaders(ctx, config.sessionAffinity);
  if (reports) {
    ctx.on('agent/disposed', ({ agent }) => reports.delete(agent.session.id));
    ctx.effect(() => () => reports.clear());
  }

  ctx.on('agent/pre-step', async ({ agent, messages, turn, step, modelSelection, signal }, next): Promise<PreStepDecision> => {
    if (target(modelSelection) && target(agent.session.requestHeader()?.config)) {
      if (step === 1 && config.preflightCompaction && messages?.length
        && modelSelection.model === agent.session.requestHeader()?.config.model) {
        try { await compactBeforeInput(ctx, agent, messages, signal); }
        catch (error) { if (!signal.aborted) ctx.logger.warn('agy-tui early compaction skipped', error); }
      }
      try {
        const presets: Presets | undefined = ctx.get('agentPresets');
        const pruner = presets?.serviceFor(agent, 'toolResultPruner') ?? (ctx.get('toolResultPruner') as { config?: { thresholdChars?: number } } | undefined);
        const prunerThreshold = pruner?.config?.thresholdChars;
        const toolLimit = typeof prunerThreshold === 'number' && Number.isSafeInteger(prunerThreshold) && prunerThreshold > 0
          ? Math.min(config.toolChars, prunerThreshold)
          : config.toolChars;
        await boundFreshTools(agent.session, turn, step, signal, toolLimit,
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
    if (rewritten.has(request)) return accountForZero(next());
    const sendRewritten = (nextRequest: typeof request) => {
      rewritten.add(nextRequest);
      return this.stream(nextRequest);
    };
    const sessionOf = (id: typeof request.sessionId) => {
      const candidate = id ? ctx.agents.get(id)?.session : undefined;
      return candidate?.id === id ? candidate : undefined;
    };
    const canonicalTools = canonicalizeTools(request.tools, toolCache);
    const canonicalHistory = canonicalizeToolHistory(request.toolHistory, toolCache);
    const toolsDirty = canonicalTools !== request.tools || canonicalHistory !== request.toolHistory;
    const toolsPatch = {
      ...(canonicalTools !== request.tools ? { tools: canonicalTools } : {}),
      ...(canonicalHistory !== request.toolHistory ? { toolHistory: canonicalHistory } : {}),
    };
    const sendNormalized = (patch?: Partial<typeof request>) => (patch || toolsDirty)
      ? sendRewritten({ ...request, ...toolsPatch, ...patch })
      : accountForZero(next());

    if (request.purpose === 'compaction') {
      const session = sessionOf(request.sessionId);
      if (session) {
        try {
          const project = (msgs: readonly RequestMessage[], tools?: readonly ToolSchema[]) =>
            projectReferences(msgs, config.referenceBytes, session, refCache, tools);
          if (config.cacheCompaction) {
            const plan = prepareCompaction(request, session, project, toolCache);
            if (plan) {
              const runPrimary = () => plan.changed ? sendRewritten(plan.primary) : accountForZero(next());
              if (plan.fallback) {
                return safeCompactionStream(
                  runPrimary,
                  () => sendRewritten(plan.fallback!),
                  { retryOnOverflow: plan.retryOnOverflow, retryOnToolOrEmpty: plan.retryOnToolOrEmpty, signal: request.signal },
                );
              }
              return runPrimary();
            }
          } else if (config.referenceBytes > 0) {
            const header = session.requestHeader();
            const sameRoute = header?.config.provider === request.provider && header?.config.model === request.model;
            const tools = canonicalTools?.length ? canonicalTools : header?.tools;
            const projected = sameRoute ? project(request.messages, tools) : undefined;
            if (projected) return sendNormalized({ messages: projected });
          }
        } catch (error) {
          ctx.logger.warn('agy-tui compaction projection skipped', error);
        }
      }
      return sendNormalized();
    }

    if (request.purpose) {
      const key = handoffKey(request);
      const dispatch = () => {
        if (request.purpose === 'timeline-report' && reports) {
          try {
            const plan = reports.plan(request, config.reportBytes, config.continueReports);
            if (plan) {
              return reports.wrap(request, plan, (current, retry) =>
                (current.rewritten || retry)
                  ? sendNormalized({ system: current.system, messages: current.messages })
                  : sendNormalized());
            }
          } catch (error) {
            ctx.logger.warn('agy-tui report continuation skipped', error);
          }
        }
        return sendNormalized();
      };
      return key ? gate.follow(key, request.signal, dispatch) : dispatch();
    }

    const session = sessionOf(request.sessionId);
    let projected: GenerateOptions<string>['messages'] | undefined;
    if (session && config.referenceBytes > 0) {
      try {
        projected = projectReferences(request.messages, config.referenceBytes, session, refCache, request.tools);
      } catch (error) {
        ctx.logger.warn('agy-tui reference projection skipped', error);
      }
    }
    const stream = sendNormalized(projected ? { messages: projected } : undefined);
    const key = handoffKey(request);
    return key ? gate.lead(key, stream) : stream;
  }, { prepend: true });
}
