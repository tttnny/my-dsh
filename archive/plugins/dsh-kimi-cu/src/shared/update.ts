
export const UPDATE_ROUTE_PATH = '/api/dsh-kimi-cu/update';

export const MACOS_UPDATE_MANIFEST = 'https://cdn.kimi.com/kimi-computer-use/latest/version.json';

export const WINDOWS_UPDATE_MANIFEST = 'https://cdn.kimi.com/kimi-computer-use-windows/latest/version.json';

export interface UpdateCheck {
  current: string | null;
  latest: string | null;
  hasUpdate: boolean;
  error: string | null;
  checkedAt: number;
}

export type UpdateStage = 'checking' | 'downloading' | 'verifying' | 'installing' | 'restarting';

export type UpdateFailureKind = 'network' | 'verify' | 'permission' | 'busy' | 'timeout' | 'unconfirmed' | 'unknown';

export type UpdateEvent =
  | { type: 'stage'; stage: UpdateStage }
  | {
    type: 'done';
    upToDate: boolean;
    version: string | null;
    reconnect: 'done' | 'failed' | 'skipped';
    raw: string;
  }
  | { type: 'error'; kind: UpdateFailureKind; raw: string };

export type UpdateOperation =
  | { state: 'idle' }
  | { state: 'running'; stage: UpdateStage; timedOut: boolean }
  | { state: 'finished'; event: Extract<UpdateEvent, { type: 'done' | 'error' }> };
