import type { GenerateOptions, MessageId, RequestMessage, StreamChunk } from '@deepseek-ai/dsh-llm';
import { edge, INPUT_BYTES, sameMessage } from './requests.ts';

export { INPUT_BYTES };
export const REPORT_BUDGET = INPUT_BYTES - 4096;
export const DEFAULT_REPORT_BYTES = 20_000;
export const MAX_REPORT_CHAIN = 8;
const MAX_REPORT_SESSIONS = 64;
const IMAGE_MARK_BYTES = 40;
const GAP_OVERHEAD = 48;
const SYSTEM_REMINDER_RE = /<system-reminder>[\s\S]*?<\/system-reminder>/gi;
const REPAIR_PREFIX = 'Repair the draft to meet the format and writing rules.';

const REPORT_SYSTEM_PROMPT = [
  'Write a factual Timeline progress report from the structured conversation excerpts provided by the user.',
  'Rely only on stated user requests, task updates, assistant findings, and verified tool outcomes in the excerpts.',
  'Do not invent facts or mention excerpt markers. Follow the output JSON schema and language rules in the report request exactly.',
].join(' ');

export function continuationBytes(messages: readonly RequestMessage[]): number {
  const calls = new Map<string, string>();
  const lines: string[] = [];
  let bare: string | undefined;
  let extraImageBytes = 0;
  for (const m of messages) {
    if (m.role === 'system' || m.role === 'developer') return Infinity;
    const parts: string[] = [];
    for (const b of m.content) {
      if (b.type === 'text') parts.push(b.text);
      else if (b.type === 'image') {
        parts.push('[Image]');
        extraImageBytes += IMAGE_MARK_BYTES;
      } else if (b.type === 'tool-call') {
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
  return Buffer.byteLength(lines.length === 1 && bare ? bare : lines.join('\n\n')) + extraImageBytes;
}

function clipText(text: string, maxBytes: number): string {
  const clean = text.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!clean) return '';
  if (Buffer.byteLength(clean) <= maxBytes) return clean;
  const sep = ' … ';
  const sepBytes = Buffer.byteLength(sep);
  if (maxBytes <= sepBytes) return edge(clean, maxBytes, true);
  const avail = maxBytes - sepBytes;
  const head = Math.floor(avail * 0.65);
  return edge(clean, head, false).trimEnd() + sep + edge(clean, avail - head, true).trimStart();
}

function summarizeCall(name: string, rawArgs: string): string {
  let parsed: unknown;
  try { parsed = JSON.parse(rawArgs); } catch { parsed = undefined; }
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
    const obj = parsed as Record<string, unknown>;
    if (name === 'run_code' || name.endsWith('_run_code')) {
      const desc = typeof obj.description === 'string' && obj.description.trim() ? obj.description.trim() : '';
      if (desc) return `run_code(${clipText(desc, 160)})`;
      if (typeof obj.code === 'string') return `run_code(${clipText(obj.code, 120)})`;
    }
    if (name === 'bash') {
      const desc = typeof obj.description === 'string' && obj.description.trim() ? obj.description.trim() : '';
      const cmd = typeof obj.command === 'string' ? obj.command.trim() : '';
      return `bash(${clipText(desc || cmd, 160)})`;
    }
    if ((name === 'read' || name === 'write' || name === 'edit') && typeof obj.file_path === 'string') {
      return `${name}(${clipText(obj.file_path, 140)})`;
    }
    if ((name === 'grep' || name === 'glob') && typeof obj.pattern === 'string') {
      const where = typeof obj.path === 'string' ? ` in ${obj.path}` : '';
      return `${name}(${clipText(obj.pattern + where, 140)})`;
    }
    if (name.startsWith('timeline_')) {
      return `${name}(${clipText(JSON.stringify(obj), 500)})`;
    }
    if (name === 'ask_user_question' && Array.isArray(obj.questions)) {
      const qs = obj.questions
        .map(q => (q && typeof q === 'object' && 'question' in q && typeof q.question === 'string') ? q.question : '')
        .filter(Boolean).join('; ');
      if (qs) return `ask_user_question(${clipText(qs, 260)})`;
    }
    const compact = JSON.stringify(obj);
    return `${name}(${clipText(compact, 140)})`;
  }
  return name;
}

export function snapshotRawBytes(messages: readonly RequestMessage[], system?: string): number {
  let total = system ? Buffer.byteLength(system) : 0;
  for (const m of messages) {
    for (const b of m.content) {
      if (b.type === 'text') total += Buffer.byteLength(b.text);
      else if (b.type === 'tool-call') total += Buffer.byteLength(b.name) + Buffer.byteLength(b.arguments);
      else if (b.type === 'image') total += IMAGE_MARK_BYTES;
    }
  }
  return total;
}

type DigestEntry = { text: string; bytes: number; priority: number };

function renderChosen(entries: readonly DigestEntry[], chosen: readonly number[], prefix: string): string {
  const out: string[] = [];
  let prevPos = -1;
  for (const pos of chosen) {
    const gap = pos - prevPos - 1;
    if (gap > 0) out.push(`[... ${gap} earlier record(s) omitted ...]`);
    out.push(entries[pos].text);
    prevPos = pos;
  }
  const trailingGap = entries.length - 1 - prevPos;
  if (trailingGap > 0) out.push(`[... ${trailingGap} record(s) omitted ...]`);
  return prefix + out.join('\n\n');
}

export function buildReportDigest(
  messages: readonly RequestMessage[],
  budgetBytes: number,
  header: string,
  callNames = new Map<string, string>(),
): string {
  const entries: DigestEntry[] = [];
  for (const m of messages) {
    if (m.role === 'system' || m.role === 'developer') continue;
    if (m.role === 'user') {
      const isCheckpoint = m.source?.kind === 'compact-checkpoint';
      let imageCount = 0;
      const texts: string[] = [];
      for (const b of m.content) {
        if (b.type === 'text') {
          const stripped = isCheckpoint ? b.text : b.text.replace(SYSTEM_REMINDER_RE, '').trim();
          if (stripped) texts.push(stripped);
        } else if (b.type === 'image') imageCount++;
      }
      const joined = texts.join('\n').trim();
      const imgTag = imageCount ? `[${imageCount} image(s)]` : '';
      const body = [joined ? clipText(joined, isCheckpoint ? 3200 : 1600) : '', imgTag].filter(Boolean).join(' ');
      if (!body) continue;
      const line = `${isCheckpoint ? 'Prior summary' : 'User'}: ${body}`;
      entries.push({ text: line, bytes: Buffer.byteLength(line), priority: 2 });
      continue;
    }
    if (m.role === 'assistant') {
      const texts: string[] = [];
      const calls: string[] = [];
      let timelineHit = false;
      for (const b of m.content) {
        if (b.type === 'text' && b.text.trim()) texts.push(b.text);
        else if (b.type === 'tool-call') {
          callNames.set(b.id, b.name);
          if (b.name.startsWith('timeline_') || ((b.name === 'run_code' || b.name.endsWith('_run_code')) && /tools\.timeline_|tools\.ask_user_question/.test(b.arguments))) timelineHit = true;
          calls.push(summarizeCall(b.name, b.arguments));
        }
      }
      const parts: string[] = [];
      if (texts.length) parts.push(clipText(texts.join('\n'), 1200));
      if (calls.length) parts.push(`[calls: ${clipText(calls.join(', '), 650)}]`);
      if (!parts.length) continue;
      const line = `Assistant: ${parts.join(' ')}`;
      entries.push({ text: line, bytes: Buffer.byteLength(line), priority: texts.length || timelineHit ? 2 : 0 });
      continue;
    }
    if (m.role === 'tool') {
      const name = callNames.get(m.toolCallId) ?? 'tool';
      let imageCount = 0;
      const texts: string[] = [];
      for (const b of m.content) {
        if (b.type === 'text' && b.text.trim()) texts.push(b.text);
        else if (b.type === 'image') imageCount++;
      }
      const raw = texts.join('\n').trim();
      const highSignal = m.isError || name.startsWith('timeline_') || /user answers:|check:|ℹ pass|exitCode/i.test(raw);
      const imgTag = imageCount ? `[${imageCount} image(s)]` : '';
      const body = [raw ? clipText(raw, highSignal ? 640 : 380) : '', imgTag].filter(Boolean).join(' ');
      if (!body) continue;
      const line = `Tool(${name}${m.isError ? ' ERROR' : ''}): ${body}`;
      entries.push({ text: line, bytes: Buffer.byteLength(line), priority: highSignal ? 1 : 0 });
    }
  }
  if (!entries.length) {
    const empty = `${header}\n(No conversation activity recorded.)`;
    return Buffer.byteLength(empty) <= budgetBytes ? empty : edge(empty, budgetBytes, false);
  }
  const prefix = `${header}\n`;
  const prefixBytes = Buffer.byteLength(prefix);
  const fitLatest = (latest: string) => {
    const rem = budgetBytes - prefixBytes;
    return rem > 0 ? prefix + clipText(latest, rem) : edge(latest, budgetBytes, true);
  };
  const totalBytes = entries.reduce((sum, e) => sum + e.bytes, 0) + Math.max(0, entries.length - 1) * 2;
  if (prefixBytes + totalBytes <= budgetBytes) {
    return prefix + entries.map(e => e.text).join('\n\n');
  }
  const picked = new Set<number>();
  let usedText = 0;
  let gaps = 1;
  const bound = (textBytes: number, count: number, gapCount: number) =>
    prefixBytes + textBytes + Math.max(0, count - 1) * 2 + gapCount * GAP_OVERHEAD;
  const nextGaps = (idx: number) => {
    const leftGap = idx > 0 && !picked.has(idx - 1);
    const rightGap = idx + 1 < entries.length && !picked.has(idx + 1);
    return gaps + (leftGap && rightGap ? 1 : !leftGap && !rightGap ? -1 : 0);
  };
  const tryAdd = (idx: number, limit: number): boolean => {
    const g = nextGaps(idx);
    if (bound(usedText + entries[idx].bytes, picked.size + 1, g) > limit) return false;
    picked.add(idx);
    usedText += entries[idx].bytes;
    gaps = g;
    return true;
  };
  const recentLimit = prefixBytes + Math.floor(Math.max(0, budgetBytes - prefixBytes) * 0.68);
  for (let i = entries.length - 1; i >= 0; i--) {
    const limit = picked.size === 0 ? budgetBytes : recentLimit;
    if (!tryAdd(i, limit) && picked.size > 0) break;
  }
  if (picked.size === 0) {
    const latest = entries[entries.length - 1].text;
    const omitLine = entries.length > 1 ? `[... ${entries.length - 1} earlier record(s) omitted ...]\n\n` : '';
    const head = prefix + omitLine;
    const rem = budgetBytes - Buffer.byteLength(head);
    if (rem >= 32) return head + clipText(latest, rem);
    return fitLatest(latest);
  }
  for (const minPriority of [2, 1, 0]) {
    for (let i = 0; i < entries.length; i++) {
      if (picked.has(i) || entries[i].priority < minPriority) continue;
      tryAdd(i, budgetBytes);
    }
  }
  const chosen = [...picked].sort((a, b) => a - b);
  let body = renderChosen(entries, chosen, prefix);
  while (Buffer.byteLength(body) > budgetBytes && chosen.length > 1) {
    chosen.shift();
    body = renderChosen(entries, chosen, prefix);
  }
  if (Buffer.byteLength(body) <= budgetBytes) return body;
  return fitLatest(entries[chosen[0]].text);
}

type ReportThread = {
  mode: 'raw' | 'digest';
  model: string;
  effort: string | undefined;
  system: string | undefined;
  budget: number;
  snapshot: readonly RequestMessage[];
  transcript: RequestMessage[];
  chainCount: number;
};

export type ReportPlan = {
  mode: 'raw' | 'digest';
  chained: boolean;
  rewritten: boolean;
  system: string | undefined;
  messages: RequestMessage[];
  snapshot: readonly RequestMessage[];
  chainCount: number;
  budget: number;
  saveable: boolean;
};

function extractQuestionText(message: RequestMessage): string | undefined {
  if (message.role !== 'user' || message.id || message.source) return;
  const parts: string[] = [];
  for (const b of message.content) {
    if (b.type !== 'text') return;
    parts.push(b.text);
  }
  const text = parts.join('\n').trim();
  return text || undefined;
}

function seedCallNames(messages: readonly RequestMessage[]): Map<string, string> {
  const map = new Map<string, string>();
  for (const m of messages) {
    if (m.role !== 'assistant') continue;
    for (const b of m.content) if (b.type === 'tool-call') map.set(b.id, b.name);
  }
  return map;
}

export function reportDeltaBudget(reportBytes: number): number {
  return reportBytes > 0 ? Math.min(reportBytes, Math.min(10_000, Math.max(4096, Math.floor(reportBytes / 2)))) : REPORT_BUDGET;
}

export class ReportThreads {
  private readonly threads = new Map<string, ReportThread>();

  delete(sessionId: string): void {
    this.threads.delete(sessionId);
  }

  clear(): void {
    this.threads.clear();
  }

  plan(request: GenerateOptions<string>, reportBytes: number, continueReports: boolean): ReportPlan | undefined {
    if (request.purpose !== 'timeline-report' || !request.sessionId || request.tools?.length) return;
    if (request.messages.length < 2) {
      const first = request.messages[0];
      if (first?.role === 'user' && first.content.some(b => b.type === 'text' && b.text.startsWith(REPAIR_PREFIX))) {
        this.threads.delete(request.sessionId);
      }
      return;
    }
    const question = request.messages.at(-1);
    if (!question) return;
    const questionText = extractQuestionText(question);
    if (!questionText) return;
    const snapshot = request.messages.slice(0, -1);
    const hasConversation = snapshot.some(m => m.role === 'assistant' || m.role === 'tool' || (m.role === 'user' && m.source?.kind === 'user'));
    if (!hasConversation) return;
    const deltaBudget = reportDeltaBudget(reportBytes);
    const prev = continueReports ? this.threads.get(request.sessionId) : undefined;
    if (prev
      && prev.chainCount < MAX_REPORT_CHAIN
      && prev.model === request.model
      && prev.effort === request.reasoningEffort
      && prev.budget === reportBytes
      && (prev.mode === 'digest' || prev.system === request.system)
      && snapshot.length >= prev.snapshot.length
      && prev.snapshot.every((m, i) => sameMessage(m, snapshot[i]))) {
      const delta = snapshot.slice(prev.snapshot.length);
      if (prev.mode === 'raw' && continuationBytes([...delta, question]) <= Math.min(REPORT_BUDGET, deltaBudget)) {
        return {
          mode: 'raw',
          chained: true,
          rewritten: true,
          system: request.system,
          messages: [...prev.transcript, ...delta, question],
          snapshot,
          chainCount: prev.chainCount + 1,
          budget: reportBytes,
          saveable: true,
        };
      }
      if (reportBytes > 0) {
        const callNames = seedCallNames(prev.snapshot);
        const deltaText = delta.length
          ? buildReportDigest(delta, deltaBudget, 'New conversation activity since the previous report:', callNames)
          : 'New conversation activity since the previous report:\n(No new conversation events.)';
        const nextUser: RequestMessage = {
          role: 'user',
          content: [{ type: 'text', text: `${deltaText}\n\n---\n\n${questionText}` }],
        };
        if (continuationBytes([nextUser]) <= REPORT_BUDGET) {
          return {
            mode: prev.mode,
            chained: true,
            rewritten: true,
            system: prev.mode === 'digest' ? REPORT_SYSTEM_PROMPT : request.system,
            messages: [...prev.transcript, nextUser],
            snapshot,
            chainCount: prev.chainCount + 1,
            budget: reportBytes,
            saveable: true,
          };
        }
      }
    }
    if (reportBytes > 0 && snapshotRawBytes(snapshot, request.system) > reportBytes) {
      const digest = buildReportDigest(snapshot, reportBytes, 'Structured conversation record for this Timeline report:');
      const userMsg: RequestMessage = {
        role: 'user',
        content: [{ type: 'text', text: `${digest}\n\n---\n\n${questionText}` }],
      };
      return {
        mode: 'digest',
        chained: false,
        rewritten: true,
        system: REPORT_SYSTEM_PROMPT,
        messages: [userMsg],
        snapshot,
        chainCount: 1,
        budget: reportBytes,
        saveable: continueReports,
      };
    }
    return {
      mode: 'raw',
      chained: false,
      rewritten: false,
      system: request.system,
      messages: request.messages.slice(),
      snapshot,
      chainCount: 1,
      budget: reportBytes,
      saveable: continueReports,
    };
  }

  private save(sessionId: string, thread: ReportThread): void {
    this.threads.delete(sessionId);
    this.threads.set(sessionId, thread);
    if (this.threads.size > MAX_REPORT_SESSIONS) {
      const oldest = this.threads.keys().next().value;
      if (oldest !== undefined) this.threads.delete(oldest);
    }
  }

  async *wrap(
    request: GenerateOptions<string>,
    plan: ReportPlan,
    dispatch: (plan: ReportPlan, retry: boolean) => AsyncIterable<StreamChunk>,
  ): AsyncGenerator<StreamChunk> {
    const sessionId = request.sessionId!;
    const blocks = new Map<number, string>();
    let emitted = false;
    let finished = false;
    try {
      for await (const chunk of dispatch(plan, false)) {
        if (chunk.type === 'text-delta') {
          blocks.set(chunk.index, (blocks.get(chunk.index) ?? '') + chunk.text);
          emitted = true;
        } else if (chunk.type === 'block-end' && chunk.block.type === 'text') {
          blocks.set(chunk.index, chunk.block.text);
          emitted = true;
        } else if (chunk.type === 'reasoning-delta' || chunk.type === 'tool-call-delta') {
          emitted = true;
        }
        if (chunk.type === 'finish') {
          finished = true;
          if (plan.chained && !emitted && chunk.reason.kind === 'error' && chunk.reason.failure.code === 'CONTEXT_WINDOW_EXCEEDED') {
            this.threads.delete(sessionId);
            const fresh = this.plan(request, plan.budget, false);
            if (fresh) {
              const saveableFresh: ReportPlan = { ...fresh, saveable: plan.saveable };
              yield* this.wrap(request, saveableFresh, (nextPlan) => dispatch(nextPlan, true));
              return;
            }
          }
          if (chunk.reason.kind === 'stop') {
            if (plan.saveable) {
              const answerText = [...blocks.entries()].sort((a, b) => a[0] - b[0]).map(([, t]) => t).join('');
              if (answerText.trim().length > 0) {
                const reply: RequestMessage = {
                  role: 'assistant',
                  id: `timeline-report-${plan.chainCount}` as MessageId,
                  source: { kind: 'model', provider: request.provider, model: request.model },
                  content: [{ type: 'text', text: answerText }],
                };
                this.save(sessionId, {
                  mode: plan.mode,
                  model: request.model,
                  effort: request.reasoningEffort,
                  system: plan.system,
                  budget: plan.budget,
                  snapshot: plan.snapshot,
                  transcript: [...plan.messages, reply],
                  chainCount: plan.chainCount,
                });
              } else if (plan.chained) {
                this.threads.delete(sessionId);
              }
            }
          } else if (plan.chained) {
            this.threads.delete(sessionId);
          }
        }
        yield chunk;
      }
    } finally {
      if (!finished && plan.chained) this.threads.delete(sessionId);
    }
  }
}
