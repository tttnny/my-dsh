import { importBlockBody, importBlocks, importBlockStart, versionTwoHeader } from './answer-block.ts';
import {
  argsRawOf, drawsForm, foldFormGate, initialFormGate, isRecord, messageText,
  readCallModel, replacesEarlier, roundCall,
} from './form-model.js';
import type { ChatSnapshotLike, Question } from './form-model.js';

type LegacyReplies = ReadonlyMap<string, string>;

const noLegacyReplies: LegacyReplies = new Map();
const legacyRepliesByWindow = new WeakMap<object, LegacyReplies>();

export function legacyRepliesFromWindow(window: unknown, open: boolean): LegacyReplies {
  if (!open || !isRecord(window) || window.hasMore !== false || !Array.isArray(window.entries)) return noLegacyReplies;
  const cached = legacyRepliesByWindow.get(window);
  if (cached !== undefined) return cached;
  const replies = new Map<string, string>();
  let gate = initialFormGate();
  for (const entry of window.entries) {
    if (!isRecord(entry) || entry.type !== 'event' || !isRecord(entry.event)) continue;
    const { type, seq, data } = entry.event;
    if (typeof type !== 'string') continue;
    const pending = gate.pending;
    const next = foldFormGate(gate, {
      type,
      seq: typeof seq === 'number' ? seq : -1,
      data: isRecord(data) ? data : {},
    });
    if (type === 'user/message' && pending !== null && next.pending === null) {
      const text = messageText(data);
      if (importBlockBody(text, pending.callId) === undefined
        && importBlockBody(text, pending.callId, 'legacy') !== undefined && !replies.has(pending.callId)) {
        replies.set(pending.callId, text);
      }
    }
    gate = next;
  }
  legacyRepliesByWindow.set(window, replies);
  return replies;
}

type ReplyNode = Record<string, unknown> & { seq: number };
type ReplyIndex = { positions: Map<string, number>; replies: Map<string, ReplyNode[]> };

const repliesByNodes = new WeakMap<readonly unknown[], ReplyIndex>();

function hasSequence(node: unknown): node is ReplyNode {
  return isRecord(node) && typeof node.seq === 'number';
}

function indexCallPositions(node: Record<string, unknown>, rootSeq: number, positions: Map<string, number>): void {
  if (typeof node.callId === 'string' && !positions.has(node.callId)) positions.set(node.callId, rootSeq);
  if (!Array.isArray(node.subCalls)) return;
  for (const child of node.subCalls) {
    if (isRecord(child)) indexCallPositions(child, rootSeq, positions);
  }
}

function replyIndex(nodes: readonly unknown[]): ReplyIndex {
  const cached = repliesByNodes.get(nodes);
  if (cached !== undefined) return cached;
  const index: ReplyIndex = { positions: new Map(), replies: new Map() };
  for (const node of nodes) {
    if (!hasSequence(node)) continue;
    indexCallPositions(node, node.seq, index.positions);
    if (node.kind !== 'user' && node.kind !== 'steering') continue;
    for (const { header } of importBlocks(messageText(node))) {
      const matches = index.replies.get(header) ?? [];
      matches.push(node);
      index.replies.set(header, matches);
    }
  }
  repliesByNodes.set(nodes, index);
  return index;
}

export function formReplyAfter(nodes: unknown, callId: unknown): ReplyNode | undefined {
  if (!Array.isArray(nodes) || typeof callId !== 'string') return undefined;
  const index = replyIndex(nodes);
  const mineSeq = index.positions.get(callId);
  if (mineSeq === undefined) return undefined;
  let reply: ReplyNode | undefined;
  for (const header of [importBlockStart(callId), versionTwoHeader(callId)]) {
    for (const node of index.replies.get(header) ?? []) {
      if (node.seq > mineSeq && (reply === undefined || node.seq < reply.seq)) reply = node;
    }
  }
  return reply;
}

type FormHistorySnapshot = ChatSnapshotLike & { timeline: { turnOrder: readonly unknown[] } };

type FormInHistory = {
  model: ReturnType<typeof readCallModel>;
  callId: unknown;
  replyText: string | undefined;
  superseded: boolean;
  replaced: { callId: unknown; questions: Question[] } | undefined;
};

const formsByChat = new WeakMap<FormHistorySnapshot, { legacyReplies: LegacyReplies; forms: Map<number, FormInHistory> }>();

function hasTurnOrder(chat: unknown): chat is { timeline: { turnOrder: readonly unknown[] } } {
  return isRecord(chat) && isRecord(chat.timeline) && Array.isArray(chat.timeline.turnOrder);
}

function formsInHistory(chat: FormHistorySnapshot, legacyReplies: LegacyReplies): Map<number, FormInHistory> {
  const cached = formsByChat.get(chat);
  if (cached?.legacyReplies === legacyReplies) return cached.forms;
  const forms = new Map<number, FormInHistory>();
  const pending: FormInHistory[] = [];
  let latestUnanswered: FormInHistory | undefined;
  for (const turn of chat.timeline.turnOrder) {
    if (typeof turn !== 'number') continue;
    const round = roundCall(chat, turn);
    if (round === undefined) continue;
    const model = readCallModel(round.block);
    if (!drawsForm(model)) continue;
    const reply = formReplyAfter(chat.legacy?.nodes, round.callId);
    const replyText = reply === undefined ? legacyReplies.get(String(round.callId)) : messageText(reply);
    const replaces = replacesEarlier(argsRawOf(round.block));
    const previous = replaces ? latestUnanswered : undefined;
    if (replaces) {
      for (const earlier of pending) earlier.superseded = true;
      pending.length = 0;
    }
    const form = {
      model, callId: round.callId, replyText, superseded: false,
      replaced: previous === undefined ? undefined : { callId: previous.callId, questions: previous.model.questions },
    };
    forms.set(turn, form);
    latestUnanswered = replyText === undefined ? form : undefined;
    if (latestUnanswered !== undefined) pending.push(latestUnanswered);
  }
  formsByChat.set(chat, { legacyReplies, forms });
  return forms;
}

export function formAtTurn(chat: ChatSnapshotLike | undefined, turn: unknown, legacyReplies = noLegacyReplies): FormInHistory | undefined {
  if (!hasTurnOrder(chat) || typeof turn !== 'number') return undefined;
  return formsInHistory(chat, legacyReplies).get(turn);
}
