import { createHash, randomUUID } from 'node:crypto';
import type { Context } from '@deepseek-ai/cordis';
import type { GenerateOptions, StreamChunk } from '@deepseek-ai/dsh-llm';
import type {} from '@deepseek-ai/dsh-llm-pi-ai';

type Send = () => AsyncIterable<StreamChunk>;
type Pending = Map<string, Promise<boolean>>;
type HeaderMeta = Pick<GenerateOptions<string>, 'provider' | 'model' | 'sessionId' | 'purpose'>;

export function target(route?: { provider: string; model: string }): boolean {
  return route?.provider === 'magpie' && /^agy-tui\/[^/\s]+$/.test(route.model);
}

function shortHash(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);
}

export function scopedSessionHeader(request: HeaderMeta, existing: string | null, sessionAffinity: boolean): string | undefined {
  if (!target(request)) return;
  if (request.purpose && request.purpose !== 'compaction') {
    const prefix = request.purpose === 'timeline-report' ? 'dsh-timeline-' : 'dsh-bg-';
    return prefix + shortHash([request.purpose, request.sessionId ?? randomUUID(), existing ?? '']);
  }
  if (sessionAffinity && !existing && request.sessionId) {
    return 'dsh-main-' + shortHash(['main', request.sessionId]);
  }
}

export function registerSessionHeaders(ctx: Context, sessionAffinity: boolean): void {
  ctx.on('llm-pi-ai/request-headers', (request, _headers, next) => {
    const headers = next();
    const existing = headers.get('x-magpie-session') || headers.get('x-magpie-conversation');
    const scoped = scopedSessionHeader(request, existing, sessionAffinity);
    if (scoped) {
      if (request.purpose && request.purpose !== 'compaction') headers.delete('x-magpie-conversation');
      headers.set('x-magpie-session', scoped);
    }
    return headers;
  }, { prepend: true });
}

export function handoffKey(request: GenerateOptions<string>): string | undefined {
  if (!request.sessionId) return;
  for (let i = request.messages.length - 1; i >= 0; i--) {
    const message = request.messages[i];
    if (message.role === 'assistant') return;
    if (message.role === 'tool') return JSON.stringify([request.sessionId, message.toolCallId]);
  }
}

function isEffectiveContent(chunk: StreamChunk): boolean {
  if (chunk.type === 'text-delta' || chunk.type === 'reasoning-delta') return chunk.text.length > 0;
  return chunk.type === 'tool-call-delta' || chunk.type === 'block-end';
}

function leadStream(stream: AsyncIterable<StreamChunk>, settle: (ok: boolean) => void): AsyncIterable<StreamChunk> {
  let waiting = true;
  const finish = (ok: boolean) => {
    if (!waiting) return;
    waiting = false;
    settle(ok);
  };
  async function* iterate(): AsyncGenerator<StreamChunk> {
    try {
      for await (const chunk of stream) {
        if (waiting) {
          if (chunk.type === 'finish') finish(chunk.reason.kind !== 'error' && chunk.reason.kind !== 'aborted');
          else if (isEffectiveContent(chunk)) finish(true);
        }
        yield chunk;
      }
    } finally {
      finish(false);
    }
  }
  return {
    [Symbol.asyncIterator](): AsyncIterator<StreamChunk> {
      const iter = iterate();
      return {
        next: () => iter.next(),
        return: () => { finish(false); return iter.return(undefined); },
        throw: (error?: unknown) => { finish(false); return iter.throw(error); },
      };
    },
  };
}

async function* followStream(ready: Promise<boolean>, signal: AbortSignal | undefined, send: Send): AsyncGenerator<StreamChunk> {
  signal?.throwIfAborted();
  let cancel!: () => void;
  const aborted = new Promise<never>((_, reject) => { cancel = () => reject(signal?.reason); });
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    const accepted = await Promise.race([ready, aborted]);
    signal?.throwIfAborted();
    if (!accepted) throw new Error('Background request skipped because the main tool handoff did not complete');
  } finally { signal?.removeEventListener('abort', cancel); }
  yield* send();
}

export function createHandoffGate() {
  const pending: Pending = new Map();
  return {
    lead(key: string, stream: AsyncIterable<StreamChunk>): AsyncIterable<StreamChunk> {
      let release!: (ok: boolean) => void;
      const ready = new Promise<boolean>(resolve => { release = resolve; });
      pending.set(key, ready);
      const settle = (ok: boolean) => {
        if (pending.get(key) === ready) pending.delete(key);
        release(ok);
      };
      return leadStream(stream, settle);
    },
    follow(key: string, signal: AbortSignal | undefined, send: Send): AsyncIterable<StreamChunk> {
      const ready = pending.get(key);
      return ready ? followStream(ready, signal, send) : send();
    },
  };
}
