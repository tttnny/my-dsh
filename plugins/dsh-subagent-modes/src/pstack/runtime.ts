import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Context } from '@deepseek-ai/cordis';
import type { Agent, AgentOptions } from '@deepseek-ai/dsh-agent';
import type { ReasoningEffortId } from '@deepseek-ai/dsh-llm';
import type { SessionId } from '@deepseek-ai/dsh-session';
import { setSandboxMode } from '@deepseek-ai/dsh-sandbox-policy';
import { FileSystemSkillProvider } from '@deepseek-ai/dsh-skill-filesystem';
import type { JsonSchemaNode, ToolDefinition, ToolRunContext } from '@deepseek-ai/dsh-tools';
import type {} from '@deepseek-ai/dsh-skill';
import type {} from '@deepseek-ai/dsh-subagent';
import type {} from '@deepseek-ai/dsh-system-prompt';
import { resolveSessionChoice } from '../enablement.ts';
import { readConfigState, type PluginConfigRefs } from '../server/config.ts';
import { resolveRootSessionId, type SessionLike } from '../server/identity.ts';
import { normalizePstackRoles, PSTACK_ROLES, type PstackRoleId, type PstackSeat } from './roles.ts';

export const PSTACK_SUBAGENT_TOOL = 'pstack_subagent';
export const PSTACK_INTERRUPT_TOOL = 'pstack_interrupt';

export const PSTACK_AGENT_TYPES = ['general-purpose', 'poteto-agent', 'comment-sicko'] as const;
export type PstackAgentType = typeof PSTACK_AGENT_TYPES[number];

interface PendingChild {
  readonly rootId: string;
  readonly role: PstackRoleId;
  readonly seat: number;
  readonly type: PstackAgentType;
  readonly readonly: boolean;
}

interface AppliedState {
  readonly agent: Agent;
  readonly disposers: Array<() => void>;
}

export interface PstackActivationResult {
  readonly kind: 'activation';
  readonly name: string;
  readonly notice?: string;
}

interface DelegationArgs {
  readonly description: string;
  readonly prompt: string;
  readonly role: PstackRoleId;
  readonly seat?: number;
  readonly type: PstackAgentType;
  readonly readonly: boolean;
  readonly reasoningEffort?: string;
  readonly name?: string;
}

interface LlmLike {
  listModels(provider: string): Promise<readonly { id: string }[]>;
  resolveCallConfig(route: { provider: string; model: string; reasoningEffort?: string }, signal: AbortSignal): Promise<unknown>;
}

const SKILL_ROOT = fileURLToPath(new URL('../skills/pstack', import.meta.url));

function textArg(value: unknown, name: string, required = false): string | undefined {
  if (value === undefined || value === null) {
    if (required) throw new Error(`${name} is required`);
    return undefined;
  }
  if (typeof value !== 'string' || value.trim() === '') {
    if (required) throw new Error(`${name} must be a non-empty string`);
    return undefined;
  }
  return value.trim();
}

function parseDelegationArgs(raw: unknown): DelegationArgs {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error('arguments must be an object');
  const record = raw as Record<string, unknown>;
  const role = textArg(record.role, 'role', true) as PstackRoleId;
  if (!PSTACK_ROLES.some(item => item.id === role)) {
    throw new Error(`unknown role "${role}"; expected one of ${PSTACK_ROLES.map(item => item.id).join(', ')}`);
  }
  const type = (textArg(record.type, 'type') ?? 'general-purpose') as PstackAgentType;
  if (!(PSTACK_AGENT_TYPES as readonly string[]).includes(type)) {
    throw new Error(`unknown type "${type}"; expected one of ${PSTACK_AGENT_TYPES.join(', ')}`);
  }
  let seat: number | undefined;
  if (record.seat !== undefined && record.seat !== null) {
    if (typeof record.seat !== 'number' || !Number.isInteger(record.seat) || record.seat < 1) {
      throw new Error('seat must be a positive integer starting at 1');
    }
    seat = record.seat;
  }
  if (record.readonly !== undefined && record.readonly !== null && typeof record.readonly !== 'boolean') {
    throw new Error('readonly must be a boolean');
  }
  return {
    description: textArg(record.description, 'description', true)!,
    prompt: textArg(record.prompt, 'prompt', true)!,
    role,
    ...(seat === undefined ? {} : { seat }),
    type,
    readonly: record.readonly === true,
    ...(textArg(record.reasoning_effort, 'reasoning_effort') === undefined
      ? {} : { reasoningEffort: textArg(record.reasoning_effort, 'reasoning_effort')! }),
    ...(textArg(record.name, 'name') === undefined ? {} : { name: textArg(record.name, 'name')! }),
  };
}

function textOutput<Value>(schema: JsonSchemaNode, render: (value: Value) => string): ToolDefinition['output'] {
  return {
    schema,
    render: (_args, value) => [{ type: 'text', text: render(value as unknown as Value) }],
  };
}

function renderActivation(result: PstackActivationResult): string {
  return result.notice === undefined
    ? `Started ${result.name}.`
    : `Started ${result.name}. ${result.notice}`;
}

function roleSeatText(role: PstackRoleId, seat: PstackSeat, index: number): string {
  const route = seat.inherit ? 'inherit-parent' : `${seat.provider}/${seat.model}${seat.effort === '' ? '' : ` ${seat.effort}`}`;
  return `${role} seat ${index + 1}: ${route}`;
}

function readBrief(path: string): string | undefined {
  try {
    return readFileSync(path, 'utf8').replace(/^---\n[\s\S]*?\n---\n/, '').trim();
  } catch {
    return undefined;
  }
}

export class PstackRuntime {
  private readonly known = new Map<string, Agent>();
  private readonly rootIds = new Map<string, string>();
  private readonly children = new Map<string, PendingChild>();
  private readonly states = new Map<string, AppliedState>();
  private reconciling: Promise<void> | undefined;
  private readonly ctx: Context;
  private readonly config: PluginConfigRefs;

  constructor(ctx: Context, config: PluginConfigRefs) {
    this.ctx = ctx;
    this.config = config;
  }

  async rootIdOf(agent: Agent): Promise<string | undefined> {
    const cached = this.rootIds.get(agent.id);
    if (cached !== undefined) return cached;
    if (agent.session.header.origin !== 'subagent') {
      this.rootIds.set(agent.id, agent.id);
      return agent.id;
    }
    const parentId = agent.session.header.parentSession;
    if (parentId === undefined) return undefined;
    const rootId = await resolveRootSessionId(parentId, async (id) => {
      const live = this.ctx.sessions.get(id as SessionId) as SessionLike | undefined;
      return live?.header ?? (await this.ctx.get('sessionPersistence')?.stat(id as SessionId))?.header;
    });
    if (rootId !== undefined) this.rootIds.set(agent.id, rootId);
    return rootId;
  }

  private sessionChoice(rootId: string) {
    const settings = readConfigState(this.config);
    return resolveSessionChoice({
      overrides: settings.sessionOverrides,
      enabled: settings.enabled,
      mode: settings.takeoverMode,
      forceRoute: settings.forceRoute,
      sessionId: rootId,
    }).choice;
  }

  async isPstackAgent(agent: Agent): Promise<boolean> {
    if (agent.session.header.origin === 'subagent' && !this.hasPstackChoice()) return false;
    const rootId = await this.rootIdOf(agent);
    return rootId !== undefined && this.sessionChoice(rootId) === 'pstack';
  }

  async handleCreated(agent: Agent): Promise<void> {
    this.known.set(agent.id, agent);
    const pending = this.children.get(agent.id);
    if (agent.session.header.origin === 'subagent' && pending === undefined && !this.hasPstackChoice()) return;
    const rootId = pending?.rootId ?? await this.rootIdOf(agent);
    if (rootId !== undefined) this.rootIds.set(agent.id, rootId);
    if (rootId === undefined || this.sessionChoice(rootId) !== 'pstack') return;
    this.apply(agent, pending);
  }

  private hasPstackChoice(): boolean {
    const overrides = this.config.sessionOverrides.get();
    if (overrides !== null && typeof overrides === 'object'
      && Object.values(overrides as Record<string, unknown>).includes('pstack')) return true;
    return this.config.enabled.get() !== false && this.config.takeoverMode.get() === 'pstack';
  }

  reconcile(): Promise<void> {
    if (this.reconciling !== undefined) return this.reconciling;
    this.reconciling = (async () => {
      for (const [id, agent] of [...this.known]) {
        const agents = this.ctx.get('agents');
        if (agents !== undefined && agents.get(id as SessionId) !== agent) {
          this.forget(id);
          continue;
        }
        const rootId = await this.rootIdOf(agent);
        if (rootId === undefined || this.sessionChoice(rootId) !== 'pstack') {
          this.disposeState(id);
        } else if (!this.states.has(id)) {
          this.apply(agent, this.children.get(id));
        }
      }
    })().finally(() => { this.reconciling = undefined; });
    return this.reconciling;
  }

  private apply(agent: Agent, pending: PendingChild | undefined): void {
    if (this.states.has(agent.id)) return;
    const disposers: Array<() => void> = [];
    const add = (dispose: () => void) => disposers.push(dispose);

    add(agent.ctx.systemPrompt.section({
      name: 'pstack:mode',
      order: 500,
      interpolate: false,
      text: () => this.promptText(),
    }));

    if (pending !== undefined && pending.type !== 'general-purpose') {
      add(agent.ctx.systemPrompt.section({
        name: 'pstack:persona',
        order: 501,
        interpolate: false,
        text: () => this.personaText(pending.type),
      }));
    }

    add(agent.ctx.skills.registerProvider(control => new FileSystemSkillProvider(agent.ctx, control, {
      providerName: 'pstack',
      includeDefaultRoots: false,
      watch: false,
      bundledSkillDir: SKILL_ROOT,
    })));

    add(agent.ctx.tools.register(this.createSubagentTool()));
    add(agent.ctx.tools.register(this.createInterruptTool()));
    add(agent.ctx.tools.restrict({
      deny: ['subagent', 'subagent_fork', 'list_subagent_models', 'interrupt_agent'],
    }));

    const readonly = pending?.readonly === true;
    if (readonly || pending?.type === 'comment-sicko') {
      add(agent.ctx.tools.restrict({ deny: ['write', 'edit', 'apply_patch'] }));
    }
    if (readonly) setSandboxMode(agent.session, 'read-only');

    this.states.set(agent.id, { agent, disposers });
  }

  private promptText(): string {
    const roles = normalizePstackRoles(this.config.pstackRoles.get());
    const table = PSTACK_ROLES.map(role => `${role.id} (${role.label}):\n${roles[role.id]
      .map((seat, index) => `  - ${roleSeatText(role.id, seat, index)}`)
      .join('\n')}`).join('\n');
    return [
      'PStack mode is active for this session.',
      'Delegate with pstack_subagent. The native subagent, subagent_fork, list_subagent_models and interrupt_agent tools are disabled in this session; use pstack_interrupt to stop a child.',
      'pstack_subagent(role, seat?, type?, readonly?, reasoning_effort?, description, prompt): role selects the model seat from the table below; a role with more than one seat requires seat (1-based); type is general-purpose, poteto-agent, or comment-sicko; readonly adds the read-only sandbox. Model and provider are chosen from the table, never passed by the caller.',
      `PStack roles and seats:\n${table}`,
      `The bundled pstack skills are at ${SKILL_ROOT}. Users trigger skills with /name. To run another pstack skill from a workflow, read <skill-root>/<name>/SKILL.md; pstack skills stay out of the model-invoked skill catalog.`,
    ].join('\n\n');
  }

  private personaText(type: PstackAgentType): string {
    if (type === 'poteto-agent') {
      return `Read ${SKILL_ROOT}/poteto-mode/SKILL.md in full, including its Principles section, before any work.`;
    }
    if (type === 'comment-sicko') {
      const brief = readBrief(`${SKILL_ROOT}/no-comments/references/comment-sicko.md`);
      return brief === undefined
        ? 'You are the pstack comment-sicko reviewer. Review comments and report deletion targets; do not write application code.'
        : brief;
    }
    return '';
  }

  private disposeState(id: string): void {
    const state = this.states.get(id);
    if (state === undefined) return;
    this.states.delete(id);
    for (const dispose of state.disposers.reverse()) {
      try { dispose(); } catch { }
    }
  }

  private forget(id: string): void {
    this.disposeState(id);
    this.known.delete(id);
    this.rootIds.delete(id);
    this.children.delete(id);
  }

  handleDisposed(agent: Agent): void {
    if (this.known.get(agent.id) === agent) this.forget(agent.id);
  }

  dispose(): void {
    for (const id of [...this.states.keys()]) this.disposeState(id);
    this.known.clear();
    this.rootIds.clear();
    this.children.clear();
  }

  private createSubagentTool(): ToolDefinition {
    return {
      name: PSTACK_SUBAGENT_TOOL,
      host: 'independent',
      description: 'Start a fresh pstack subagent with a configured role/seat, persona type, and optional read-only sandbox. Use this instead of the native subagent tools in PStack mode.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          description: { type: 'string', description: 'A short 3-5 word task label.' },
          prompt: { type: 'string', description: 'The complete, self-contained task for the child.' },
          role: { type: 'string', enum: [...PSTACK_ROLES.map(item => item.id)], description: 'The pstack model role.' },
          seat: { type: 'integer', minimum: 1, description: '1-based seat within the role. Required when the role has more than one seat.' },
          type: { type: 'string', enum: [...PSTACK_AGENT_TYPES], description: 'Child persona: general-purpose (default), poteto-agent, or comment-sicko.' },
          readonly: { type: 'boolean', description: 'Add the read-only file-tool and sandbox policy.' },
          reasoning_effort: { type: 'string', description: 'Optional effort override for this call; the provider and model still come from the role seat.' },
          name: { type: 'string', description: 'Optional child name, unique among the parent children.' },
        },
        required: ['description', 'prompt', 'role'],
      },
      output: textOutput<PstackActivationResult>({
        type: 'object',
        additionalProperties: false,
        properties: {
          kind: { type: 'string', enum: ['activation'] },
          name: { type: 'string' },
          notice: { type: 'string' },
        },
        required: ['kind', 'name'],
      }, renderActivation),
      isConcurrencySafe: () => true,
      execute: (rawArgs, exec) => this.delegate(rawArgs, exec),
    };
  }

  private createInterruptTool(): ToolDefinition {
    return {
      name: PSTACK_INTERRUPT_TOOL,
      host: 'independent',
      description: 'Stop the current turn of one child agent, addressed by its name from list_agents or its Session id.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          agent: { type: 'string', description: 'The child name from list_agents or its Session id.' },
        },
        required: ['agent'],
      },
      output: textOutput<{ accepted: boolean }>({
        type: 'object',
        additionalProperties: false,
        properties: { accepted: { type: 'boolean' } },
        required: ['accepted'],
      }, value => value.accepted ? 'interrupt requested for the child' : 'interrupt not requested'),
      isConcurrencySafe: () => true,
      execute: async (rawArgs, exec) => {
        if (exec.agent === undefined) throw new Error('pstack_interrupt requires a calling Agent');
        if (typeof rawArgs !== 'object' || rawArgs === null || Array.isArray(rawArgs)) throw new Error('arguments must be an object');
        const target = textArg((rawArgs as Record<string, unknown>).agent, 'agent', true)!;
        const subagents = this.ctx.get('subagents');
        if (subagents === undefined) throw new Error('the subagents service is not available');
        const targetId = await subagents.resolveName(exec.agent, target, exec.signal);
        subagents.interrupt(targetId, { kind: 'ancestor', agent: exec.agent });
        return { accepted: true };
      },
    };
  }

  private async delegate(rawArgs: unknown, exec: ToolRunContext): Promise<PstackActivationResult> {
    if (exec.agent === undefined) throw new Error('pstack_subagent requires a calling Agent');
    const args = parseDelegationArgs(rawArgs);
    const roles = normalizePstackRoles(this.config.pstackRoles.get());
    const seats = roles[args.role];
    if (seats.length > 1 && args.seat === undefined) {
      throw new Error(`role "${args.role}" has ${seats.length} seats; pass seat from 1 to ${seats.length}`);
    }
    const seatIndex = (args.seat ?? 1) - 1;
    if (seatIndex < 0 || seatIndex >= seats.length) {
      throw new Error(`seat ${args.seat} is out of range for role "${args.role}" (1..${seats.length})`);
    }
    const seat = seats[seatIndex]!;
    const rootId = await this.rootIdOf(exec.agent);
    if (rootId === undefined) throw new Error('cannot resolve the root session for pstack_subagent');

    const route = await this.resolveRoute(seat, args.reasoningEffort, exec.signal, exec.agent);
    const childId = randomUUID() as SessionId;
    this.children.set(childId, {
      rootId,
      role: args.role,
      seat: seatIndex + 1,
      type: args.type,
      readonly: args.readonly,
    });

    const subagents = this.ctx.get('subagents');
    if (subagents === undefined) {
      this.children.delete(childId);
      throw new Error('the subagents service is not available');
    }
    const provider = subagents.getProvider('spawn');
    if (provider === undefined) {
      this.children.delete(childId);
      throw new Error('the spawn subagent provider is not registered');
    }
    const maxDepth = provider.capabilities.depthLimit ? subagents.resolveMaxDepth(2) : undefined;
    try {
      const activation = await subagents.startActivation({
        provider: 'spawn',
        label: args.description,
        prompt: [{ type: 'text', text: args.prompt }],
        parent: exec.agent,
        signal: exec.signal,
        delivery: 'parent',
        childId,
        ...(args.name === undefined ? {} : { name: args.name }),
        ...(route.route === undefined ? {} : { agentOptions: route.route }),
        ...(maxDepth === undefined ? {} : { maxDepth }),
      });
      return { kind: 'activation', name: activation.name, ...(route.notice === undefined ? {} : { notice: route.notice }) };
    } catch (error) {
      this.children.delete(childId);
      throw error;
    }
  }

  private async resolveRoute(
    seat: PstackSeat, override: string | undefined, signal: AbortSignal, parent: Agent,
  ): Promise<{ route?: AgentOptions; notice?: string }> {
    if (seat.inherit) {
      if (override === undefined) return {};
      const current = parent.model.current() as { provider?: string; model?: string };
      const route = current.provider !== undefined && current.model !== undefined
        ? { provider: current.provider, model: current.model, reasoningEffort: override as ReasoningEffortId }
        : { reasoningEffort: override as ReasoningEffortId };
      try {
        const llm = this.ctx.get('llm') as LlmLike | undefined;
        if (llm !== undefined && current.provider !== undefined && current.model !== undefined) {
          await llm.resolveCallConfig(route as { provider: string; model: string; reasoningEffort?: string }, signal);
        }
      } catch (error) {
        throw new Error(`reasoning_effort "${override}" is not supported by the parent model: ${String(error)}`);
      }
      return { route };
    }
    const route = {
      provider: seat.provider,
      model: seat.model,
      ...(override !== undefined ? { reasoningEffort: override as ReasoningEffortId }
        : seat.effort === '' ? {} : { reasoningEffort: seat.effort as ReasoningEffortId }),
    };
    const llm = this.ctx.get('llm') as LlmLike | undefined;
    if (llm === undefined) return { notice: `PStack route unavailable for ${seat.provider}/${seat.model}: model catalog unavailable; started on the parent model.` };
    let models: readonly { id: string }[];
    try {
      models = await llm.listModels(seat.provider);
    } catch {
      return { notice: `PStack route unavailable for ${seat.provider}/${seat.model}: provider catalog failed; started on the parent model.` };
    }
    if (!models.some(item => item.id === seat.model)) {
      return { notice: `PStack route unavailable for ${seat.provider}/${seat.model}: model not in the current catalog; started on the parent model.` };
    }
    try {
      await llm.resolveCallConfig(route as { provider: string; model: string; reasoningEffort?: string }, signal);
    } catch (error) {
      if (override !== undefined) {
        throw new Error(`reasoning_effort "${override}" is not supported by ${seat.provider}/${seat.model}: ${String(error)}`);
      }
      return { notice: `PStack route unavailable for ${seat.provider}/${seat.model}${seat.effort === '' ? '' : ` ${seat.effort}`}: route rejected (${String(error)}); started on the parent model.` };
    }
    return { route };
  }
}
