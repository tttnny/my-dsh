import type { Context } from '@deepseek-ai/cordis';
import type { CompactionAgentContext } from '@deepseek-ai/dsh-compaction';
import type { UserMessage } from '@deepseek-ai/dsh-llm';
import type {} from '@deepseek-ai/dsh-token-meter';

type Policy = { thresholdRatio: number; headroomTokens: number; retainRatio?: number; retainTokens?: number;
  summarizationProvider?: string; summarizationModel?: string };
type Settings = Policy & { auto: boolean; modelPolicies: (Partial<Policy> & {provider: string; model: string})[] };

export function pressureLimits(window: number, output: number, policy: Policy) {
  const capacity = window - output;
  const threshold = Math.floor(Math.min(window * policy.thresholdRatio, capacity - policy.headroomTokens));
  const retain = policy.retainTokens ?? Math.floor(capacity * (policy.retainRatio ?? NaN));
  if (![threshold, retain].every(Number.isSafeInteger) || retain < 0 || retain >= threshold || threshold > window) return;
  return { threshold, retain };
}

type Presets = { serviceFor(agent: { ctx: Context }, name: 'compaction'): Context['compaction'] | undefined };

export async function compactBeforeInput(ctx: Context, agent: CompactionAgentContext & { ctx: Context }, batch: readonly UserMessage[], signal: AbortSignal) {
  const session = agent.session;
  const header = session.requestHeader();
  const presets: Presets | undefined = ctx.get('agentPresets');
  const engine = presets?.serviceFor(agent, 'compaction') ?? ctx.get('compaction');
  const cfg = (engine as {config?: Settings} | undefined)?.config;
  if (!header || !engine || !cfg?.auto || !Array.isArray(cfg.modelPolicies) || signal.aborted) return;
  const { provider, model } = header.config;
  const override = cfg.modelPolicies.find(p => p.provider === provider && p.model === model);
  const policy = { ...cfg, ...override };
  if (override?.retainRatio !== undefined) delete policy.retainTokens;
  if ((policy.summarizationProvider && policy.summarizationProvider !== provider)
    || (policy.summarizationModel && policy.summarizationModel !== model)) return;
  const meter = ctx.tokenMeter;
  const pending = batch.filter(m => m.source.kind === 'user' && m.content.every(b => b.type === 'text'))
    .reduce((sum, m) => sum + meter.estimateMessage(m), 0);
  if (pending < 4096) return;
  const generation = session.surface.contentGeneration;
  const revision = session.seq;
  const info = await ctx.llm.resolveModelInfo(provider, model, signal);
  if (signal.aborted || !info.context || generation !== session.surface.contentGeneration || revision !== session.seq) return;
  const limits = pressureLimits(info.context.contextWindow, header.config.maxTokens ?? info.defaultMaxTokens ?? 0, policy);
  if (!limits) return;
  const { threshold, retain } = limits;
  const { totalTokens, nodes } = meter.measure(session, header);
  if (totalTokens < threshold * 0.8 || totalTokens >= threshold || totalTokens + pending < threshold) return;
  const messages = session.deriveMessages();
  if (messages.length !== nodes.length || nodes.some((n, i) => n.seq !== session.surface.nodes[i])) return;
  const last = messages.at(-1);
  if (last?.role !== 'assistant' || last.source.provider !== provider || last.source.model !== model
    || last.content.some(b => b.type === 'tool-call')) return;
  const start = messages[0].role === 'system' ? 1 : 0;
  let tail = 0;
  for (let i = nodes.length - 1; i > start; i--) {
    tail += nodes[i].tokens;
    if (tail < retain || messages[i].role !== 'user' || messages[i].source.kind !== 'user') continue;
    const end = messages[i - 1];
    if (end.role !== 'assistant' || end.content.some(b => b.type === 'tool-call')) continue;
    if (!signal.aborted) await engine.compactRegion(nodes[start].seq, nodes[i - 1].seq, agent, signal);
    return;
  }
}
