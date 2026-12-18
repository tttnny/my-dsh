import type { GenerateOptions, RequestMessage, StreamChunk } from '@deepseek-ai/dsh-llm';
import type { Session } from '@deepseek-ai/dsh-session';
import { digest } from './recovery.js';

const CARRY_LIMIT = 180_000;

export function referenceBounds(text: string, minimum = CARRY_LIMIT): [number, number] | undefined {
  const fence = /^```[a-zA-Z0-9_.+-]*[ \t]*\r?\n([\s\S]*?)^```[ \t]*\r?$/gm;
  for (const match of text.matchAll(fence)) {
    if (Buffer.byteLength(match[1]) <= minimum) continue;
    const start = match.index + match[0].indexOf('\n') + 1;
    return [start, start + match[1].length];
  }
  const pos = text.search(/\n[ \t]*[\[{]/u);
  if (pos < 0 || !text.slice(0, pos).trim()) return;
  const json = text.slice(pos + 1);
  if (Buffer.byteLength(json) <= minimum) return;
  try { JSON.parse(json); } catch { return; }
  return [pos + 1, text.length];
}

export function edge(text: string, bytes: number, end = false): string {
  const data = Buffer.from(text);
  if (data.length <= bytes) return text;
  let at = end ? data.length - bytes : bytes;
  while ((data[at] & 0xc0) === 0x80) at += end ? 1 : -1;
  return (end ? data.subarray(at) : data.subarray(0, at)).toString('utf8');
}

export function referencePreview(text: string, seq: number, block: number, limit: number): string | undefined {
  const span = referenceBounds(text);
  if (!span) return;
  const [start, stop] = span;
  const ref = text.slice(start, stop);
  const note = `\n[Reference excerpt. The middle is omitted. Original user message: session_event_read({seq: ${seq}}), data.content[${block}].text. Read relevant ranges before relying on omitted material. Do not infer unseen facts.]\n`;
  const available = limit - Buffer.byteLength(text.slice(0, start) + text.slice(stop) + note);
  if (available < 8192) return;
  const front = Math.floor(available * 0.6);
  return text.slice(0, start) + edge(ref, front) + note + edge(ref, available - front, true) + text.slice(stop);
}

export function projectReferences(
  request: GenerateOptions<string>, limit: number, sessionFor: () => Session | undefined,
  previews: WeakMap<Session, Set<string>>,
  excluded?: ReadonlyMap<string, unknown>,
): RequestMessage[] | undefined {
  const summarizing = request.purpose === 'compaction';
  if (!limit || !request.sessionId || (request.purpose && !summarizing)) return;
  if (!summarizing && !request.tools?.some(t => t.name === 'run_code' || t.name === 'session_event_read')) return;
  let result: RequestMessage[] | undefined;
  let indexed: Set<string> | undefined;
  let positions: Map<string, { seq: number; text: string }> | undefined;
  for (const [i, m] of request.messages.entries()) {
    if (m.role !== 'user' || !m.id || m.source?.kind !== 'user' || m.content.length !== 1) continue;
    if (excluded?.has(m.id)) continue;
    const b = m.content[0];
    if (b.type !== 'text' || b.text.length <= CARRY_LIMIT / 3 || Buffer.byteLength(b.text) <= CARRY_LIMIT) continue;
    if (!positions) {
      const session = sessionFor();
      if (!session || session.id !== request.sessionId) return;
      indexed = previews.get(session);
      if (!indexed) {
        if (summarizing) return;
        previews.set(session, indexed = new Set());
      }
      const messages = session.deriveMessages();
      const nodes = session.surface.nodes;
      if (messages.length !== nodes.length) return;
      positions = new Map();
      for (const [j, msg] of messages.entries()) {
        if (msg.role === 'user' && msg.source.kind === 'user' && msg.content.length === 1 && msg.content[0].type === 'text') {
          positions.set(msg.id, { seq: nodes[j], text: msg.content[0].text });
        }
      }
    }
    const source = positions.get(m.id);
    if (!source || source.text !== b.text) continue;
    const key = digest([request.model, m.id, source.seq, b.text, limit]);
    if (summarizing && !indexed?.has(key)) continue;
    const text = referencePreview(b.text, source.seq, 0, limit);
    if (!text) continue;
    indexed?.add(key);
    result ??= request.messages.slice();
    result[i] = { ...m, content: [{ ...b, text }] };
  }
  return result;
}

export async function* accountForZero(stream: AsyncIterable<StreamChunk>): AsyncGenerator<StreamChunk> {
  for await (const chunk of stream) {
    if (chunk.type === 'usage') {
      const u = chunk.usage;
      if (u.cacheReadTokens === undefined && u.inputTokens > 0
        && u.totalTokens === u.inputTokens + u.outputTokens + (u.cacheWriteTokens ?? 0)) {
        yield { ...chunk, usage: { ...u, cacheReadTokens: 0 } };
        continue;
      }
    }
    yield chunk;
  }
}
