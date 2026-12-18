import { SessionLogOffset } from '@deepseek-ai/dsh-session';
import type { Session, SessionEventInput, SessionSeq } from '@deepseek-ai/dsh-session';
import type { ContentBlock, ToolResultMessage } from '@deepseek-ai/dsh-llm';
import type { AttachmentStore } from '@deepseek-ai/dsh-attachment';
import { groupScreenshots } from './screenshots.js';
import type {} from '@deepseek-ai/dsh-compaction';
import type {} from '@deepseek-ai/dsh-compaction-image-offload/projection';

const MCP_TEXT_BYTES = 10_240;

function textBytes(blocks: readonly ContentBlock[]): number {
  let count = 0;
  let bytes = 0;
  for (const b of blocks) {
    if (b.type !== 'text') continue;
    bytes += Buffer.byteLength(b.text);
    count++;
  }
  return bytes + Math.max(0, count - 1);
}

function preview(blocks: readonly ContentBlock[], limit: number, seq: SessionSeq): ContentBlock[] | undefined {
  const chars = blocks.reduce((n, b) => n + (b.type === 'text' ? b.text.length : 0), 0);
  const oversized = textBytes(blocks) > MCP_TEXT_BYTES;
  if (chars <= limit && !oversized) return;
  const parts = blocks.map(b => b.type === 'text' ? Array.from(b.text) : []);
  const size = parts.reduce((n, part) => n + part.length, 0);
  if (size <= limit && !oversized) return;
  const note = `\n[Tool output shortened from ${size} characters. Full original in session_event_read({seq: ${seq}}). Select the needed range.]\n`;
  function clip(budget: number): ContentBlock[] {
    const start = Math.floor(budget * 0.7);
    const end = size - (budget - start);
    let position = 0;
    const result: ContentBlock[] = [];
    for (const [i, block] of blocks.entries()) {
      if (block.type !== 'text') {
        result.push(block);
        continue;
      }
      const points = parts[i];
      const left = Math.max(0, start - position);
      const right = Math.max(0, end - position);
      const marker = position <= start && position + points.length > start ? note : '';
      const text = points.slice(0, left).join('') + marker + points.slice(right).join('');
      if (text) result.push({ ...block, text });
      position += points.length;
    }
    return result;
  }

  let high = Math.min(limit - note.length, Math.max(0, size - 1));
  const candidate = clip(high);
  if (textBytes(candidate) <= MCP_TEXT_BYTES) return candidate;
  let low = 0;
  while (high - low > 1) {
    const mid = Math.floor((high + low) / 2);
    if (textBytes(clip(mid)) <= MCP_TEXT_BYTES) low = mid;
    else high = mid;
  }
  return clip(low);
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
    const [event] = await session.readEvents(SessionLogOffset(seq), SessionLogOffset(seq + 1));
    if (event?.type !== 'tool/result' || event.surfaceOp !== 'append'
      || event.data.turn !== turn || event.data.step !== step - 1) break;
    if (signal.aborted) return;
    const original = session.deriveEventMessage(event);
    if (original?.role !== 'tool' || original.isError) continue;
    const grouped = store && await groupScreenshots(original.content, store, seq, signal, warn);
    if (signal.aborted) return;
    const content = preview(grouped ?? original.content, limit, seq) ?? grouped;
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
