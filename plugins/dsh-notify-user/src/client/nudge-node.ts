import type {
  ConversationMatch, ConversationMatchResult, ConversationNodeContext, ConversationNodeDefinition,
  ConversationStartMatch,
} from '@deepseek-ai/dsh-client-ui-conversation/client';
import type { ChatNode } from '@deepseek-ai/dsh-client-ui-chat/client';
import { NUDGE_SOURCE_KIND } from '../shared/config.js';

export const NUDGE_NODE_KIND = 'notify-user-nudge';

export interface NudgeRowData {
  readonly count?: number;
  readonly manual?: boolean;
  readonly text: string;
}

declare module '@deepseek-ai/dsh-client-ui-chat/client' {
  interface ChatNodeDataMap {
    'notify-user-nudge': NudgeRowData;
  }
}

function countOf(source: unknown): number | undefined {
  if (typeof source !== 'object' || source === null) return undefined;
  const record = source as Record<string, unknown>;
  if (typeof record['count'] === 'number' && Number.isFinite(record['count'])) return record['count'];
  const summary = record['summary'];
  if (typeof summary !== 'string') return undefined;
  const match = /^(\d+) tool calls/.exec(summary);
  return match === null ? undefined : Number(match[1]);
}

function isManual(source: unknown): boolean {
  return typeof source === 'object' && source !== null
    && (source as Record<string, unknown>)['manual'] === true;
}

function textOf(content: readonly { readonly type: string; readonly text?: string }[]): string {
  return content.flatMap(block => block.type === 'text' && typeof block.text === 'string' ? [block.text] : []).join('\n');
}

export function createNudgeDefinition(): ConversationNodeDefinition<NudgeRowData> {
  return {
    kind: NUDGE_NODE_KIND,
    target: 'chat',

    match(event): ConversationMatchResult | null {
      if (event.type !== 'user/message') return null;
      if (event.surfaceOp !== 'append') return null;
      const source = event.data.source as { readonly kind?: unknown } | undefined;
      if (source?.kind !== NUDGE_SOURCE_KIND) return null;
      return { id: String(event.data.id), role: 'start', exclusive: true };
    },

    start(_context: ConversationNodeContext<NudgeRowData>, match: ConversationStartMatch): NudgeRowData {
      const event = match.event;
      if (event.type !== 'user/message') return { text: '' };
      const source = event.data.source as unknown;
      return {
        text: textOf(event.data.content),
        count: countOf(source),
        manual: isManual(source),
      };
    },

    update(context: ConversationNodeContext<NudgeRowData> & { readonly state: NudgeRowData }, _match: ConversationMatch): NudgeRowData {
      return context.state;
    },

    buildViewNode(context: ConversationNodeContext<NudgeRowData>): ChatNode<'notify-user-nudge'> | null {
      const state = context.state;
      if (state === undefined) return null;
      const anchorSeq = context.start?.event.seq ?? context.matches[0]?.event.seq;
      if (anchorSeq === undefined) return null;
      return {
        key: context.key,
        id: context.id,
        kind: NUDGE_NODE_KIND,
        target: 'chat',
        anchorSeq,
        location: context.start?.location ?? context.matches[0]?.location ?? { kind: 'unresolved' },
        visibility: 'visible',
        data: state,
      };
    },
  };
}
