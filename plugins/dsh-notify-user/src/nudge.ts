import { createUserMessage } from '@deepseek-ai/dsh-llm';
import type { ContentBlock, ContextFormed } from '@deepseek-ai/dsh-llm';
import type { PreStepDecision } from '@deepseek-ai/dsh-agent';
import type { Session, UserMessage } from '@deepseek-ai/dsh-session';
import { RUN_CODE_NAME } from '@deepseek-ai/dsh-tools';
import type { ToolExecution, ToolExecutionResult } from '@deepseek-ai/dsh-tools';
import type { Context } from '@deepseek-ai/cordis';
import { isSubagent, type NudgeMode } from './shared/config.ts';


declare module '@deepseek-ai/dsh-llm' {
  interface MessageSourceMap {
    'notify-user-nudge': { kind: 'notify-user-nudge' } & ContextFormed;
  }
}

const NUDGE_SOURCE = { kind: 'notify-user-nudge' } as const;

export function renderNudge(count: number, summaryOnly = false): string {
  const head = `You have gone ${String(count)} tool calls without a notify_user update — the user has seen no progress from you since. `;
  if (summaryOnly) {
    return head + 'Send one now: a one-line title with what you have concluded so far, batched with your next tool calls.';
  }
  return head
    + 'Send one now: a one-line title with what you have concluded so far, and a structured, chat-style message '
    + '(a well structured paragraph with a few bullet points, under ~1000 characters) with the details and what you will do next, '
    + 'batched with your next tool calls. '
    + 'Write it in Markdown: use a blank line between paragraphs (a single newline is not a paragraph break), and start each bullet point with "- ".';
}

export function hasProse(content: readonly ContentBlock[]): boolean {
  return content.some(block => block.type === 'text' && block.text.trim() !== '');
}

export function nudgeSummary(count: number): string {
  return `${String(count)} tool calls without a notify_user update`;
}

export interface NudgeController {
  notify(session: Session): void;
  prose(session: Session): void;
  toolCall(session: Session, mode: NudgeMode): void;
  step(session: Session, freshInput: boolean): UserMessage | null;
}

export interface NudgeOptions {
  readThreshold: (mode: NudgeMode) => number;
  readProseResets: () => boolean;
  readSummaryOnly: () => boolean;
  readEnabled: (session: Session) => boolean;
}

export function createNudgeController(options: NudgeOptions): NudgeController {
  const counts = new WeakMap<Session, Record<NudgeMode, number>>();
  const modes: readonly NudgeMode[] = ['ptc', 'native'];

  return {
    notify(session) {
      counts.delete(session);
    },
    prose(session) {
      if (!options.readProseResets()) return;
      counts.delete(session);
    },
    toolCall(session, mode) {
      if (!options.readEnabled(session)) {
        counts.delete(session);
        return;
      }
      const current = counts.get(session) ?? { ptc: 0, native: 0 };
      current[mode] = options.readThreshold(mode) > 0 ? current[mode] + 1 : 0;
      counts.set(session, current);
    },
    step(session, freshInput) {
      if (freshInput || !options.readEnabled(session)) {
        counts.delete(session);
        return null;
      }
      const current = counts.get(session);
      if (current === undefined) return null;
      let count = 0;
      for (const mode of modes) {
        const threshold = options.readThreshold(mode);
        if (threshold <= 0) current[mode] = 0;
        else if (current[mode] >= threshold) count = Math.max(count, current[mode]);
      }
      if (count === 0) return null;
      counts.delete(session);
      return createUserMessage({
        content: [{ type: 'text', text: renderNudge(count, options.readSummaryOnly()) }],
        source: { ...NUDGE_SOURCE, form: 'notice', summary: nudgeSummary(count) },
      });
    },
  };
}

export function isSubagentSession(session: Session): boolean {
  return isSubagent({
    origin: session.header.origin,
    delegationDepth: session.header.delegationDepth,
  });
}

export function installNudge(ctx: Context, controller: NudgeController, toolName: string): void {
  const seen = new WeakSet<ToolExecution['token']>();
  ctx.on('tools/result', (exec: Readonly<ToolExecution>, result: Readonly<ToolExecutionResult>): undefined => {
    if (result.isError && result.error.info?.code === 'ABORTED_BEFORE_DISPATCH') return undefined;
    const session = exec.agent?.session;
    if (session === undefined || isSubagentSession(session) || seen.has(exec.token)) return undefined;
    seen.add(exec.token);
    if (exec.name === toolName && !result.isError) controller.notify(session);
    else if (exec.parent === undefined) controller.toolCall(session, exec.name === RUN_CODE_NAME ? 'ptc' : 'native');
    return undefined;
  });

  ctx.on('session/event', (session, event): void => {
    if (isSubagentSession(session)) return;
    if (event.type !== 'assistant/message') return;
    if (!hasProse(event.data.message.content)) return;
    controller.prose(session);
  });

  ctx.on('agent/pre-step', async ({ agent, messages, step }, next): Promise<PreStepDecision> => {
    if (isSubagentSession(agent.session)) return next();
    const downstream = await next();
    if (downstream.kind !== 'enter') return downstream;
    const freshInput = step === 1 || messages.some((message) => message.source.kind === 'user');
    const notice = controller.step(agent.session, freshInput);
    if (notice === null) return downstream;
    return { ...downstream, messages: [...downstream.messages, notice] };
  });
}
