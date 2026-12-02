import { describeError } from '../describe-error.ts';
import { TranslationFailure } from './types.ts';
import type {
  ITranslationAdapter,
  PluginConfig,
  ReplyBlockResult,
  TranslateFailureKind,
} from './types.ts';
import type { ConfigManager } from './config.ts';
import { LruDiskCache } from './cache.ts';
import { cacheGeneration } from './prompt-revision.ts';
import type { KeyReader } from './credentials.ts';
import { OpenAiCompatibleAdapter } from './adapters/openai.ts';
import {
  buildBatchPayload,
  createBatchFormat,
  packPieces,
  splitBatchTranslation,
  splitOversizedBlock,
  splitParagraphs,
  REPLY_MAX_OUTPUT_TOKENS,
} from './pipeline/blocks.ts';
import {
  linkCountsMatch,
  repairShape,
  restoreLinkTargets,
  splitMarkdownSegments,
  type ShapeRepair,
} from './pipeline/segments.ts';

const CHANNEL_ID = 'openai';

interface ReplyPiece {
  block: number;
  index: number;
  text: string;
  head: string;
  tail: string;
}

function replyPieceKey(piece: { block: number; index: number }): string {
  return `${piece.block}:${piece.index}`;
}

type BlockPart = { verbatim: string } | { piece: number };

interface FailureRecord {
  detail: string;
  reason: TranslateFailureKind;
}

type FailureLedger = Map<string, FailureRecord>;

function classifyError(err: unknown): FailureRecord {
  if (err instanceof TranslationFailure) return { detail: err.message, reason: err.reason };
  return { detail: describeError(err), reason: 'channel' };
}

function recordLedgerFailure(
  ledger: FailureLedger,
  keys: readonly string[],
  failure: FailureRecord
): void {
  for (const key of keys) {
    if (!ledger.has(key)) ledger.set(key, failure);
  }
}

function blockFailure(
  ledger: FailureLedger,
  block: number,
  missing: readonly number[]
): FailureRecord {
  for (const index of missing) {
    const failure = ledger.get(replyPieceKey({ block, index }));
    if (failure !== undefined) return failure;
  }
  return { detail: 'no translation came back', reason: 'channel' };
}

function stripEdges(chunk: string): { core: string; head: string; tail: string } | null {
  const head = /^[ \t\r\n]*/.exec(chunk)![0];
  if (head.length >= chunk.length) return null;
  const body = chunk.slice(head.length);
  const tail = /[ \t\r\n]*$/.exec(body)![0];
  const core = body.slice(0, body.length - tail.length);
  return core === '' ? null : { core, head, tail };
}

export class TranslationDispatcher {
  private configManager: ConfigManager;
  private cache: LruDiskCache;
  private adapters = new Map<string, ITranslationAdapter>();
  private revision = '';
  private generation = 0;
  private replyTail: Promise<void> = Promise.resolve();

  constructor(configManager: ConfigManager, cache: LruDiskCache, credentials?: KeyReader) {
    this.configManager = configManager;
    this.cache = cache;

    this.registerAdapter(new OpenAiCompatibleAdapter(credentials ?? { getApiKey: () => '' }));
  }

  watchConfig(): () => void {
    this.updateGeneration(this.configManager.getConfig());
    return this.configManager.onConfigChange((config) => this.updateGeneration(config));
  }

  private updateGeneration(config: PluginConfig): number {
    const revision = cacheGeneration(config);
    if (revision !== this.revision) {
      this.revision = revision;
      this.generation += 1;
      this.cache.setRevision(revision);
    }
    return this.generation;
  }

  private registerAdapter(adapter: ITranslationAdapter): void {
    this.adapters.set(adapter.id, adapter);
  }

  async translateReplyBlocks(blocks: string[]): Promise<ReplyBlockResult[]> {
    const originals = (): ReplyBlockResult[] => blocks.map((translated) => ({ translated, ok: false }));
    const results = originals();

    const config = this.configManager.getConfig();
    const generation = this.updateGeneration(config);
    const isCurrent = () => generation === this.updateGeneration(this.configManager.getConfig());
    if (!config.enabled) return results;

    const adapter = this.adapters.get(CHANNEL_ID);
    if (!adapter || !adapter.isAvailable(config)) {
      return results.map((result) => ({
        ...result,
        reason: 'not-configured' as const,
        detail: this.configManager.describeMissing(config),
      }));
    }

    const pieces: ReplyPiece[] = [];
    const partsByBlock = new Map<number, BlockPart[]>();

    for (let block = 0; block < blocks.length; block++) {
      const raw = blocks[block] ?? '';
      if (raw.trim() === '') continue;
      const cached = this.cache.get(raw);
      if (cached) {
        results[block] = { translated: cached, ok: true };
        continue;
      }
      const parts: BlockPart[] = [];
      let count = 0;
      for (const segment of splitMarkdownSegments(raw)) {
        const edges = segment.kind === 'code' ? null : stripEdges(segment.text);
        if (edges === null) {
          parts.push({ verbatim: segment.text });
          continue;
        }
        for (const chunk of splitOversizedBlock(segment.text)) {
          const pieceEdges = stripEdges(chunk);
          if (pieceEdges === null) {
            parts.push({ verbatim: chunk });
            continue;
          }
          parts.push({ piece: count });
          pieces.push({ block, index: count, text: pieceEdges.core, head: pieceEdges.head, tail: pieceEdges.tail });
          count += 1;
        }
      }
      partsByBlock.set(block, parts);
    }

    const ledger: FailureLedger = new Map();
    const translated = new Map<string, string>();
    for (const batch of packPieces(pieces)) {
      const outcome = await this.runReplySerial(() =>
        isCurrent() ? this.translateReplyBatch(adapter, batch, config, ledger, isCurrent) : undefined
      );
      if (outcome === undefined || !isCurrent()) return originals();
      for (const [key, value] of outcome) translated.set(key, value);
    }

    for (const block of partsByBlock.keys()) {
      const parts: string[] = [];
      const missing: number[] = [];
      for (const part of partsByBlock.get(block) ?? []) {
        if ('verbatim' in part) {
          parts.push(part.verbatim);
          continue;
        }
        const value = translated.get(replyPieceKey({ block, index: part.piece }));
        if (value === undefined) {
          missing.push(part.piece);
          continue;
        }
        parts.push(value);
      }
      if (missing.length > 0) {
        const failure = blockFailure(ledger, block, missing);
        results[block].detail = failure.detail;
        results[block].reason = failure.reason;
        continue;
      }
      const original = blocks[block]!;
      const finalText = parts.join('');
      this.cache.set(original, finalText);
      results[block] = { translated: finalText, ok: true };
    }

    return results;
  }

  private async translateReplyBatch(
    adapter: ITranslationAdapter,
    batch: ReplyPiece[],
    config: PluginConfig,
    ledger: FailureLedger,
    isCurrent: () => boolean
  ): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    const stragglers: ReplyPiece[] = [];
    try {
      const answers = await this.fetchReplyAnswers(adapter, batch.map((piece) => piece.text), config);
      batch.forEach((piece, index) => {
        const answer = answers[index] ?? '';
        const repair = repairShape(piece.text, answer);
        if (repair.text !== null) {
          out.set(replyPieceKey(piece), this.assemble(piece, repair.text, true));
        } else {
          stragglers.push(piece);
        }
      });
    } catch (err) {
      recordLedgerFailure(ledger, batch.map((piece) => replyPieceKey(piece)), classifyError(err));
      console.warn(
        `[dsh-chat-translate] reply batch of ${batch.length} failed, retrying per block: ${describeError(err)}`
      );
      stragglers.push(...batch);
    }

    for (const piece of stragglers) {
      const key = replyPieceKey(piece);
      if (out.has(key)) continue;
      let accepted: { answer: string; repair: ShapeRepair } | null = null;
      let verifyParagraphs = false;
      for (let attempt = 0; attempt < 2; attempt++) {
        if (!isCurrent()) return out;
        let answer: string;
        try {
          answer = verifyParagraphs
            ? await this.verifyReplyParagraphs(adapter, piece.text, config)
            : (await this.fetchReplyAnswers(adapter, [piece.text], config))[0]!;
        } catch (err) {
          if (accepted === null) {
            recordLedgerFailure(ledger, [key], classifyError(err));
            console.warn(
              `[dsh-chat-translate] reply block ${piece.block} #${piece.index} failed, keeping the original: ${describeError(err)}`
            );
          }
          break;
        }
        accepted = { answer, repair: repairShape(piece.text, answer, verifyParagraphs) };
        if (accepted.repair.text !== null) break;
        verifyParagraphs = accepted.repair.verifyParagraphs === true;
      }
      if (accepted === null) continue;
      const { answer, repair } = accepted;
      if (repair.text !== null) {
        out.set(key, this.assemble(piece, repair.text, true));
        continue;
      }
      if (repair.verifyParagraphs) {
        recordLedgerFailure(ledger, [key], { detail: repair.error ?? '', reason: 'channel' });
        console.warn(
          `[dsh-chat-translate] reply block ${piece.block} #${piece.index} keeping the original: ${repair.error}`
        );
        continue;
      }
      console.warn(
        `[dsh-chat-translate] reply block ${piece.block} #${piece.index} shape kept as the model wrote it: ${repair.error}`
      );
      out.set(key, this.assemble(piece, answer, linkCountsMatch(piece.text, answer)));
    }
    return out;
  }

  private assemble(piece: ReplyPiece, text: string, restoreLinks: boolean): string {
    return piece.head + (restoreLinks ? restoreLinkTargets(piece.text, text) : text) + piece.tail;
  }

  private async verifyReplyParagraphs(
    adapter: ITranslationAdapter,
    text: string,
    config: PluginConfig
  ): Promise<string> {
    const paragraphs = splitParagraphs(text).map((paragraph) => stripEdges(paragraph)!);
    const answers = await this.fetchReplyAnswers(adapter, paragraphs.map((paragraph) => paragraph.core), config);
    return paragraphs.map((paragraph, index) => paragraph.head + answers[index] + paragraph.tail).join('');
  }

  private async fetchReplyAnswers(
    adapter: ITranslationAdapter,
    pieces: string[],
    config: PluginConfig
  ): Promise<string[]> {
    const timeout = config.aiTimeoutMs || 600000;
    const abortCtrl = new AbortController();
    const timer = setTimeout(() => abortCtrl.abort(), timeout);
    let answers: string[];
    try {
      if (pieces.length === 1) {
        answers = [
          await adapter.translate(pieces[0]!, abortCtrl.signal, config, {
            maxTokens: REPLY_MAX_OUTPUT_TOKENS,
            mode: 'plain',
          }),
        ];
      } else {
        const format = createBatchFormat(pieces);
        const answer = await adapter.translate(
          buildBatchPayload(pieces, format),
          abortCtrl.signal,
          config,
          { maxTokens: REPLY_MAX_OUTPUT_TOKENS, mode: 'blocks' }
        );
        const parts = splitBatchTranslation(answer, format, pieces.length);
        if (parts === null) {
          throw new Error('batch markers did not survive the answer');
        }
        answers = parts;
      }
    } catch (err) {
      if (abortCtrl.signal.aborted) {
        throw new Error(`channel timed out after ${timeout}ms`);
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }

    const trimmed = answers.map((answer) => answer.trim());
    if (trimmed.some((answer) => answer === '')) {
      throw new Error('translation came back empty');
    }
    return trimmed;
  }

  private runReplySerial<T>(task: () => T | Promise<T>): Promise<T> {
    const next = this.replyTail.then(task, task);
    this.replyTail = next.then(
      () => undefined,
      () => undefined
    );
    return next;
  }

  async testChannel(channelId: string): Promise<{ ok: boolean; latencyMs: number; error?: string }> {
    const adapter = this.adapters.get(channelId);
    const config = this.configManager.getConfig();
    if (!adapter) {
      return { ok: false, latencyMs: 0, error: `Channel ${channelId} not found` };
    }
    if (!adapter.isAvailable(config)) {
      return { ok: false, latencyMs: 0, error: `Channel ${channelId} is not configured or disabled` };
    }
    const testText = 'Here is what I changed.';
    const start = Date.now();
    try {
      const timeout = Math.min(config.aiTimeoutMs || 30000, 30000);
      const abortCtrl = new AbortController();
      const timer = setTimeout(() => abortCtrl.abort(), timeout);
      let res = '';
      try {
        res = await adapter.translate(testText, abortCtrl.signal, config);
      } finally {
        clearTimeout(timer);
      }

      const latencyMs = Date.now() - start;
      if (res && res.trim()) {
        return { ok: true, latencyMs };
      }
      return { ok: false, latencyMs, error: 'Empty translation returned' };
    } catch (err: any) {
      return { ok: false, latencyMs: Date.now() - start, error: describeError(err) };
    }
  }
}
