import { requestTranslateReply } from '../translate/api.ts';
import type { ReplyBlockResult } from '../../server/types.ts';
import { estimateTokens, REPLY_MAX_INPUT_TOKENS } from '../../server/pipeline/blocks.ts';

export type BlockFailKind = 'channel' | 'not-configured';

export interface BlockOutcome {
  translated: string;
  ok: boolean;
  detail?: string;
  reason?: BlockFailKind;
}

export interface RowState {
  status: 'pending' | 'settled';
  texts: readonly string[];
  outcomes: readonly (BlockOutcome | null)[];
  settledThrough: number;
  retrying: readonly number[];
}

export type ReplyFetcher = (texts: string[]) => Promise<ReplyBlockResult[]>;

export interface EnsureOptions {
  frozen?: number;
  retries?: readonly number[];
}

export const MAX_TRANSLATED_ROWS = 200;

export const REQUEST_TOKEN_BUDGET = REPLY_MAX_INPUT_TOKENS;

export function chunkTexts(texts: readonly string[]): string[][] {
  const batches: string[][] = [];
  let current: string[] = [];
  let tokens = 0;
  for (const text of texts) {
    const cost = Math.max(estimateTokens(text), 1);
    if (current.length > 0 && tokens + cost > REQUEST_TOKEN_BUDGET) {
      batches.push(current);
      current = [];
      tokens = 0;
    }
    current.push(text);
    tokens += cost;
  }
  if (current.length > 0) batches.push(current);
  return batches;
}

export function sameTexts(a: readonly string[], b: readonly string[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function isAppendOnly(prev: readonly string[], next: readonly string[]): boolean {
  if (next.length < prev.length) return false;
  for (let i = 0; i < prev.length; i++) {
    if (prev[i] !== next[i]) return false;
  }
  return true;
}

export class ChatTranslateStore {
  private rows = new Map<string, RowState>();
  private listeners = new Set<() => void>();
  private version = 0;
  private generation = 0;
  private fetch: ReplyFetcher;
  private translated = new Map<string, string>();
  private pending = new Map<string, { texts: Map<number, string> }>();

  constructor(fetcher: ReplyFetcher) {
    this.fetch = fetcher;
  }

  getVersion(): number {
    return this.version;
  }

  getGeneration(): number {
    return this.generation;
  }

  dropTranslations(): void {
    this.generation += 1;
    this.translated.clear();
    for (const [rowKey, request] of this.pending) {
      const row = this.rows.get(rowKey);
      if (row === undefined) continue;
      const retrying = [...request.texts].filter(([index, text]) => row.texts[index] === text && row.outcomes[index]?.ok === false);
      this.rows.set(rowKey, { ...row, retrying: retrying.map(([index]) => index) });
    }
    this.pending.clear();
    this.bump();
  }

  reset(): void {
    this.rows.clear();
    this.dropTranslations();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getState(rowKey: string): RowState | undefined {
    const state = this.rows.get(rowKey);
    if (state === undefined) return undefined;
    this.rows.delete(rowKey);
    this.rows.set(rowKey, state);
    return state;
  }

  ensure(rowKey: string, texts: readonly string[], options: EnsureOptions = {}): boolean {
    const generation = this.generation;
    const next = [...texts];
    const frozen = clampFrozen(options.frozen ?? next.length, next.length);
    const current = this.rows.get(rowKey);
    const inflight = this.pending.get(rowKey);
    let retries = normalizeRetries(options.retries);
    let seed: (BlockOutcome | null)[] | null = null;
    let previousFrozen = 0;
    let resuming = false;

    const sameGeneration = current !== undefined && sameTexts(current.texts, next);
    if (current !== undefined && (sameGeneration || isAppendOnly(current.texts.slice(0, current.settledThrough), next))) {
      resuming = current.status === 'pending' && inflight === undefined;
      if (resuming) retries = normalizeRetries([...retries, ...current.retrying]);
      else {
        if (sameGeneration && current.status === 'pending') return false;
        if (retries.length === 0 && frozen <= current.settledThrough && sameGeneration) return false;
      }
      previousFrozen = Math.min(current.settledThrough, next.length);
      seed = current.outcomes.map((outcome) => (outcome === null ? null : { ...outcome }));
    }

    const plan = this.planFor(next, frozen, retries, resuming ? 0 : previousFrozen, seed, inflight);

    if (plan.indexes.length > 0) {
      const entry = inflight ?? { texts: new Map<number, string>() };
      for (let i = 0; i < plan.indexes.length; i++) {
        entry.texts.set(plan.indexes[i]!, next[plan.indexes[i]!] ?? '');
      }
      this.pending.set(rowKey, entry);
    }

    const work = plan.indexes.length > 0;
    this.rows.delete(rowKey);
    this.rows.set(rowKey, {
      status: work || (inflight !== undefined && inflight.texts.size > 0) ? 'pending' : 'settled',
      texts: next,
      outcomes: plan.outcomes,
      settledThrough: settleThrough(previousFrozen, frozen),
      retrying: work ? plan.retrying : [],
    });
    this.prune();
    this.bump();

    if (!work || generation !== this.generation) return false;
    void this.run(generation, rowKey, next, frozen, plan.indexes, plan.sending);
    return true;
  }

  private planFor(
    texts: readonly string[],
    frozen: number,
    retries: readonly number[],
    previousFrozen: number,
    seed: readonly (BlockOutcome | null)[] | null,
    inflight: { texts: Map<number, string> } | undefined
  ): { indexes: number[]; sending: string[]; outcomes: (BlockOutcome | null)[]; retrying: number[] } {
    const outcomes: (BlockOutcome | null)[] = texts.map((_, index) => seed?.[index] ?? null);
    const retrySet = new Set(retries);
    const indexes: number[] = [];
    const sending: string[] = [];

    for (let index = 0; index < texts.length; index++) {
      const text = texts[index] ?? '';
      if (index >= frozen) {
        outcomes[index] = null;
        continue;
      }
      const kept = seed?.[index];
      if (kept?.ok === true) continue;
      const cached = this.translated.get(text);
      if (cached !== undefined) {
        outcomes[index] = { translated: cached, ok: true };
        continue;
      }
      if (inflight?.texts.get(index) === text) {
        continue;
      }
      if (retrySet.has(index)) {
        if (outcomes[index] === null || outcomes[index] === undefined) {
          outcomes[index] = { translated: text, ok: false };
        }
        indexes.push(index);
        sending.push(text);
        continue;
      }
      if (kept !== null && kept !== undefined) continue;
      if (index < previousFrozen) continue;
      if (outcomes[index] === null) {
        indexes.push(index);
        sending.push(text);
        outcomes[index] = null;
      }
    }
    return { indexes, sending, outcomes, retrying: indexes };
  }

  private async run(
    generation: number,
    rowKey: string,
    body: readonly string[],
    frozen: number,
    indexes: readonly number[],
    sending: readonly string[]
  ): Promise<void> {
    const collected = new Map<number, BlockOutcome>();
    const sent = new Map<number, string>();
    for (let i = 0; i < indexes.length; i++) sent.set(indexes[i]!, sending[i] ?? '');

    let cursor = 0;
    for (const batch of chunkTexts(sending)) {
      if (generation !== this.generation) return;
      let results: ReplyBlockResult[] = [];
      try {
        results = await this.fetch(batch);
      } catch {
        results = [];
      }
      if (generation !== this.generation) return;
      for (let i = 0; i < batch.length; i++) {
        const index = indexes[cursor + i];
        if (index === undefined) break;
        const text = batch[i] ?? '';
        const result = results[i];
        if (result !== undefined && result.ok && result.translated && result.translated.trim()) {
          collected.set(index, { translated: result.translated, ok: true });
          this.translated.set(text, result.translated);
        } else {
          const detail = typeof result?.detail === 'string' && result.detail !== '' ? result.detail : undefined;
          collected.set(index, {
            translated: body[index] ?? text,
            ok: false,
            ...(detail === undefined ? {} : { detail }),
            ...(result?.reason === 'not-configured' ? { reason: 'not-configured' as const } : {}),
          });
        }
      }
      cursor += batch.length;
      this.commit(rowKey, frozen, indexes, sent, collected);
    }
    if (generation === this.generation) this.commit(rowKey, frozen, indexes, sent, collected, true);
  }

  private commit(
    rowKey: string,
    frozen: number,
    indexes: readonly number[],
    sent: ReadonlyMap<number, string>,
    collected: ReadonlyMap<number, BlockOutcome>,
    finish = false
  ): void {
    const live = this.rows.get(rowKey);
    const inflight = this.pending.get(rowKey);
    if (live === undefined || inflight === undefined) {
      if (finish) this.pending.delete(rowKey);
      return;
    }
    const outcomes: (BlockOutcome | null)[] = live.outcomes.map((outcome) => (outcome === null ? null : { ...outcome }));
    for (const [index, outcome] of collected) {
      if (inflight.texts.get(index) !== sent.get(index) || live.texts[index] !== sent.get(index)) continue;
      outcomes[index] = outcome;
    }
    for (const [index, text] of sent) {
      if (collected.has(index) && inflight.texts.get(index) === text) inflight.texts.delete(index);
    }
    const retrying = finish ? [] : indexes.filter((index) => inflight.texts.has(index));
    const done = finish && inflight.texts.size === 0;
    if (done) this.pending.delete(rowKey);
    this.rows.set(rowKey, {
      status: done ? 'settled' : 'pending',
      texts: live.texts,
      outcomes,
      settledThrough: settleThrough(live.settledThrough, frozen),
      retrying,
    });
    this.bump();
  }

  private prune(): void {
    while (this.rows.size > MAX_TRANSLATED_ROWS) {
      const oldest = this.rows.keys().next().value;
      if (oldest === undefined) break;
      this.rows.delete(oldest);
    }
  }

  private bump(): void {
    this.version += 1;
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch {
      }
    }
  }
}

function settleThrough(current: number, frozen: number): number {
  return Math.max(current, frozen);
}

function clampFrozen(frozen: number, length: number): number {
  if (!Number.isFinite(frozen) || frozen < 0) return 0;
  return Math.min(Math.floor(frozen), length);
}

function normalizeRetries(retries: readonly number[] | undefined): number[] {
  if (retries === undefined || retries.length === 0) return [];
  const unique = new Set<number>();
  for (const index of retries) {
    if (Number.isInteger(index) && index >= 0) unique.add(index);
  }
  return [...unique].sort((a, b) => a - b);
}

export function createTranslateStore(fetcher: ReplyFetcher): ChatTranslateStore {
  return new ChatTranslateStore(fetcher);
}

export const chatTranslate = createTranslateStore(requestTranslateReply);
