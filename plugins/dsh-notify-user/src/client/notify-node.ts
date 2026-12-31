
import type {
  ConversationMatch, ConversationMatchResult, ConversationNodeContext, ConversationNodeDefinition,
  ConversationStartMatch,
} from '@deepseek-ai/dsh-client-ui-conversation/client';
import type { ChatNode } from '@deepseek-ai/dsh-client-ui-chat/client';
import { NOTIFY_TOOL_NAME } from '../shared/config.js';
import {
  failureOf, formatOfMeta, isNotifyMeta, parseArgs, parseUpdate,
  type NotifyCardData, type NotifyFormat, type Update,
} from './row-model.js';

export const NOTIFY_NODE_KIND = 'notify-user';

const MAX_COMPLETED_CALLS = 4096;

interface NotifyNodeState extends NotifyCardData {
  readonly anchorSeq?: number;
  readonly useNativeError?: true;
}

declare module '@deepseek-ai/dsh-client-ui-chat/client' {
  interface ChatNodeDataMap {
    'notify-user': NotifyCardData;
  }
}

function stateOf(
  update: Update | null,
  time: number,
  settled: boolean,
  anchorSeq: number,
  format: NotifyFormat = 'structured',
): NotifyNodeState {
  return {
    ...update === null ? { message: '' } : update,
    time,
    settled,
    anchorSeq,
    format,
  };
}

function settledState(current: NotifyNodeState, update: Update | null, format?: NotifyFormat): NotifyNodeState {
  return {
    ...update ?? current,
    time: current.time,
    settled: true,
    format: format ?? current.format ?? 'structured',
    ...current.anchorSeq === undefined ? {} : { anchorSeq: current.anchorSeq },
  };
}

function rootResultState(
  event: Extract<ConversationMatch['event'], { type: 'tool/result' }>,
  current?: NotifyNodeState,
): NotifyNodeState {
  if (event.data.message.isError) {
    return {
      ...stateOf(
        null,
        current?.time ?? event.time,
        true,
        current?.anchorSeq ?? event.seq,
        formatOfMeta(event.data.meta) ?? current?.format ?? 'structured',
      ),
      failure: failureOf(event.data.message.content, event.data.error),
    };
  }
  const update = parseUpdate(event.data.meta);
  const format = formatOfMeta(event.data.meta) ?? current?.format ?? 'structured';
  return current === undefined ? stateOf(update, event.time, true, event.seq, format) : settledState(current, update, format);
}

function fallbackState(context: ConversationNodeContext<NotifyNodeState>): NotifyNodeState | undefined {
  for (let index = context.matches.length - 1; index >= 0; index -= 1) {
    const event = context.matches[index].event;
    if (event.type === 'tool/result') return rootResultState(event);
    if (event.type === 'tool/ptc-dispatch') {
      if (event.data.isError) return undefined;
      return {
        ...parseUpdate(event.data.meta) ?? parseUpdate(event.data.arguments) ?? { message: '' },
        time: event.time,
        settled: true,
        anchorSeq: event.seq,
        format: formatOfMeta(event.data.meta) ?? 'structured',
      };
    }
  }
  return undefined;
}

export function createNotifyDefinition(): ConversationNodeDefinition<NotifyNodeState> {
  const pendingCalls = new Set<string>();
  const completedCalls = new Set<string>();
  const rememberCompleted = (callId: string): void => {
    completedCalls.add(callId);
    if (completedCalls.size > MAX_COMPLETED_CALLS) {
      const oldest = completedCalls.values().next().value;
      if (oldest !== undefined) completedCalls.delete(oldest);
    }
  };

  return {
    kind: NOTIFY_NODE_KIND,
    target: 'chat',

    match(event): ConversationMatchResult | null {
      switch (event.type) {
        case 'tool/call': {
          if (event.data.name !== NOTIFY_TOOL_NAME) return null;
          const callId = String(event.data.callId);
          if (!completedCalls.has(callId)) pendingCalls.add(callId);
          return { id: callId, role: 'start', exclusive: true };
        }
        case 'tool/result': {
          if (event.surfaceOp !== 'append') return null;
          const callId = String(event.data.message.source.callId);
          if (pendingCalls.delete(callId)) {
            rememberCompleted(callId);
          } else if (!completedCalls.has(callId)) {
            if (!isNotifyMeta(event.data.meta)) return null;
            rememberCompleted(callId);
          }
          return { id: callId, role: 'update', exclusive: true };
        }
        case 'assistant/live-chunk': {
          const chunk = event.data.chunk;
          if (chunk.type === 'block-end' && chunk.block.type === 'tool-call' && chunk.block.name === NOTIFY_TOOL_NAME) {
            return { id: String(chunk.block.id), role: 'start', exclusive: true };
          }
          if (chunk.type === 'tool-call-delta' && chunk.name === NOTIFY_TOOL_NAME) {
            return { id: String(chunk.id), role: 'start', exclusive: true };
          }
          return null;
        }
        case 'tool/ptc-dispatch-start':
        case 'tool/ptc-dispatch': {
          if (event.data.name !== NOTIFY_TOOL_NAME) return null;
          if (event.type === 'tool/ptc-dispatch' && event.data.isError) {
            return { id: String(event.data.subCallId), role: 'update' };
          }
          return {
            id: String(event.data.subCallId),
            role: event.type === 'tool/ptc-dispatch-start' ? 'start' : 'update',
          };
        }
        default:
          return null;
      }
    },

    start(_context: ConversationNodeContext<NotifyNodeState>, match: ConversationStartMatch): NotifyNodeState {
      const event = match.event;
      if (event.type === 'tool/call') return stateOf(parseArgs(event.data.arguments), event.time, false, event.seq);
      if (event.type === 'tool/ptc-dispatch-start') {
        return stateOf(parseUpdate(event.data.arguments), event.time, false, event.seq);
      }
      return { message: '', time: event.time, settled: false };
    },

    update(
      context: ConversationNodeContext<NotifyNodeState> & { readonly state: NotifyNodeState },
      match: ConversationMatch,
    ): NotifyNodeState {
      const event = match.event;
      const current = context.state;
      if (event.type === 'tool/call') {
        return stateOf(
          parseArgs(event.data.arguments) ?? { message: current.message },
          event.time,
          current.settled,
          event.seq,
          current.format ?? 'structured',
        );
      }
      if (event.type === 'tool/result') return rootResultState(event, current);
      if (event.type === 'tool/ptc-dispatch') {
        if (event.data.isError) return { ...current, useNativeError: true };
        return settledState(
          current,
          parseUpdate(event.data.meta) ?? parseUpdate(event.data.arguments),
          formatOfMeta(event.data.meta) ?? current.format ?? 'structured',
        );
      }
      return current;
    },

    buildViewNode(context: ConversationNodeContext<NotifyNodeState>): ChatNode<'notify-user'> | null {
      const state = context.state ?? fallbackState(context);
      if (state === undefined || state.anchorSeq === undefined) return null;
      const node: ChatNode<'notify-user'> = {
        key: context.key,
        id: context.id,
        kind: NOTIFY_NODE_KIND,
        target: 'chat',
        anchorSeq: state.anchorSeq,
        location: context.start?.location ?? context.matches[0]?.location ?? { kind: 'unresolved' },
        groupTree: state.failure === undefined ? 'process' : undefined,
        visibility: state.useNativeError ? 'hidden' : 'visible',
        data: {
          ...state.title === undefined ? {} : { title: state.title },
          message: state.message,
          time: state.time,
          settled: state.settled,
          format: state.format ?? 'structured',
          ...state.failure === undefined ? {} : { failure: state.failure },
        },
      };
      return node;
    },
  };
}
