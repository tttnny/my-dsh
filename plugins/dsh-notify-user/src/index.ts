import { defineTool } from '@deepseek-ai/dsh-tools';
import { AgentToolRegistry } from '@deepseek-ai/dsh-tools/pipeline';
import type { ToolDefinition } from '@deepseek-ai/dsh-tools';
import type { Context } from '@deepseek-ai/cordis';
import type { Agent } from '@deepseek-ai/dsh-agent';
import type { Session } from '@deepseek-ai/dsh-session';
import type {} from '@deepseek-ai/dsh-settings';
import type {} from '@deepseek-ai/dsh-commands';
import { isEnabledFor, nudgeAfterOf, type PluginConfig } from './config.js';
import { createNudgeController, createNudgeMessage, installNudge, isSubagentSession } from './nudge.js';
import { NOTIFY_TOOL_NAME, SUMMARY_ONLY_FIELD } from './shared/config.js';
import { parseUpdate } from './client/row-model.js';


export const name = 'dsh-notify-user';

export const inject = ['tools', 'agents'];

export { Config, summaryRenderOf } from './config.js';

declare module '@deepseek-ai/cordis' {
  interface Events {
    'loader/volatile-update'(paths: readonly (readonly string[])[]): void;
  }
}

const TITLE_PARAMETER = {
  type: 'string',
  description: "One line the user can take in at a glance: the conclusion or current phase, in the user's language, under 60 characters, plain text.",
} as const;

const MESSAGE_PARAMETER = {
  type: 'string',
  required: true,
  description: "The details behind the title, without repeating it: a short paragraph plus a few bullet points of light Markdown, in the user's language, under 1000 characters.",
} as const;

const OUTPUT_SCHEMA = {
  type: 'object' as const,
  additionalProperties: false,
  properties: {
    ok: {
      type: 'boolean' as const,
      description: 'Whether the update was recorded.',
    },
  },
};

const outputOf = (summaryOnly: boolean) => ({
  schema: OUTPUT_SCHEMA,
  render: () => [{ type: 'text' as const, text: 'Update shown in the conversation.' }],
  presentationMeta: (args: unknown) => {
    const update = parseUpdate(args);
    return {
      dshNotifyUser: true,
      format: summaryOnly ? ('summary' as const) : ('structured' as const),
      message: update?.message ?? '',
      ...update?.title === undefined ? {} : { title: update.title },
    };
  },
});

const DETAILED_DESCRIPTION = 'Send the user a short progress update without ending your turn. Use it when you have been working through several tool calls, when you finish a stage or change direction, or when you find something the user should know before you finish. Do not use it for the final answer: findings that belong in the reply still go in the reply.';

const SUMMARY_ONLY_DESCRIPTION = 'Send the user a one-line progress update without ending your turn. Use it when you have been working through several tool calls, when you finish a stage or change direction, or when you find something the user should know before you finish. Write only the title: one line the user can take in at a glance. Do not use it for the final answer: findings that belong in the reply still go in the reply.';

function notifyTool(summaryOnly: boolean): ToolDefinition {
  return defineTool({
    name: NOTIFY_TOOL_NAME,
    description: summaryOnly ? SUMMARY_ONLY_DESCRIPTION : DETAILED_DESCRIPTION,
    parameters: summaryOnly
      ? { title: { ...TITLE_PARAMETER, required: true } }
      : { title: TITLE_PARAMETER, message: MESSAGE_PARAMETER },
    output: outputOf(summaryOnly),
    isConcurrencySafe: () => true,
    async execute() {
      return { ok: true };
    },
  });
}

export function apply(ctx: Context, config: PluginConfig): void {
  const enabledIn = (session: Session): boolean => !isSubagentSession(session) && isEnabledFor(config, session.header.id);

  const controller = createNudgeController({
    readThreshold: mode => nudgeAfterOf(config, mode),
    readSummaryOnly: () => config.summaryOnly.get(),
    readEnabled: enabledIn,
  });
  installNudge(ctx, controller, NOTIFY_TOOL_NAME);

  const registry = new AgentToolRegistry();
  let disposeTool = registry.register(notifyTool(config.summaryOnly.get()));
  ctx.effect(() => () => disposeTool());
  ctx.tools.include(registry);
  const sync = (agent: Agent): void => registry.set(agent, enabledIn(agent.session) ? [NOTIFY_TOOL_NAME] : []);
  const syncAll = (): void => { for (const agent of ctx.agents.list()) sync(agent); };
  ctx.on('agent/created', ({ agent }) => { sync(agent); });
  syncAll();

  ctx.on('loader/volatile-update', (paths) => {
    if (paths.some(path => path[0] === SUMMARY_ONLY_FIELD)) {
      disposeTool();
      disposeTool = registry.register(notifyTool(config.summaryOnly.get()));
    }
    if (paths.some(path => path[0] === 'defaultEnabled' || path[0] === 'sessionOverrides')) syncAll();
  });

  ctx.inject(['settings'], (scoped) => {
    scoped.effect(() => scoped.settings.configure({ auto: false }, ctx.fiber));
  });

  ctx.inject(['commands'], (scoped) => {
    scoped.effect(() => scoped.commands.register({
      name: 'nudge',
      description: 'Ask the model to send a progress update now',
      handler: (invocation) => {
        const { agent } = invocation;
        const session = agent.session;
        if (isSubagentSession(session)) return { kind: 'error', text: 'Subagent sessions do not send progress updates.' };
        if (!enabledIn(session)) return { kind: 'error', text: 'Proactive updates are off for this session.' };
        if (agent.status !== 'running') return { kind: 'error', text: 'No turn is running.' };
        agent.inbox.append('next-step', createNudgeMessage(0, config.summaryOnly.get(), true));
        controller.notify(session);
        return { kind: 'success' };
      },
    }), 'dsh-notify-user: nudge command');
  });
}
