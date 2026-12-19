import { SessionLogOffset } from '@deepseek-ai/dsh-session';
import type { Session, SessionEvent, SessionEventInput, SessionSeq } from '@deepseek-ai/dsh-session';
import type { ContentBlock, ToolResultMessage } from '@deepseek-ai/dsh-llm';
import type { AttachmentStore } from '@deepseek-ai/dsh-attachment';
import { groupScreenshots } from './screenshots.ts';
import type {} from '@deepseek-ai/dsh-compaction';
import type {} from '@deepseek-ai/dsh-compaction-image-offload/projection';

export const MCP_TEXT_BYTES = 10_240;

function textStats(blocks: readonly ContentBlock[]) {
  let count = 0;
  let utf16 = 0;
  let bytes = 0;
  for (const b of blocks) {
    if (b.type !== 'text') continue;
    utf16 += b.text.length;
    bytes += Buffer.byteLength(b.text);
    count++;
  }
  return { count, utf16, bytes: bytes + Math.max(0, count - 1) };
}

function countCodePoints(text: string): number {
  let count = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) i++;
    }
    count++;
  }
  return count;
}

function takePrefix(text: string, maxChars: number, maxBytes: number) {
  let i = 0;
  let chars = 0;
  let bytes = 0;
  while (i < text.length && chars < maxChars) {
    const c = text.charCodeAt(i);
    let step = 1;
    let b = c <= 0x7f ? 1 : c <= 0x7ff ? 2 : 3;
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) { step = 2; b = 4; }
    }
    if (bytes + b > maxBytes) break;
    i += step;
    chars++;
    bytes += b;
  }
  return { end: i, chars, bytes };
}

function takeSuffix(text: string, minStart: number, maxChars: number, maxBytes: number) {
  let i = text.length;
  let chars = 0;
  let bytes = 0;
  while (i > minStart && chars < maxChars) {
    const c = text.charCodeAt(i - 1);
    let step = 1;
    let b = c <= 0x7f ? 1 : c <= 0x7ff ? 2 : 3;
    if (c >= 0xdc00 && c <= 0xdfff && i - 2 >= minStart) {
      const prev = text.charCodeAt(i - 2);
      if (prev >= 0xd800 && prev <= 0xdbff) { step = 2; b = 4; }
    }
    if (bytes + b > maxBytes) break;
    i -= step;
    chars++;
    bytes += b;
  }
  return { start: i, chars, bytes };
}

export function previewToolContent(blocks: readonly ContentBlock[], limit: number, seq: SessionSeq): ContentBlock[] | undefined {
  const stats = textStats(blocks);
  if (stats.utf16 <= limit && stats.bytes <= MCP_TEXT_BYTES) return;
  let totalChars = 0;
  for (const b of blocks) if (b.type === 'text') totalChars += countCodePoints(b.text);
  if (totalChars <= limit && stats.bytes <= MCP_TEXT_BYTES) return;
  const note = `\n[Tool output shortened from ${totalChars} characters. Full original in session_event_read({seq: ${seq}}). Select the needed range.]\n`;
  const noteChars = countCodePoints(note);
  const noteBytes = Buffer.byteLength(note);
  const newlineReserve = Math.max(0, stats.count - 1);
  const charBudget = Math.max(0, Math.min(limit - noteChars, totalChars - 1));
  const byteBudget = Math.max(0, MCP_TEXT_BYTES - noteBytes - newlineReserve);
  let remHeadChars = Math.floor(charBudget * 0.7);
  let remHeadBytes = Math.floor(byteBudget * 0.7);
  let usedHeadBytes = 0;
  const headEnds = new Array<number>(blocks.length).fill(0);
  const tailStarts = blocks.map(b => b.type === 'text' ? b.text.length : 0);
  let markerBlock = -1;
  let lastTextBlock = -1;
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    if (block.type !== 'text') continue;
    lastTextBlock = i;
    const taken = takePrefix(block.text, remHeadChars, remHeadBytes);
    headEnds[i] = taken.end;
    remHeadChars -= taken.chars;
    remHeadBytes -= taken.bytes;
    usedHeadBytes += taken.bytes;
    if (taken.end < block.text.length) { markerBlock = i; break; }
  }
  if (markerBlock < 0) markerBlock = lastTextBlock;
  let remTailChars = charBudget - Math.floor(charBudget * 0.7);
  let remTailBytes = Math.max(0, byteBudget - usedHeadBytes);
  for (let i = blocks.length - 1; i >= 0; i--) {
    const block = blocks[i];
    if (block.type !== 'text') continue;
    const taken = takeSuffix(block.text, headEnds[i], remTailChars, remTailBytes);
    tailStarts[i] = taken.start;
    remTailChars -= taken.chars;
    remTailBytes -= taken.bytes;
    if (taken.start > headEnds[i]) break;
  }
  const result: ContentBlock[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    if (block.type !== 'text') { result.push(block); continue; }
    const head = headEnds[i] > 0 ? block.text.slice(0, headEnds[i]) : '';
    const marker = i === markerBlock ? note : '';
    const tail = tailStarts[i] < block.text.length ? block.text.slice(tailStarts[i]) : '';
    const text = head + marker + tail;
    if (text) result.push({ ...block, text });
  }
  return result;
}

async function readEventAt(session: Session, seq: SessionSeq): Promise<SessionEvent | undefined> {
  if (typeof session.eventAt === 'function') return session.eventAt(seq);
  return (await session.readEvents(SessionLogOffset(seq), SessionLogOffset(seq + 1)))[0];
}

export async function boundFreshTools(
  session: Session, turn: number, step: number, signal: AbortSignal, limit: number,
  estimate: (message: ToolResultMessage) => number,
  store: AttachmentStore | undefined, warn: (error: unknown) => void,
): Promise<void> {
  if (step <= 1 || signal.aborted) return;
  const generation = session.surface.contentGeneration;
  const nodes = session.surface.nodes;
  const length = nodes.length;
  const changes: SessionEventInput[] = [];
  for (let i = length - 1; i >= 0; i--) {
    const seq = nodes[i];
    const event = await readEventAt(session, seq);
    if (event?.type !== 'tool/result' || event.surfaceOp !== 'append'
      || event.data.turn !== turn || event.data.step !== step - 1) break;
    if (signal.aborted) return;
    const original = session.deriveEventMessage(event);
    if (original?.role !== 'tool') continue;
    const grouped = !original.isError && store
      ? await groupScreenshots(original.content, store, seq, signal, warn)
      : undefined;
    if (signal.aborted) return;
    const content = previewToolContent(grouped ?? original.content, limit, seq) ?? grouped;
    if (!content) continue;
    changes.unshift(
      ['compaction/prune', {
        shadowedRange: { start: seq, end: seq }, shadowedSeqs: [seq],
        shadowedTokenCount: estimate(original),
      }],
      ['tool/result', { ...event.data, message: { ...original, content } }, {
        surfaceOp: { op: 'replace', startSeq: seq, endSeq: seq }, sourceEventSeqs: [seq],
      }],
    );
  }
  if (changes.length && !signal.aborted && session.surface.contentGeneration === generation
    && session.surface.nodes.length === length) session.append(changes);
}

export function groupImageOffload(session: Session, keep: number): void {
  const messages = session.deriveMessages();
  const nodes = session.surface.nodes;
  if (messages.length !== nodes.length) return;
  const targets: { seq: SessionSeq; imageIndexes: number[] }[] = [];
  let retained = 0;
  let pastLatestStep = false;
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (message.role === 'assistant') pastLatestStep = true;
    if (message.role !== 'tool') continue;
    const images = message.content.filter(b => b.type === 'image');
    const imageIndexes: number[] = [];
    for (let j = images.length - 1; j >= 0; j--) {
      if (images[j].offloaded) continue;
      if (++retained > keep && pastLatestStep) imageIndexes.unshift(j);
    }
    if (imageIndexes.length) targets.push({ seq: nodes[i], imageIndexes });
  }
  if (targets.length) session.append('image/offload', { targets: targets.reverse() });
}
