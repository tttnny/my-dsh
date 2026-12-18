import { createHash } from 'node:crypto';
import type { RequestMessage, ToolSchema } from '@deepseek-ai/dsh-llm';

export const INPUT_BYTES = 180_000;
const prefix = 'mcp_tools_';
const room = 64 - prefix.length;

export function toolNames(tools: readonly ToolSchema[] = []) {
  const names = tools.filter(t => !t.deferLoading).map(t => t.name);
  const taken = new Set(names.filter(n => n.length <= room));
  const aliases = new Map<string, string>();
  for (const name of names) {
    if (!/^[A-Za-z0-9_.:-]+$/.test(name)) continue;
    if (name.length <= room) { aliases.set(name, prefix + name); continue; }
    const hash = createHash('sha256').update(name).digest('hex');
    for (let digits = 8; digits <= 32; digits += 4) {
      const available = room - digits - 2;
      const head = Math.floor(available / 3);
      const candidate = [name.slice(0, head), hash.slice(0, digits), name.slice(head - available)].join('_');
      if (taken.has(candidate)) continue;
      aliases.set(name, prefix + candidate);
      taken.add(candidate);
      break;
    }
  }
  return aliases;
}

type FrozenCall = { message: string; original: string; alias: string };
export function completedCalls(messages: readonly RequestMessage[], names: Map<string, string>) {
  const calls = new Map<string, FrozenCall>();
  const finished = new Map<string, FrozenCall>();
  for (const m of messages) {
    if (m.role === 'assistant') {
      for (const b of m.content) {
        if (b.type !== 'tool-call') continue;
        const alias = names.get(b.name);
        if (alias) calls.set(b.id, { message: m.id, original: b.name, alias });
      }
    } else if (m.role === 'tool') {
      const call = calls.get(m.toolCallId);
      if (call) finished.set(m.toolCallId, call);
    }
  }
  return finished;
}

export function displayCalls(m: RequestMessage, calls: Map<string, FrozenCall>): RequestMessage {
  if (m.role !== 'assistant' || !calls.size) return m;
  let changed = false;
  const content = m.content.map(b => {
    if (b.type !== 'tool-call') return b;
    const entry = calls.get(b.id);
    if (!entry || m.id !== entry.message || b.name !== entry.original) return b;
    changed = true;
    return { ...b, name: entry.alias };
  });
  return changed ? { ...m, content } : m;
}

export function continuationBytes(messages: readonly RequestMessage[]): number {
  const calls = new Map<string, string>();
  const lines: string[] = [];
  let bare: string | undefined;
  for (const m of messages) {
    if (m.role === 'system' || m.role === 'developer') return Infinity;
    const parts: string[] = [];
    for (const b of m.content) {
      if (b.type === 'text') parts.push(b.text);
      else if (b.type === 'tool-call') {
        let args: string;
        try { args = JSON.stringify(JSON.parse(b.arguments)); } catch { return Infinity; }
        if (calls.has(b.id)) return Infinity;
        calls.set(b.id, `${b.name} ${args} (${b.id})`);
      } else if (b.type !== 'reasoning') return Infinity;
    }
    const body = parts.join('\n').trim();
    if (m.role === 'tool') {
      const call = calls.get(m.toolCallId);
      calls.delete(m.toolCallId);
      const result = m.isError ? 'error result' : 'result';
      const label = call ? `the assistant's call ${call}` : m.toolCallId;
      lines.push(`Tool: [${result} of ${label}]\n${body}`);
    } else if (body) {
      if (m.role === 'user') bare = body;
      lines.push(`${m.role === 'user' ? 'User' : 'Assistant'}: ${body}`);
    }
  }
  if (calls.size || !lines.length || lines.at(-1)?.startsWith('Assistant: ')) return Infinity;
  return Buffer.byteLength(lines.length === 1 && bare ? bare : lines.join('\n\n'));
}
