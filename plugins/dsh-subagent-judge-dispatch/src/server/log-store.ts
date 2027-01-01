import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { withFileLock, writeFileAtomic } from '@deepseek-ai/dsh-atomic-write';
import { dshHomePath } from '@deepseek-ai/dsh-home-paths';
import {
  DISPATCH_LOG_REASONS, DISPATCH_LOG_STAGES, DISPATCH_LOG_STATUSES,
  type JudgeMetrics, type LogEntry, type PhaseTimings,
} from './types.ts';

export const LOG_KEEP = 50;
export const LOG_PAGE_LIMIT = 10;
export const LOG_FILE_MAX_BYTES = 128 * 1024;
export const LOG_TASK_MAX_BYTES = 4096;
export const LOG_DESCRIPTION_MAX_BYTES = 1024;
export const LOG_WRITE_BATCH_MS = 10;
export const LOG_COMPACT_LINES = LOG_KEEP * 2;

const REASONS = DISPATCH_LOG_REASONS;
const STATUSES = DISPATCH_LOG_STATUSES;
const STAGES = DISPATCH_LOG_STAGES;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BACKUP_HASH = /^[0-9a-f]{64}$/;
const LOG_DECODER = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const ROUTE_MAX_BYTES = 512;
const EFFORT_MAX_BYTES = 128;
const ENTRY_FIELDS = [
  'id', 'status', 'stage', 'matchedTypeId', 'matchedTypeKey', 'phaseTimingsMs',
  'typeKey', 'typeId', 'typeDescription', 'taskText', 'provider', 'model', 'effort',
  'reason', 'at', 'latencyMs', 'metrics',
] as const;

type PendingEntry = LogEntry & { id: string };

interface DiskLog {
  entries: LogEntry[];
  legacy: boolean;
  corrupt?: Buffer;
  size: number;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown> : undefined;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function limitText(value: string, maxBytes: number): string {
  if (value.length <= maxBytes && Buffer.byteLength(value) <= maxBytes) return value;
  const suffix = '…';
  const limit = maxBytes - Buffer.byteLength(suffix);
  let bytes = 0;
  let end = 0;
  for (const character of value) {
    bytes += Buffer.byteLength(character);
    if (bytes > limit) break;
    end += character.length;
  }
  return value.slice(0, end) + suffix;
}

function count(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;
}

function readMetrics(value: unknown): JudgeMetrics | undefined {
  const item = record(value);
  if (item === undefined) return undefined;
  return {
    judgeModel: text(item.judgeModel),
    optionCount: count(item.optionCount),
    subjectLength: count(item.subjectLength),
  };
}

function readTimings(value: unknown): PhaseTimings | undefined {
  const item = record(value);
  if (item === undefined) return undefined;
  const timings: PhaseTimings = {};
  for (const phase of STAGES) {
    const duration = item[phase];
    if (typeof duration === 'number' && Number.isFinite(duration) && duration >= 0) timings[phase] = duration;
  }
  return Object.keys(timings).length === 0 ? undefined : timings;
}

function readEntry(value: unknown): LogEntry | undefined {
  const item = record(value);
  if (item === undefined) return undefined;
  const reason = REASONS.find((candidate) => candidate === item.reason);
  const metrics = readMetrics(item.metrics);
  const id = typeof item.id === 'string' && UUID.test(item.id) ? item.id : undefined;
  const status = STATUSES.find((candidate) => candidate === item.status);
  const stage = STAGES.find((candidate) => candidate === item.stage);
  const matchedTypeId = typeof item.matchedTypeId === 'number'
    && Number.isSafeInteger(item.matchedTypeId) && item.matchedTypeId > 0 ? item.matchedTypeId : undefined;
  const matchedTypeKey = typeof item.matchedTypeKey === 'string' && UUID.test(item.matchedTypeKey)
    ? item.matchedTypeKey : undefined;
  const phaseTimingsMs = readTimings(item.phaseTimingsMs);
  return {
    ...id === undefined ? {} : { id },
    typeId: count(item.typeId) || null,
    ...typeof item.typeDescription === 'string' ? { typeDescription: item.typeDescription } : {},
    ...typeof item.taskText === 'string' ? { taskText: item.taskText } : {},
    ...typeof item.typeKey === 'string' && /^[0-9a-f-]{36}$/i.test(item.typeKey) ? { typeKey: item.typeKey } : {},
    provider: text(item.provider),
    model: text(item.model),
    effort: text(item.effort),
    ...reason === undefined ? {} : { reason },
    ...status === undefined ? {} : { status },
    ...stage === undefined ? {} : { stage },
    ...matchedTypeId === undefined ? {} : { matchedTypeId },
    ...matchedTypeKey === undefined ? {} : { matchedTypeKey },
    ...phaseTimingsMs === undefined ? {} : { phaseTimingsMs },
    at: count(item.at),
    latencyMs: count(item.latencyMs),
    ...metrics === undefined ? {} : { metrics },
  };
}

function hasEntryShape(value: unknown): boolean {
  const item = record(value);
  return item !== undefined && ENTRY_FIELDS.some((key) => Object.hasOwn(item, key));
}

function newest<T extends LogEntry>(entries: T[], limit: number = Number.POSITIVE_INFINITY): T[] {
  entries.sort((left, right) => right.at - left.at);
  const seen = new Set<string>();
  const retained: T[] = [];
  for (const entry of entries) {
    if (entry.id !== undefined) {
      if (seen.has(entry.id)) continue;
      seen.add(entry.id);
    }
    retained.push(entry);
    if (retained.length >= limit) break;
  }
  return retained;
}

function retainForWrite(entries: LogEntry[]): { content: string; entries: LogEntry[] } {
  const retained: LogEntry[] = [];
  const lines: string[] = [];
  let bytes = 0;
  for (const entry of entries) {
    const line = JSON.stringify(entry);
    const lineBytes = Buffer.byteLength(line) + 1;
    if (lineBytes > LOG_FILE_MAX_BYTES) continue;
    if (bytes + lineBytes > LOG_FILE_MAX_BYTES) break;
    retained.push(entry);
    lines.push(line);
    bytes += lineBytes;
  }
  return { content: lines.length === 0 ? '' : `${lines.join('\n')}\n`, entries: retained };
}

export class LogStore {
  private entries: LogEntry[] = [];
  private pending: PendingEntry[] = [];
  private loading?: Promise<void>;
  private writing: Promise<void> = Promise.resolve();
  private flushScheduled = false;

  private readonly filePath: string;
  private readonly backupPrefix: string;

  constructor(filePath = dshHomePath('dsh-subagent-judge-dispatch', 'judgements.json')) {
    this.filePath = filePath;
    this.backupPrefix = `${filePath}.corrupt-`;
  }

  init(): Promise<void> {
    this.loading ??= this.readRecovering().then((entries) => {
      this.entries = entries;
    }).catch(() => {});
    return this.loading;
  }

  append(entry: LogEntry): void {
    const sanitized = readEntry(entry);
    if (sanitized === undefined) return;
    sanitized.provider = limitText(sanitized.provider, ROUTE_MAX_BYTES);
    sanitized.model = limitText(sanitized.model, ROUTE_MAX_BYTES);
    sanitized.effort = limitText(sanitized.effort, EFFORT_MAX_BYTES);
    if (sanitized.metrics !== undefined) {
      sanitized.metrics.judgeModel = limitText(sanitized.metrics.judgeModel, ROUTE_MAX_BYTES);
    }
    if (sanitized.taskText !== undefined) {
      sanitized.taskText = limitText(sanitized.taskText, LOG_TASK_MAX_BYTES);
    }
    if (sanitized.typeDescription !== undefined) {
      sanitized.typeDescription = limitText(sanitized.typeDescription, LOG_DESCRIPTION_MAX_BYTES);
    }
    this.pending.unshift({ ...sanitized, id: randomUUID() });
    this.scheduleWrite();
  }

  private scheduleWrite(): void {
    if (this.flushScheduled) return;
    this.flushScheduled = true;
    this.writing = this.writing.then(async () => {
      await new Promise<void>((resolve) => { setTimeout(resolve, LOG_WRITE_BATCH_MS); });
      this.flushScheduled = false;
      await this.write();
    }).catch(() => {
      this.flushScheduled = false;
      this.pending = newest(this.pending, LOG_KEEP);
      console.warn('[dsh-subagent-judge-dispatch] 判断日志写不进磁盘');
    });
  }

  list(): LogEntry[] {
    return this.snapshot(this.entries, LOG_KEEP);
  }

  readLatest(limit = LOG_KEEP): Promise<LogEntry[]> {
    return this.readLatestSnapshot(false, limit).then(({ entries }) => entries);
  }

  readLatestWithRecovery(limit = LOG_KEEP): Promise<{ entries: LogEntry[]; recovered: boolean }> {
    return this.readLatestSnapshot(true, limit);
  }

  private async readLatestSnapshot(
    includeRecovery: boolean, limit: number,
  ): Promise<{ entries: LogEntry[]; recovered: boolean }> {
    while (true) {
      const previous = this.entries;
      const disk = await this.readRecovering();
      const recovered = includeRecovery && await this.hasBackup();
      if (this.entries === previous) return { entries: this.snapshot(disk, limit), recovered };
    }
  }

  private snapshot(entries: LogEntry[], limit: number): LogEntry[] {
    return newest([...this.pending, ...entries], limit).map((entry) => structuredClone(entry));
  }

  async flush(): Promise<void> {
    await this.loading;
    let current: Promise<void>;
    do {
      current = this.writing;
      await current;
    } while (current !== this.writing);
  }

  private async readDisk(): Promise<DiskLog> {
    let bytes: Buffer;
    try {
      bytes = await fs.readFile(this.filePath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { entries: [], legacy: false, size: 0 };
      throw error;
    }
    let decoded: string;
    try {
      decoded = LOG_DECODER.decode(bytes);
    } catch {
      return { entries: [], legacy: false, corrupt: bytes, size: bytes.length };
    }
    const trimmed = decoded.trim();
    if (trimmed === '') return { entries: [], legacy: false, size: bytes.length };
    if (trimmed.startsWith('[')) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        return { entries: [], legacy: false, corrupt: bytes, size: bytes.length };
      }
      if (!Array.isArray(parsed)) return { entries: [], legacy: false, corrupt: bytes, size: bytes.length };
      return {
        entries: newest(parsed.map(readEntry).filter((entry): entry is LogEntry => entry !== undefined)),
        legacy: true,
        size: bytes.length,
      };
    }
    const entries: LogEntry[] = [];
    let sawContent = false;
    let invalid = false;
    for (const rawLine of decoded.split('\n')) {
      const line = rawLine.trim();
      if (line === '') continue;
      sawContent = true;
      let parsed: unknown;
      try {
        parsed = JSON.parse(line);
      } catch {
        invalid = true;
        continue;
      }
      if (!hasEntryShape(parsed)) {
        invalid = true;
        continue;
      }
      const entry = readEntry(parsed);
      if (entry === undefined) {
        invalid = true;
        continue;
      }
      entries.push(entry);
    }
    if (sawContent && (entries.length === 0 || invalid)) {
      return { entries: newest(entries), legacy: false, corrupt: bytes, size: bytes.length };
    }
    return { entries: newest(entries), legacy: false, size: bytes.length };
  }

  private async readRecovering(): Promise<LogEntry[]> {
    const stored = await this.readDisk();
    if (stored.corrupt === undefined) return stored.entries;
    return withFileLock(this.filePath, async () => {
      const latest = await this.readDisk();
      if (latest.corrupt === undefined) return latest.entries;
      await this.backUp(latest.corrupt);
      const retained = retainForWrite(newest(latest.entries, LOG_KEEP));
      await writeFileAtomic(this.filePath, retained.content, { mode: 0o600 });
      return retained.entries;
    });
  }

  private async backUp(bytes: Buffer): Promise<void> {
    const hash = createHash('sha256').update(bytes).digest('hex');
    await writeFileAtomic(`${this.backupPrefix}${hash}`, bytes, { mode: 0o600 });
  }

  private async hasBackup(): Promise<boolean> {
    const prefix = path.basename(this.backupPrefix);
    try {
      const files = await fs.readdir(path.dirname(this.filePath), { withFileTypes: true });
      return files.some((file) => file.name.startsWith(prefix)
        && BACKUP_HASH.test(file.name.slice(prefix.length)) && file.isFile());
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
      throw error;
    }
  }

  private async write(): Promise<void> {
    if (this.pending.length === 0) return;
    await this.loading;
    await fs.mkdir(path.dirname(this.filePath), { recursive: true, mode: 0o700 });
    await withFileLock(this.filePath, async () => {
      const disk = await this.readDisk();
      const stored = disk.entries;
      let rewrite = disk.legacy;
      const size = disk.size;
      if (disk.corrupt !== undefined) {
        await this.backUp(disk.corrupt);
        rewrite = true;
      }
      const batch = this.pending.slice();
      const all = [...batch, ...stored];
      const sorted = newest(all, LOG_COMPACT_LINES);
      const encoded = batch.map((entry) => `${JSON.stringify(entry)}\n`);
      const appendBytes = encoded.reduce((total, line) => total + Buffer.byteLength(line), 0);
      const compact = rewrite || sorted.length < all.length || size + appendBytes > LOG_FILE_MAX_BYTES;
      if (compact) {
        const retainedEntries = sorted.length > LOG_KEEP ? sorted.slice(0, LOG_KEEP) : sorted;
        const { content, entries: retained } = retainForWrite(retainedEntries);
        await writeFileAtomic(this.filePath, content, { mode: 0o600 });
        this.entries = retained;
      } else {
        await fs.appendFile(this.filePath, encoded.join(''), { mode: 0o600 });
        this.entries = sorted.length > LOG_KEEP ? sorted.slice(0, LOG_KEEP) : sorted;
      }
      const written = new Set(batch.map(({ id }) => id));
      this.pending = this.pending.filter(({ id }) => !written.has(id));
    });
  }
}
