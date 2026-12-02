import { createUserMessage } from '@deepseek-ai/dsh-llm';
import type { ContentBlock, ContextFormed } from '@deepseek-ai/dsh-llm';
import type { PreStepDecision } from '@deepseek-ai/dsh-agent';
import type { Session, UserMessage } from '@deepseek-ai/dsh-session';
import type { ToolExecution, ToolExecutionResult } from '@deepseek-ai/dsh-tools';
import type { Context } from '@deepseek-ai/cordis';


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
    + 'batched with your next tool calls.';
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
  toolCall(session: Session): void;
  step(session: Session, freshInput: boolean): UserMessage | null;
}

export interface NudgeOptions {
  readThreshold: () => number;
  readProseResets: () => boolean;
  readSummaryOnly: () => boolean;
  readEnabled: (session: Session) => boolean;
}

export function createNudgeController(options: NudgeOptions): NudgeController {
  const counts = new WeakMap<Session, number>();

  return {
    notify(session) {
      counts.set(session, 0);
    },
    prose(session) {
      if (!options.readProseResets()) return;
      counts.set(session, 0);
    },
    toolCall(session) {
      if (!options.readEnabled(session) || options.readThreshold() <= 0) {
        counts.delete(session);
        return;
      }
      counts.set(session, (counts.get(session) ?? 0) + 1);
    },
    step(session, freshInput) {
      if (!options.readEnabled(session)) {
        counts.set(session, 0);
        return null;
      }
      const threshold = options.readThreshold();
      if (freshInput || threshold <= 0) {
        counts.set(session, 0);
        return null;
      }
      const count = counts.get(session) ?? 0;
      if (count < threshold) return null;
      counts.set(session, 0);
      return createUserMessage({
        content: [{ type: 'text', text: renderNudge(count, options.readSummaryOnly()) }],
        source: { ...NUDGE_SOURCE, form: 'notice', summary: nudgeSummary(count) },
      });
    },
  };
}

export function isSubagentSession(session: Session): boolean {
  return session.header.origin === 'subagent';
}

export function installNudge(ctx: Context, controller: NudgeController, toolName: string): void {
  ctx.on('tools/result', (exec: Readonly<ToolExecution>, result: Readonly<ToolExecutionResult>): undefined => {
    if (result.isError && result.error.info?.code === 'ABORTED_BEFORE_DISPATCH') return undefined;
    const session = exec.agent?.session;
    if (session !== undefined && !isSubagentSession(session)) {
      if (exec.name === toolName && !result.isError) controller.notify(session);
      else if (exec.parent === undefined) controller.toolCall(session);
    }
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
