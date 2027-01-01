import { createUserMessage } from '@deepseek-ai/dsh-llm';
import type { ContentBlock, ContextFormed } from '@deepseek-ai/dsh-llm/types';
import type { PreStepDecision } from '@deepseek-ai/dsh-agent';
import type { Session, UserMessage } from '@deepseek-ai/dsh-session';
import { RUN_CODE_NAME } from '@deepseek-ai/dsh-tools';
import type { ToolExecution, ToolExecutionResult } from '@deepseek-ai/dsh-tools';
import type { Context } from '@deepseek-ai/cordis';
import { NUDGE_SOURCE_KIND, isSubagent, type NudgeMode } from './shared/config.ts';


declare module '@deepseek-ai/dsh-llm/types' {
  interface MessageSourceMap {
    'notify-user-nudge': { kind: 'notify-user-nudge'; count?: number; manual?: true } & ContextFormed;
  }
}

const NUDGE_SOURCE = { kind: NUDGE_SOURCE_KIND } as const;

export function renderNudge(count: number, summaryOnly = false): string {
  const head = `You have gone ${String(count)} tool calls without a notify_user update. `;
  return head + (summaryOnly
    ? 'Call notify_user now with a one-line title; you can batch it with your next tool calls.'
    : 'Call notify_user now with a short progress update; you can batch it with your next tool calls.');
}

export function renderManualNudge(summaryOnly = false): string {
  return 'The user asked for a progress update. ' + (summaryOnly
    ? 'Call notify_user now with a one-line title.'
    : 'Call notify_user now with a short progress update.');
}

export function hasProse(content: readonly ContentBlock[]): boolean {
  return content.some(block => block.type === 'text' && block.text.trim() !== '');
}

export function nudgeSummary(count: number): string {
  return `${String(count)} tool calls without a notify_user update`;
}

export function createNudgeMessage(count: number, summaryOnly: boolean, manual = false): UserMessage {
  return createUserMessage({
    content: [{ type: 'text', text: manual ? renderManualNudge(summaryOnly) : renderNudge(count, summaryOnly) }],
    source: {
      ...NUDGE_SOURCE,
      form: 'notice',
      summary: manual ? 'manual reminder' : nudgeSummary(count),
      ...manual ? { manual: true as const } : { count },
    },
  });
}

export interface NudgeController {
  notify(session: Session): void;
  prose(session: Session): void;
  toolCall(session: Session, mode: NudgeMode): void;
  step(session: Session, newTurn: boolean): UserMessage | null;
}

export interface NudgeOptions {
  readThreshold: (mode: NudgeMode) => number;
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
    step(session, newTurn) {
      if (newTurn || !options.readEnabled(session)) {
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
      return createNudgeMessage(count, options.readSummaryOnly());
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

  ctx.on('agent/pre-step', async ({ agent, step }, next): Promise<PreStepDecision> => {
    if (isSubagentSession(agent.session)) return next();
    const downstream = await next();
    if (downstream.kind !== 'enter') return downstream;
    const notice = controller.step(agent.session, step === 1);
    if (notice === null) return downstream;
    return { ...downstream, messages: [...downstream.messages, notice] };
  });
}
