import { ToolArgsError, defineTool } from '@deepseek-ai/dsh-tools';
import type { Context } from '@deepseek-ai/cordis';
import type {
  SkillCandidate, SkillProvider, SkillProviderControl, SkillProviderObservation, SkillRegistry,
} from '@deepseek-ai/dsh-skill';
import {
  Config, FORM_TOOL_FIELD, GRILLING_SKILL_FIELD, PLUGIN_NAME, assertKnownConfig, configOn,
} from './config.ts';
import type { PluginConfig } from './config.ts';
import { FORM_GATE_UNIT, QUESTION_TYPES, TOOL_NAME, pendingFormOf, validateRound } from './form-model.js';
import type { FormCall } from './form-model.js';
import { createSkillProvider, loadSkills } from './skill-provider.js';

export { Config };

export const name = PLUGIN_NAME;

export const inject = ['tools'];

const GRILLING_SKILL = 'grilling';

const SHOWN_MESSAGE = "The form with this round's questions is now shown in the conversation and this turn has ended. The user has not answered yet: they answer in their own composer, and their answers arrive later as their next user message, one block per round — a line with just the question number (\"1.\") and then one \"- \" line per chosen option or typed text. Do not wait for it, do not treat this as an answer, and do not write the questions in prose as well.";

interface ProjectionHandle {
  stateOf(session: unknown): unknown;
}

interface SessionProjectionService {
  register(definition: unknown): Promise<ProjectionHandle>;
}

interface AgentLike {
  ctx: Context;
}

declare module '@deepseek-ai/cordis' {
  interface Events {
    'loader/volatile-update'(paths: readonly (readonly string[])[]): void;
  }
}

function touches(paths: readonly (readonly string[])[], field: string): boolean {
  return paths.some((path) => path[0] === field);
}

function gateMessage(pending: FormCall): string {
  const asked = pending.questions.map((question, index) => (index + 1) + '. ' + question).join(' ');
  return "An earlier form is still waiting for the user's answer, so this round was not shown. It asked: "
    + asked
    + ' If these questions replace it, call again with replace: true — the earlier form turns read-only. If they are additional, stop now and ask them after the user has answered; do not write them as prose.';
}

function agentSkillProvider(config: PluginConfig | undefined): SkillProvider {
  const definitions = createSkillProvider(loadSkills());
  const available = (skill: string): boolean => skill !== GRILLING_SKILL || configOn(config, GRILLING_SKILL_FIELD);
  return {
    name: definitions.name,
    async list(options) {
      const listed = await definitions.list(options);
      const candidates = Array.isArray(listed) ? listed : (listed as SkillProviderObservation).candidates;
      return candidates.filter((candidate: SkillCandidate) => available(candidate.name));
    },
    async get(candidate, options) {
      if (!available(candidate.name)) return undefined;
      return definitions.get(candidate, options);
    },
  };
}

function formTool(pendingForm: (exec: { agent?: { session?: unknown } }) => FormCall | null) {
  return defineTool({
    name: TOOL_NAME,
    description: "Put this round's questions to the user as a form, then end your turn. Make it the round's only tool call. If new information changes questions already shown and unanswered, call again with replace: true instead of waiting for the user to fill them.",
    parameters: {
      questions: {
        type: 'array',
        required: true,
        description: "This round's questions, in order.",
        items: {
          type: 'object',
          additionalProperties: true,
          properties: {
            question: {
              type: 'string',
              required: true,
              description: 'The specific question to ask the user.',
            },
            detail: {
              type: 'string',
              description: 'Explain the background of the question.',
            },
            type: {
              type: 'string',
              enum: [...QUESTION_TYPES],
              description: 'How the question is answered: single, multi, or free.',
            },
            options: {
              type: 'array',
              description: 'Optional choices to show the user. If you recommend one, put it first and append "(Recommended)" to that label.',
              items: {
                type: 'object',
                additionalProperties: true,
                properties: {
                  label: {
                    type: 'string',
                    required: true,
                    description: 'Short user-facing option label.',
                  },
                  description: {
                    type: 'string',
                    description: 'Explaining the tradeoff or impact.',
                  },
                },
              },
            },
          },
        },
      },
      replace: {
        type: 'boolean',
        description: 'Whether this round replaces the earlier unanswered form.',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          ok: {
            type: 'boolean',
            description: 'Whether the form was shown.',
          },
          message: {
            type: 'string',
            description: 'What happened.',
          },
        },
      },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    async execute(args, exec) {
      const violations = validateRound(args.questions);
      if (violations.length > 0) throw new ToolArgsError(violations);

      const pending = pendingForm(exec);
      if (pending !== null && args.replace !== true) return { ok: false, message: gateMessage(pending) };

      exec.concludeTurn();
      return { ok: true, message: SHOWN_MESSAGE };
    },
  });
}

export async function apply(ctx: Context, config: PluginConfig): Promise<void> {
  assertKnownConfig(config);
  let gateHandle: ProjectionHandle | undefined;
  const binding = ctx.inject(['sessionProjections'], async (scoped) => {
    const projections = scoped.get('sessionProjections') as SessionProjectionService;
    gateHandle = await projections.register(FORM_GATE_UNIT);
    return () => { gateHandle = undefined; };
  });
  ctx.inject(['skills'], (scoped) => {
    const skills = scoped.get('skills') as { registerProvider(create: () => SkillProvider): () => void };
    return skills.registerProvider(() => createSkillProvider(loadSkills(undefined, ['retro'])));
  });
  ctx.inject(['settings'], (scoped) => {
    const settings = scoped.get('settings') as { configure(presentation: { auto?: boolean }, owner?: unknown): () => void };
    scoped.effect(() => settings.configure({ auto: false }, ctx.fiber), PLUGIN_NAME + ': settings page policy');
  });
  const agentSkillDisposers = new Map<AgentLike, () => void>();
  const skillControls = new Set<SkillProviderControl>();
  const registerAgentSkills = (agent: AgentLike): void => {
    if (agentSkillDisposers.has(agent)) return;
    const skills = agent.ctx.get('skills') as SkillRegistry | undefined;
    if (skills === undefined) return;
    let control: SkillProviderControl | undefined;
    const dispose = skills.registerProvider((registration) => {
      control = registration;
      return agentSkillProvider(config);
    });
    if (control !== undefined) skillControls.add(control);
    agentSkillDisposers.set(agent, () => {
      if (control !== undefined) skillControls.delete(control);
      dispose();
    });
  };
  const unregisterAgentSkills = (agent: AgentLike): void => {
    const dispose = agentSkillDisposers.get(agent);
    if (dispose !== undefined) dispose();
  };
  const onAgentEvent = ctx.on as unknown as (event: string, listener: (payload: { agent: AgentLike }) => void) => unknown;
  onAgentEvent('agent/created', ({ agent }) => { registerAgentSkills(agent); });
  onAgentEvent('agent/disposed', ({ agent }) => { unregisterAgentSkills(agent); });
  const agents = ctx.get('agents') as { list(): AgentLike[] } | undefined;
  if (agents !== undefined) for (const agent of agents.list()) registerAgentSkills(agent);
  ctx.effect(() => () => {
    for (const dispose of [...agentSkillDisposers.values()]) dispose();
    agentSkillDisposers.clear();
    skillControls.clear();
  });
  if (ctx.get('sessionProjections') !== undefined) await binding;
  const pendingForm = (exec: { agent?: { session?: unknown } }): FormCall | null => {
    const session = exec.agent === undefined ? undefined : exec.agent.session;
    if (session === undefined || gateHandle === undefined) return null;
    return pendingFormOf(gateHandle.stateOf(session));
  };
  let disposeFormTool: (() => void) | undefined;
  const syncFormTool = (): void => {
    if (!configOn(config, FORM_TOOL_FIELD)) {
      if (disposeFormTool === undefined) return;
      disposeFormTool();
      disposeFormTool = undefined;
      return;
    }
    if (disposeFormTool !== undefined) return;
    disposeFormTool = ctx.tools.register(formTool(pendingForm));
  };
  ctx.effect(() => () => {
    if (disposeFormTool === undefined) return;
    disposeFormTool();
    disposeFormTool = undefined;
  });
  syncFormTool();
  ctx.on('loader/volatile-update', (paths) => {
    if (touches(paths, FORM_TOOL_FIELD)) syncFormTool();
    if (!touches(paths, GRILLING_SKILL_FIELD)) return;
    for (const control of skillControls) control.invalidate();
  });
}
