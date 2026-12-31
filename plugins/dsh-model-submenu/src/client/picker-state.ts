
export interface PickerSnapshot {
  readonly sessionId: string | null
}

export interface PickerStore {
  readonly getSnapshot: () => PickerSnapshot
  readonly subscribe: (listener: () => void) => () => void
  readonly open: (sessionId: string) => void
  readonly close: () => void
}

export function createPickerStore(): PickerStore {
  let snapshot: PickerSnapshot = { sessionId: null };
  const listeners = new Set<() => void>();
  const publish = (next: PickerSnapshot): void => {
    if (next.sessionId === snapshot.sessionId) return;
    snapshot = next;
    for (const listener of listeners) listener();
  };
  return {
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    open: (sessionId) => {
      publish({ sessionId });
    },
    close: () => {
      publish({ sessionId: null });
    },
  };
}
