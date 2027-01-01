import { useSyncExternalStore, type ReactElement } from 'react';
import type { SnapshotSource } from './workspace-activity.ts';

export interface ActivityCountStore extends SnapshotSource<number> {
  set(count: number): void;
}

export function createActivityCount(): ActivityCountStore {
  let count = 0;
  const listeners = new Set<() => void>();
  return {
    getSnapshot: () => count,
    subscribe: listener => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    set(next) {
      if (next === count) return;
      count = next;
      for (const listener of listeners) listener();
    },
  };
}

export function ActivityBadge({ count }: { count: SnapshotSource<number> }): ReactElement | null {
  const total = useSyncExternalStore(count.subscribe, count.getSnapshot);
  if (total <= 0) return null;
  return (
    <span
      className="dsh-sbp-toggle-badge"
      data-sbp-toggle-badge=""
      data-sbp-toggle-count={total}
      aria-hidden="true"
    >{total > 1 ? total : ''}</span>
  );
}
