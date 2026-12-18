import { createHash } from 'node:crypto';
import type { Context } from '@deepseek-ai/cordis';
import type { Session } from '@deepseek-ai/dsh-session';

export const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

export type CheckpointIndex = {
  id: string; model: string; refs: number[]; signature: string;
  frozen?: { count: number; bytes: number; carry: boolean; signature: string };
};

type Snapshot = { version: 1; limit: number; updated: number; previews: string[]; checkpoint?: CheckpointIndex };
type Unit = {
  loadAll(): Promise<{tables: Record<string, Record<string, unknown>>}>;
  putRecord(table: string, key: string, value: unknown): Promise<void>;
  deleteRecord(table: string, key: string): Promise<void>;
  close(): Promise<void>;
};
type Registry = {
  names(): string[];
  get(name: string): { kv?: { open(options: object): Promise<Unit> } } | undefined;
};

const hashPattern = /^[a-f0-9]{64}$/;
const table = 'sessions';
const capacity = 256;
const maxPreviews = 512;

function validCheckpoint(cp: CheckpointIndex) {
  if (!cp || typeof cp !== 'object' || typeof cp.id !== 'string' || cp.id.length > 128
    || typeof cp.model !== 'string' || !/^agy-tui\/[^/\s]{1,192}$/.test(cp.model)
    || !hashPattern.test(cp.signature) || !Array.isArray(cp.refs) || cp.refs.length > maxPreviews
    || !cp.refs.every(n => Number.isSafeInteger(n) && n >= 0)) return false;
  const f = cp.frozen;
  return f === undefined || (f && Number.isSafeInteger(f.count) && f.count > 0 && typeof f.carry === 'boolean'
    && Number.isSafeInteger(f.bytes) && f.bytes >= 1800 && f.bytes <= 12000 && hashPattern.test(f.signature));
}

function valid(raw: unknown): raw is Snapshot {
  const row = raw as Snapshot;
  return !!row && row.version === 1 && Number.isSafeInteger(row.updated) && Number.isSafeInteger(row.limit)
    && Array.isArray(row.previews) && row.previews.length <= maxPreviews
    && row.previews.every(p => typeof p === 'string' && hashPattern.test(p))
    && (row.checkpoint === undefined || validCheckpoint(row.checkpoint));
}

export function recoveryStore(ctx: Context, limit: number) {
  const registry: Registry | undefined = ctx.get('storage')?.backend;
  if (!registry || !limit) return;
  const records = new Map<string, Snapshot>();
  let opening: Promise<Unit | undefined> | undefined;
  let pending = Promise.resolve();
  let disposed = false;
  const warn = () => ctx.logger.warn('agy-tui recovery storage unavailable, continuing with session memory');

  async function open() {
    let unit: Unit | undefined;
    try {
      for (const name of registry!.names()) {
        const kv = registry!.get(name)?.kv;
        if (!kv) continue;
        unit = await kv.open({ name: 'agy_cache_recovery', version: 1, layout: 'per-record', tables: [table], hasGlobal: false });
        const rows = (await unit.loadAll()).tables[table] ?? {};
        for (const [key, value] of Object.entries(rows)) {
          if (hashPattern.test(key) && valid(value)) records.set(key, value);
        }
        return unit;
      }
    } catch {
      await unit?.close().catch(() => {});
      warn();
    }
  }
  const ready = () => opening ??= open();
  const writes = new WeakMap<Session, Promise<void>>();
  ctx.on('session/flush', s => writes.get(s));
  ctx.effect(() => async () => {
    disposed = true;
    await pending;
    const unit = await opening;
    await unit?.close();
    records.clear();
  });
  return {
    async load(session: Session) {
      await ready();
      await pending;
      const row = records.get(digest(session.id));
      return !disposed && row?.limit === limit ? row : undefined;
    },
    save(session: Session, previews: Set<string> | undefined, checkpoint: CheckpointIndex | undefined) {
      if (disposed) return;
      const key = digest(session.id);
      const row: Snapshot = { version: 1, limit, updated: Date.now(), previews: [...(previews ?? [])].slice(-maxPreviews),
        ...(checkpoint && validCheckpoint(checkpoint) ? { checkpoint } : {}) };
      pending = pending.then(async () => {
        const unit = await ready();
        if (!unit) return;
        if (!row.previews.length && !row.checkpoint) {
          if (records.delete(key)) await unit.deleteRecord(table, key);
          return;
        }
        await unit.putRecord(table, key, row);
        records.set(key, row);
        if (records.size > capacity) {
          const stale = [...records.entries()].sort((a,b) => a[1].updated - b[1].updated).slice(0, records.size - capacity);
          for (const [id] of stale) { await unit.deleteRecord(table, id); records.delete(id); }
        }
      }).catch(warn);
      writes.set(session, pending);
      return pending;
    },
  };
}
