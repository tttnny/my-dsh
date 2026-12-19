import type { ContentBlock, RequestMessage, StreamChunk, ToolHistory, ToolSchema } from '@deepseek-ai/dsh-llm';
import type { Session } from '@deepseek-ai/dsh-session';

export const INPUT_BYTES = 180_000;

type ReferenceCacheEntry = { text: string; limit: number; projected: string | undefined };
export type ReferenceCache = WeakMap<Session, Map<string, ReferenceCacheEntry>>;
export type ToolSchemaCache = WeakMap<readonly ToolSchema[], ToolSchema[]>;

export function createReferenceCache(): ReferenceCache {
  return new WeakMap();
}

export function createToolSchemaCache(): ToolSchemaCache {
  return new WeakMap();
}

function sortJsonKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    let changed = false;
    const out = value.map((item) => {
      const next = sortJsonKeys(item);
      if (next !== item) changed = true;
      return next;
    });
    return changed ? out : value;
  }
  if (!value || typeof value !== 'object') return value;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record);
  const sorted = [...keys].sort();
  let changed = keys.some((key, index) => key !== sorted[index]);
  const out: Record<string, unknown> = {};
  for (const key of sorted) {
    const next = sortJsonKeys(record[key]);
    if (next !== record[key]) changed = true;
    out[key] = next;
  }
  return changed ? out : value;
}

export function canonicalizeTools(
  tools: readonly ToolSchema[] | undefined,
  cache?: ToolSchemaCache,
): ToolSchema[] | undefined {
  if (!tools?.length) return tools as ToolSchema[] | undefined;
  const hit = cache?.get(tools);
  if (hit) return hit;
  let changed = false;
  const next = tools.map((tool) => {
    const parameters = sortJsonKeys(tool.parameters) as ToolSchema['parameters'];
    if (parameters === tool.parameters) return tool;
    changed = true;
    return { ...tool, parameters };
  });
  const result = changed ? next : (tools as ToolSchema[]);
  cache?.set(tools, result);
  return result;
}

export function canonicalizeToolHistory(
  history: ToolHistory | undefined,
  cache?: ToolSchemaCache,
): ToolHistory | undefined {
  if (!history) return history;
  const tools = canonicalizeTools(history.tools, cache) ?? history.tools;
  let changed = tools !== history.tools;
  const updates = history.updates.map((update) => {
    const additions = canonicalizeTools(update.additions, cache) ?? update.additions;
    if (additions === update.additions) return update;
    changed = true;
    return { ...update, additions };
  });
  return changed ? { ...history, tools, updates } : history;
}

export function sameBlock(a: ContentBlock, b: ContentBlock): boolean {
  if (a === b) return true;
  if (a.type !== b.type) return false;
  if (a.type === 'text' && b.type === 'text') return a.text === b.text;
  if (a.type === 'reasoning' && b.type === 'reasoning') return a.text === b.text;
  if (a.type === 'tool-call' && b.type === 'tool-call') {
    return a.id === b.id && a.name === b.name && a.arguments === b.arguments;
  }
  if (a.type === 'image' && b.type === 'image') {
    return a.offloaded === b.offloaded && a.attachment.attachmentId === b.attachment.attachmentId;
  }
  return JSON.stringify(a) === JSON.stringify(b);
}

export function sameContent(a: readonly ContentBlock[], b: readonly ContentBlock[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (!sameBlock(a[i], b[i])) return false;
  }
  return true;
}

export function sameMessage(a: RequestMessage, b: RequestMessage | undefined): boolean {
  if (!b) return false;
  if (a === b) return true;
  if (a.role !== b.role || a.id !== b.id || a.content.length !== b.content.length) return false;
  if (a.role === 'tool' && b.role === 'tool' && (a.toolCallId !== b.toolCallId || a.isError !== b.isError)) return false;
  return sameContent(a.content, b.content);
}

export function hasReadTool(tools?: readonly Pick<ToolSchema, 'name'>[]): boolean {
  return Boolean(tools?.some(t => t.name === 'run_code' || t.name === 'session_event_read'));
}

export function referenceBounds(text: string, minimum = INPUT_BYTES): [number, number] | undefined {
  const fence = /^```[a-zA-Z0-9_.+-]*[ \t]*\r?\n([\s\S]*?)^```[ \t]*\r?$/gm;
  for (const match of text.matchAll(fence)) {
    if (match[1].length * 3 <= minimum || Buffer.byteLength(match[1]) <= minimum) continue;
    const start = match.index + match[0].indexOf('\n') + 1;
    return [start, start + match[1].length];
  }
  const pos = text.search(/\n[ \t]*[\[{]/u);
  if (pos < 0 || !text.slice(0, pos).trim()) return;
  let s = pos + 1;
  while (s < text.length && text.charCodeAt(s) <= 32) s++;
  let e = text.length - 1;
  while (e > s && text.charCodeAt(e) <= 32) e--;
  const first = text[s];
  const last = text[e];
  if (!((first === '{' && last === '}') || (first === '[' && last === ']'))) return;
  const json = text.slice(pos + 1);
  if (Buffer.byteLength(json) <= minimum) return;
  try { JSON.parse(json); } catch { return; }
  return [pos + 1, text.length];
}

export function edge(text: string, bytes: number, end = false): string {
  if (bytes <= 0) return '';
  if (text.length * 3 <= bytes) return text;
  const slice = text.length > bytes + 1
    ? (end ? text.slice(-(bytes + 1)) : text.slice(0, bytes + 1))
    : text;
  const data = Buffer.from(slice);
  if (data.length <= bytes) return slice;
  let at = end ? data.length - bytes : bytes;
  while (at > 0 && at < data.length && (data[at] & 0xc0) === 0x80) at += end ? 1 : -1;
  return (end ? data.subarray(at) : data.subarray(0, at)).toString('utf8');
}

export function referencePreview(text: string, seq: number, block: number, limit: number): string | undefined {
  const span = referenceBounds(text);
  if (!span) return;
  const [start, stop] = span;
  const ref = text.slice(start, stop);
  const note = `\n[Reference excerpt. The middle is omitted. Original user message: session_event_read({seq: ${seq}}), data.content[${block}].text (${Buffer.byteLength(ref)} bytes). Select the needed slice.]\n`;
  const budget = limit - Buffer.byteLength(text.slice(0, start)) - Buffer.byteLength(text.slice(stop)) - Buffer.byteLength(note);
  if (budget < 16384) return;
  const head = Math.floor(budget * 0.6);
  return text.slice(0, start) + edge(ref, head, false) + note + edge(ref, budget - head, true) + text.slice(stop);
}

export function projectReferences(
  messages: readonly RequestMessage[],
  limit: number,
  session: Session,
  cache: ReferenceCache,
  tools?: readonly Pick<ToolSchema, 'name'>[],
): RequestMessage[] | undefined {
  if (!limit || !hasReadTool(tools)) return;
  let sessionCache = cache.get(session);
  let positions: Map<string, { seq: number; text: string }> | undefined;
  let result: RequestMessage[] | undefined;
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    if (m.role !== 'user' || !m.id || m.content.length !== 1) continue;
    const b = m.content[0];
    if (b.type !== 'text' || b.text.length <= INPUT_BYTES / 3) continue;
    const cached = sessionCache?.get(m.id);
    if (cached && cached.text === b.text && cached.limit === limit) {
      if (cached.projected) {
        result ??= messages.slice();
        result[i] = { ...m, content: [{ ...b, text: cached.projected }] };
      }
      continue;
    }
    if (Buffer.byteLength(b.text) <= INPUT_BYTES) continue;
    if (!positions) {
      positions = new Map();
      const current = session.deriveMessages();
      const nodes = session.surface.nodes;
      if (current.length !== nodes.length) return;
      for (let j = 0; j < current.length; j++) {
        const msg = current[j];
        if (msg.role === 'user' && msg.id && msg.content.length === 1 && msg.content[0].type === 'text') {
          positions.set(msg.id, { seq: nodes[j], text: msg.content[0].text });
        }
      }
    }
    const source = positions.get(m.id);
    if (!source || source.text !== b.text) continue;
    const projected = referencePreview(b.text, source.seq, 0, limit);
    if (!sessionCache) cache.set(session, sessionCache = new Map());
    sessionCache.set(m.id, { text: b.text, limit, projected });
    if (!projected) continue;
    result ??= messages.slice();
    result[i] = { ...m, content: [{ ...b, text: projected }] };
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
