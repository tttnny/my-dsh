import type { SnapshotSource } from './workspace-activity.ts';

export type PreviewDegradeReason =
  | 'slot-api'
  | 'slot-entries'
  | 'slot-entry'
  | 'slot-writable'
  | 'slot-bump'
  | 'anchor';

export type PreviewStatus =
  | { readonly state: 'idle' }
  | { readonly state: 'ready' }
  | { readonly state: 'degraded'; readonly reason: PreviewDegradeReason };

export interface PreviewStatusStore extends SnapshotSource<PreviewStatus> {
  set(next: PreviewStatus): void;
}

export function createPreviewStatus(): PreviewStatusStore {
  let status: PreviewStatus = { state: 'idle' };
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => status,
    subscribe: listener => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    set(next) {
      if (next.state === status.state && (next.state !== 'degraded' || (status.state === 'degraded' && next.reason === status.reason))) return;
      status = next;
      for (const listener of listeners) listener();
    },
  };
}
