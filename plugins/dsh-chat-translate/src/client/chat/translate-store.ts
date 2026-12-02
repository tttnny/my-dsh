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

interface PendingBlock {
  text: string;
  retry: boolean;
}

interface PendingRow {
  generation: number;
  blocks: Map<number, PendingBlock>;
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
  private pending = new Map<string, PendingRow>();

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
    for (const [rowKey, row] of this.rows) {
      const needsConfiguration = row.outcomes.some((outcome) => outcome?.reason === 'not-configured');
      if (needsConfiguration) {
        this.rows.set(rowKey, {
          ...row,
          status: 'pending',
          outcomes: row.outcomes.map((outcome) => outcome?.reason === 'not-configured' ? null : outcome),
          retrying: [],
        });
      } else if (row.retrying.length > 0) {
        this.rows.set(rowKey, { ...row, retrying: [] });
      }
    }
    this.bump();
  }

  reset(): void {
    this.rows.clear();
    this.pending.clear();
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
    const previous = this.pending.get(rowKey);
    const inflight = previous?.generation === generation ? previous.blocks : new Map<number, PendingBlock>();
    let retries = normalizeRetries(options.retries);
    let seed: (BlockOutcome | null)[] | null = null;
    let previousFrozen = 0;
    let resuming = false;

    const sameBody = current !== undefined && sameTexts(current.texts, next);
    if (current !== undefined && (sameBody || isAppendOnly(current.texts.slice(0, current.settledThrough), next))) {
      resuming = current.status === 'pending' && previous?.generation !== generation;
      if (resuming) {
        const interrupted = previous === undefined ? [] : retryIndexes(previous.blocks);
        retries = normalizeRetries([...retries, ...interrupted]);
      } else if (retries.length === 0 && frozen <= current.settledThrough && sameBody) {
        return false;
      }
      previousFrozen = Math.min(current.settledThrough, next.length);
      seed = current.outcomes.map((outcome) => (outcome === null ? null : { ...outcome }));
    }

    for (const [index, block] of inflight) {
      if (index >= frozen || next[index] !== block.text) inflight.delete(index);
    }
    const plan = this.planFor(next, frozen, retries, resuming ? 0 : previousFrozen, seed, inflight);
    for (const [index, block] of plan.sending) inflight.set(index, block);
    if (inflight.size > 0) this.pending.set(rowKey, { generation, blocks: inflight });
    else this.pending.delete(rowKey);

    this.rows.delete(rowKey);
    this.rows.set(rowKey, {
      status: inflight.size > 0 ? 'pending' : 'settled',
      texts: next,
      outcomes: plan.outcomes,
      settledThrough: settleThrough(previousFrozen, frozen),
      retrying: retryIndexes(inflight),
    });
    this.prune();
    this.bump();

    if (plan.sending.size === 0 || generation !== this.generation) return false;
    void this.run(generation, rowKey, plan.sending);
    return true;
  }

  private planFor(
    texts: readonly string[],
    frozen: number,
    retries: readonly number[],
    previousFrozen: number,
    seed: readonly (BlockOutcome | null)[] | null,
    inflight: ReadonlyMap<number, PendingBlock>
  ): { sending: Map<number, PendingBlock>; outcomes: (BlockOutcome | null)[] } {
    const outcomes: (BlockOutcome | null)[] = texts.map((_, index) => seed?.[index] ?? null);
    const retrySet = new Set(retries);
    const sending = new Map<number, PendingBlock>();

    for (let index = 0; index < texts.length; index++) {
      const text = texts[index] ?? '';
      if (index >= frozen) {
        outcomes[index] = null;
        continue;
      }
      const kept = seed?.[index];
      if (kept?.ok === true) continue;
      if (inflight.has(index)) continue;
      const cached = this.translated.get(text);
      if (cached !== undefined) {
        outcomes[index] = { translated: cached, ok: true };
        continue;
      }
      if (retrySet.has(index)) {
        if (outcomes[index] === null || outcomes[index] === undefined) {
          outcomes[index] = { translated: text, ok: false };
        }
        sending.set(index, { text, retry: true });
        continue;
      }
      if (kept !== null && kept !== undefined) continue;
      if (index < previousFrozen) continue;
      if (outcomes[index] === null) {
        sending.set(index, { text, retry: false });
      }
    }
    return { sending, outcomes };
  }

  private async run(
    generation: number,
    rowKey: string,
    sending: ReadonlyMap<number, PendingBlock>
  ): Promise<void> {
    const sent = [...sending];
    let cursor = 0;
    for (const batch of chunkTexts(sent.map(([, block]) => block.text))) {
      if (generation !== this.generation) return;
      let results: ReplyBlockResult[] = [];
      try {
        results = await this.fetch(batch);
      } catch {
        results = [];
      }
      if (generation !== this.generation) return;
      const live = this.rows.get(rowKey);
      const inflight = this.pending.get(rowKey)?.blocks;
      const outcomes = live === undefined ? undefined : [...live.outcomes];
      for (let i = 0; i < batch.length; i++) {
        const entry = sent[cursor + i];
        if (entry === undefined) break;
        const [index, request] = entry;
        const { text } = request;
        const result = results[i];
        const translated = result?.ok && result.translated?.trim() ? result.translated : undefined;
        if (translated !== undefined) this.translated.set(text, translated);
        if (outcomes === undefined || inflight?.get(index) !== request) continue;
        const detail = typeof result?.detail === 'string' && result.detail !== '' ? result.detail : undefined;
        outcomes[index] = translated !== undefined ? { translated, ok: true } : {
          translated: text,
          ok: false,
          ...(detail === undefined ? {} : { detail }),
          ...(result?.reason === 'not-configured' ? { reason: 'not-configured' as const } : {}),
        };
        inflight.delete(index);
      }
      cursor += batch.length;
      if (live === undefined || inflight === undefined || outcomes === undefined) continue;
      const done = inflight.size === 0;
      if (done) this.pending.delete(rowKey);
      this.rows.set(rowKey, {
        ...live,
        status: done ? 'settled' : 'pending',
        outcomes,
        retrying: retryIndexes(inflight),
      });
      this.bump();
    }
  }

  private prune(): void {
    while (this.rows.size > MAX_TRANSLATED_ROWS) {
      const oldest = this.rows.keys().next().value;
      if (oldest === undefined) break;
      this.rows.delete(oldest);
      this.pending.delete(oldest);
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

function retryIndexes(blocks: ReadonlyMap<number, PendingBlock>): number[] {
  return normalizeRetries([...blocks].filter(([, block]) => block.retry).map(([index]) => index));
}

export function createTranslateStore(fetcher: ReplyFetcher): ChatTranslateStore {
  return new ChatTranslateStore(fetcher);
}

export const chatTranslate = createTranslateStore(requestTranslateReply);
