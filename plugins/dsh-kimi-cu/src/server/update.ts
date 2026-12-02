
import type { KimiCuPlatform } from '../shared/status.ts';
import type { StatusRefresh } from './status.ts';
import {
  MACOS_UPDATE_MANIFEST,
  WINDOWS_UPDATE_MANIFEST,
  type UpdateCheck,
  type UpdateEvent,
  type UpdateFailureKind,
  type UpdateStage,
  type UpdateOperation,
} from '../shared/update.ts';

export interface UpgradeInput {
  platform: KimiCuPlatform;
  binaryPath: string;
  version: string | null;
  onLine: (line: string) => void;
}

export interface UpgradeRun {
  code: number | null;
  raw: string;
  timedOut: boolean;
  whenExited: Promise<void | { code: number | null; raw: string }>;
}

export interface UpdateDeps {
  platform: KimiCuPlatform;
  current: (refresh: StatusRefresh) => Promise<{ path: string | null; version: string | null }>;
  fetchManifest: (url: string) => Promise<string>;
  runUpgrade: (input: UpgradeInput) => Promise<UpgradeRun>;
  reconnect: (() => Promise<boolean>) | null;
  now?: () => number;
}

export interface Updater {
  status: () => UpdateOperation;
  check: () => Promise<UpdateCheck>;
  run: (emit: (event: UpdateEvent) => void) => Promise<void>;
}

export function manifestUrl(platform: KimiCuPlatform): string | null {
  if (platform === 'darwin') return MACOS_UPDATE_MANIFEST;
  if (platform === 'win32') return WINDOWS_UPDATE_MANIFEST;
  return null;
}

export function parseManifest(text: string): string | null {
  try {
    const body = JSON.parse(text) as { version?: unknown };
    if (typeof body.version !== 'string') return null;
    const version = body.version.trim();
    return version === '' ? null : version;
  } catch {
    return null;
  }
}

export function compareVersions(a: string, b: string): number | null {
  const parse = (value: string): number[] | null => {
    const parts = value.split('.');
    const numbers: number[] = [];
    for (const part of parts) {
      if (!/^(0|[1-9]\d*)$/.test(part)) return null;
      numbers.push(Number(part));
    }
    return numbers;
  };
  const left = parse(a);
  const right = parse(b);
  if (left === null || right === null) return null;
  const length = Math.max(left.length, right.length);
  for (let index = 0; index < length; index += 1) {
    const one = left[index] ?? 0;
    const other = right[index] ?? 0;
    if (one > other) return 1;
    if (one < other) return -1;
  }
  return 0;
}

const STAGE_RULES: ReadonlyArray<readonly [RegExp, UpdateStage]> = [
  [/下载|download/i, 'downloading'],
  [/校验|公证|签名|哈希|verif|signature|sha-?256/i, 'verifying'],
  [/替换|安装|install|replac/i, 'installing'],
  [/版本|version/i, 'checking'],
];

export function parseStage(line: string): UpdateStage | null {
  const text = line.trim();
  if (text.startsWith('==>')) {
    for (const [pattern, stage] of STAGE_RULES) {
      if (pattern.test(text)) return stage;
    }
    return null;
  }
  if (text.startsWith('✓') && /签名|公证/.test(text)) return 'installing';
  return null;
}

const FAILURE_RULES: ReadonlyArray<readonly [RegExp, UpdateFailureKind]> = [
  [/另一个升级|正在收尾|in progress|already running|another upgrade/i, 'busy'],
  [/sha-?256|签名|公证|gatekeeper|team id|bundle id|哈希|health check|not pass/i, 'verify'],
  [/权限|administrator|administ|permission|eacces|eperm|staging failed|not permitted/i, 'permission'],
  [/网络|下载失败|network|enotfound|econnrefused|etimedout|fetch failed|offline/i, 'network'],
];

export function classifyFailure(raw: string, timedOut: boolean): UpdateFailureKind {
  if (timedOut) return 'timeout';
  const errors = raw
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('==>') && !line.startsWith('✓'))
    .join('\n');
  const text = errors === '' ? raw : errors;
  for (const [pattern, kind] of FAILURE_RULES) {
    if (pattern.test(text)) return kind;
  }
  return 'unknown';
}

export function createUpdater(deps: UpdateDeps): Updater {
  const now = deps.now ?? Date.now;
  let running = false;
  let operation: UpdateOperation = { state: 'idle' };

  const readCurrent = async (refresh: StatusRefresh): Promise<{ path: string | null; version: string | null }> => {
    try {
      return await deps.current(refresh);
    } catch {
      return { path: null, version: null };
    }
  };

  const inspect = async (current: { version: string | null }): Promise<UpdateCheck> => {
    const url = manifestUrl(deps.platform);
    if (url === null) {
      return { current: current.version, latest: null, hasUpdate: false, error: 'unsupported platform', checkedAt: now() };
    }
    try {
      const latest = parseManifest(await deps.fetchManifest(url));
      if (latest === null) {
        return { current: current.version, latest: null, hasUpdate: false, error: 'manifest-invalid', checkedAt: now() };
      }
      const order = current.version === null ? null : compareVersions(latest, current.version);
      return {
        current: current.version,
        latest,
        hasUpdate: order === null ? true : order > 0,
        error: null,
        checkedAt: now(),
      };
    } catch (error) {
      return {
        current: current.version,
        latest: null,
        hasUpdate: false,
        error: error instanceof Error ? error.message : String(error),
        checkedAt: now(),
      };
    }
  };

  const check = async (): Promise<UpdateCheck> => inspect(await readCurrent(false));

  const run = async (emit: (event: UpdateEvent) => void): Promise<void> => {
    if (running) {
      emit({ type: 'error', kind: 'busy', raw: '' });
      return;
    }
    running = true;
    operation = { state: 'running', stage: 'checking', timedOut: false };
    const send = emit;
    const publish = (event: UpdateEvent): void => {
      operation = event.type === 'stage'
        ? { state: 'running', stage: event.stage, timedOut: operation.state === 'running' && operation.timedOut }
        : { state: 'finished', event };
      send(event);
    };
    emit = publish;
    try {
      emit({ type: 'stage', stage: 'checking' });
      const current = await readCurrent(true);
      if (current.path === null) {
        emit({ type: 'error', kind: 'unknown', raw: 'KimiCU is not installed' });
        return;
      }

      const inspected = await inspect(current);
      if (inspected.error !== null && deps.platform === 'win32') {
        emit({ type: 'error', kind: 'network', raw: inspected.error });
        return;
      }

      if (inspected.error === null && !inspected.hasUpdate) {
        emit({ type: 'done', upToDate: true, version: current.version, reconnect: 'skipped', raw: '' });
        return;
      }
      emit({ type: 'stage', stage: 'downloading' });
      let lastStage: UpdateStage = 'downloading';
      let outcome = await deps.runUpgrade({
        platform: deps.platform,
        binaryPath: current.path,
        version: deps.platform === 'win32' ? inspected.latest : null,
        onLine: (line) => {
          const stage = parseStage(line);
          if (stage === null || stage === lastStage) return;
          lastStage = stage;
          emit({ type: 'stage', stage });
        },
      });

      if (outcome.timedOut) {
        operation = { state: 'running', stage: lastStage, timedOut: true };
        send({ type: 'error', kind: 'timeout', raw: outcome.raw });
        const exited = await outcome.whenExited;
        outcome = { ...outcome, code: exited?.code ?? null, raw: exited?.raw ?? outcome.raw, timedOut: false };
      }
      const after = await readCurrent('after-upgrade');
      if (outcome.code !== 0) {
        if (after.path !== null && after.version !== null && after.version !== current.version && deps.reconnect !== null) {
          emit({ type: 'stage', stage: 'restarting' });
          try { await deps.reconnect(); } catch {  }
        }
        emit({ type: 'error', kind: classifyFailure(outcome.raw, false), raw: outcome.raw });
        return;
      }

      const target = inspected.latest;
      const targetOrder = after.version !== null && target !== null ? compareVersions(after.version, target) : null;
      const previousOrder = after.version !== null && current.version !== null ? compareVersions(after.version, current.version) : null;
      if (after.path === null || after.version === null || previousOrder === -1
        || (target !== null && after.version !== target && (targetOrder === null || targetOrder < 0))) {
        emit({ type: 'error', kind: 'unconfirmed', raw: outcome.raw });
        return;
      }
      const changed = after.version !== current.version;
      let reconnect: 'done' | 'failed' | 'skipped' = 'skipped';
      if (changed && deps.reconnect !== null) {
        emit({ type: 'stage', stage: 'restarting' });
        try {
          reconnect = (await deps.reconnect()) ? 'done' : 'failed';
        } catch {
          reconnect = 'failed';
        }
      }
      emit({ type: 'done', upToDate: !changed, version: after.version, reconnect, raw: outcome.raw });
    } catch (error) {
      emit({ type: 'error', kind: 'unknown', raw: error instanceof Error ? error.message : String(error) });
    } finally {
      running = false;
    }
  };

  return { check, run, status: () => operation };
}
