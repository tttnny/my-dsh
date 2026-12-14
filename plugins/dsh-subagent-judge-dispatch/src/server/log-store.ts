import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { withFileLock, writeFileAtomic } from '@deepseek-ai/dsh-atomic-write';
import { dshHomePath } from '@deepseek-ai/dsh-home-paths';
import type { DispatchLogReason, DispatchLogStage, DispatchLogStatus, JudgeMetrics, LogEntry, PhaseTimings } from './types.ts';

export const LOG_KEEP = 200;
export const LOG_PAGE_LIMIT = 10;
export const LOG_FILE_MAX_BYTES = 512 * 1024;
export const LOG_TASK_MAX_BYTES = 4096;
export const LOG_DESCRIPTION_MAX_BYTES = 1024;
export const LOG_WRITE_BATCH_MS = 10;

const REASONS: readonly DispatchLogReason[] = [
  'unreachable', 'timeout', 'no-match', 'unmatched', 'incomplete', 'unavailable-route',
  'unconfigured', 'no-authorized-route', 'catalog-unavailable', 'unidentified-task', 'explicit-route',
  'recorded-route', 'settings-changed', 'credentials-unavailable', 'fixed-unconfigured',
];
const STATUSES: readonly DispatchLogStatus[] = ['skipped', 'kept', 'applied'];
const STAGES: readonly DispatchLogStage[] = ['eligibility', 'task', 'judge', 'preflight', 'apply'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BACKUP_HASH = /^[0-9a-f]{64}$/;
const LOG_DECODER = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const ROUTE_MAX_BYTES = 512;
const EFFORT_MAX_BYTES = 128;

type PendingEntry = LogEntry & { id: string };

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

function newest<T extends LogEntry>(entries: T[]): T[] {
  entries.sort((left, right) => right.at - left.at);
  const seen = new Set<string>();
  const retained: T[] = [];
  for (const entry of entries) {
    if (entry.id !== undefined) {
      if (seen.has(entry.id)) continue;
      seen.add(entry.id);
    }
    retained.push(entry);
    if (retained.length === LOG_KEEP) break;
  }
  return retained;
}

function retainForWrite(entries: LogEntry[]): { file: string; entries: LogEntry[] } {
  const retained: LogEntry[] = [];
  const encoded: string[] = [];
  let fileBytes = 2;
  for (const entry of entries) {
    const item = JSON.stringify(entry);
    const itemBytes = Buffer.byteLength(item);
    if (itemBytes + 2 > LOG_FILE_MAX_BYTES) continue;
    const nextBytes = fileBytes + itemBytes + (encoded.length === 0 ? 0 : 1);
    if (nextBytes > LOG_FILE_MAX_BYTES) break;
    retained.push(entry);
    encoded.push(item);
    fileBytes = nextBytes;
  }
  return { file: `[${encoded.join(',')}]`, entries: retained };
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
      this.pending = newest(this.pending);
      console.warn('[dsh-subagent-judge-dispatch] 判断日志写不进磁盘');
    });
  }

  list(): LogEntry[] {
    return this.snapshot(this.entries);
  }

  readLatest(): Promise<LogEntry[]> {
    return this.readLatestSnapshot(false).then(({ entries }) => entries);
  }

  readLatestWithRecovery(): Promise<{ entries: LogEntry[]; recovered: boolean }> {
    return this.readLatestSnapshot(true);
  }

  private async readLatestSnapshot(includeRecovery: boolean): Promise<{ entries: LogEntry[]; recovered: boolean }> {
    while (true) {
      const previous = this.entries;
      const disk = await this.readRecovering();
      const recovered = includeRecovery && await this.hasBackup();
      if (this.entries === previous) return { entries: this.snapshot(disk), recovered };
    }
  }

  private snapshot(entries: LogEntry[]): LogEntry[] {
    return newest([...this.pending, ...entries]).map((entry) => structuredClone(entry));
  }

  async flush(): Promise<void> {
    await this.loading;
    let current: Promise<void>;
    do {
      current = this.writing;
      await current;
    } while (current !== this.writing);
  }

  private async readDisk(): Promise<LogEntry[] | Buffer> {
    let bytes: Buffer;
    try {
      bytes = await fs.readFile(this.filePath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(LOG_DECODER.decode(bytes));
    } catch {
      return bytes;
    }
    if (!Array.isArray(parsed)) return bytes;
    return newest(parsed.map(readEntry).filter((entry): entry is LogEntry => entry !== undefined));
  }

  private async readRecovering(): Promise<LogEntry[]> {
    const stored = await this.readDisk();
    if (Array.isArray(stored)) return stored;
    return withFileLock(this.filePath, async () => {
      const latest = await this.readDisk();
      if (Array.isArray(latest)) return latest;
      await this.backUp(latest);
      await writeFileAtomic(this.filePath, '[]', { mode: 0o600 });
      return [];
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
      const stored = Array.isArray(disk) ? disk : [];
      const batch = this.pending.slice();
      const retained = retainForWrite(newest([...batch, ...stored]));
      if (!Array.isArray(disk)) await this.backUp(disk);
      await writeFileAtomic(this.filePath, retained.file, { mode: 0o600 });
      const written = new Set(batch.map(({ id }) => id));
      this.pending = this.pending.filter(({ id }) => !written.has(id));
      this.entries = retained.entries;
    });
  }
}
