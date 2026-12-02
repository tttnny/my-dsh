
export interface PickerSnapshot {
  readonly sessionId: string | null
  readonly returnFocus?: HTMLButtonElement
}

export interface PickerStore {
  readonly getSnapshot: () => PickerSnapshot
  readonly subscribe: (listener: () => void) => () => void
  readonly open: (sessionId: string, returnFocus?: HTMLButtonElement) => void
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
    open: (sessionId, returnFocus) => {
      publish(returnFocus === undefined ? { sessionId } : { sessionId, returnFocus });
    },
    close: () => {
      publish({ sessionId: null });
    },
  };
}
