import { ToolArgsError, defineTool } from '@deepseek-ai/dsh-tools';
import { FORM_GATE_UNIT, QUESTION_TYPES, pendingFormOf, validateRound } from './form-model.js';
import { createSkillProvider, loadSkills } from './skill-provider.js';

const name = 'tool-grilling-form';
const inject = ['tools'];

const SHOWN_MESSAGE = "The form with this round's questions is now shown in the conversation and this turn has ended. The user has not answered yet: they answer in their own composer, and their answers arrive later as their next user message, one block per round — a line with just the question number (\"1.\") and then one \"- \" line per chosen option or typed text. Do not wait for it, do not treat this as an answer, and do not write the questions in prose as well.";

/**
 * @typedef {object} ProjectionHandle
 * @property {(session: unknown) => unknown} stateOf 读这个单元的当前状态。
 */

/**
 * @typedef {object} SessionProjectionService
 * @property {(definition: unknown) => Promise<ProjectionHandle>} register 注册一个投影单元，句柄异步交回。
 */

/**
 * @param {unknown} config - loader 交给插件行的 config。
 * @returns {void}
 */
function assertNoConfig(config) {
  if (config === undefined || config === null) return;
  if (typeof config !== 'object' || Array.isArray(config)) {
    throw new TypeError(name + ': config must be an object');
  }
  const unknown = Object.keys(config);
  if (unknown.length > 0) {
    throw new TypeError(name + ': unknown config key(s) ' + unknown.map((key) => JSON.stringify(key)).join(', ') + '; this row takes no config');
  }
}

/**
 * @param {import('./form-model.js').FormCall} pending - 还在等作答的那张表。
 * @returns {string} 拦下时的说明。
 */
function gateMessage(pending) {
  const asked = pending.questions.map((question, index) => (index + 1) + '. ' + question).join(' ');
  return "An earlier form is still waiting for the user's answer, so this round was not shown. It asked: "
    + asked
    + ' If these questions replace it, call again with replace: true — the earlier form turns read-only. If they are additional, stop now and ask them after the user has answered; do not write them as prose.';
}

/**
 * @param {import('@deepseek-ai/cordis').Context} ctx - 宿主插件上下文（tools 由本行的 inject 声明）。
 * @param {unknown} config - loader 交给插件行的 config；这一行不收任何键。
 * @returns {Promise<void>}
 */
async function apply(ctx, config) {
  assertNoConfig(config);
  /** 闸门那个单元的读句柄；投影服务不在、或句柄还没交回时按没有算（闸门少一层，工具照常投）。
   * @type {ProjectionHandle|undefined} */
  let gateHandle;
  const binding = ctx.inject(['sessionProjections'], async (scoped) => {
    const projections = /** @type {SessionProjectionService} */ (scoped.get('sessionProjections'));
    gateHandle = await projections.register(FORM_GATE_UNIT);
    return () => { gateHandle = undefined; };
  });
  ctx.inject(['skills'], (scoped) => scoped.skills.registerProvider(
    () => createSkillProvider(loadSkills(undefined, ['retro'])),
  ));
  /** @type {Map<object, () => void>} */
  const agentSkillDisposers = new Map();
  /** @param {{ ctx: import('@deepseek-ai/cordis').Context }} agent - 新挂上的 agent。 */
  const registerAgentSkills = (agent) => {
    if (agentSkillDisposers.has(agent)) return;
    const skills = /** @type {import('@deepseek-ai/dsh-skill').SkillRegistry|undefined} */ (agent.ctx.get('skills'));
    if (skills === undefined) return;
    agentSkillDisposers.set(agent, skills.registerProvider(() => createSkillProvider(loadSkills())));
  };
  /** @param {{ ctx: import('@deepseek-ai/cordis').Context }} agent - 正在退场的 agent。 */
  const unregisterAgentSkills = (agent) => {
    const dispose = agentSkillDisposers.get(agent);
    if (dispose === undefined) return;
    agentSkillDisposers.delete(agent);
    dispose();
  };
  ctx.on('agent/created', ({ agent }) => { registerAgentSkills(agent); });
  ctx.on('agent/disposed', ({ agent }) => { unregisterAgentSkills(agent); });
  const agents = /** @type {{ list: () => { ctx: import('@deepseek-ai/cordis').Context }[] }|undefined} */ (ctx.get('agents'));
  if (agents !== undefined) for (const agent of agents.list()) registerAgentSkills(agent);
  ctx.effect(() => () => {
    for (const dispose of agentSkillDisposers.values()) dispose();
    agentSkillDisposers.clear();
  });
  if (ctx.get('sessionProjections') !== undefined) await binding;
  /** 那张投出去还没等到作答的表；拿不到句柄或拿不到会话时按没有算。
   * @param {{ agent?: { session?: unknown } }} exec - 执行上下文；只有会话那一件是这里要的。
   * @returns {import('./form-model.js').FormCall|null} 待答的那张表。 */
  const pendingForm = (exec) => {
    const session = exec.agent === undefined ? undefined : exec.agent.session;
    if (session === undefined || gateHandle === undefined) return null;
    return pendingFormOf(gateHandle.stateOf(session));
  };
  ctx.tools.register(defineTool({
    name: 'grilling_form',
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
  }));
}

export { apply, inject, name };
