
import {
  UPDATE_ROUTE_PATH,
  type UpdateCheck,
  type UpdateEvent,
  type UpdateOperation,
} from '../shared/update.ts';

export async function fetchUpdateOperation(signal: AbortSignal): Promise<UpdateOperation | null> {
  try {
    const response = await fetch(UPDATE_ROUTE_PATH + '?status=1', {
      cache: 'no-store',
      signal: AbortSignal.any([signal, AbortSignal.timeout(5_000)]),
    });
    if (!response.ok) return null;
    const body = await response.json() as UpdateOperation;
    return body.state === 'idle' || body.state === 'running' || body.state === 'finished' ? body : null;
  } catch {
    return null;
  }
}

export type UpdateCheckResult =
  | { kind: 'ok'; check: UpdateCheck }
  | { kind: 'error'; message: string };

export async function fetchUpdateCheck(): Promise<UpdateCheckResult> {
  try {
    const response = await fetch(UPDATE_ROUTE_PATH, { cache: 'no-store' });
    if (!response.ok) return { kind: 'error', message: 'HTTP ' + String(response.status) };
    const body = await response.json() as { error?: unknown } & Partial<UpdateCheck>;
    if (typeof body.error === 'string') return { kind: 'error', message: body.error };
    return { kind: 'ok', check: body as UpdateCheck };
  } catch (error) {
    return { kind: 'error', message: error instanceof Error ? error.message : String(error) };
  }
}

type UpdateOutcome = { kind: 'complete' | 'interrupted' } | { kind: 'rejected'; message: string };

export async function startUpdate(onEvent: (event: UpdateEvent) => void): Promise<UpdateOutcome> {
  try {
    const response = await fetch(UPDATE_ROUTE_PATH, {
      method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(360_000),
    });
    if (response.status === 401 || response.status === 403) {
      return { kind: 'rejected', message: 'HTTP ' + String(response.status) };
    }
    if (!response.ok || response.body === null) return { kind: 'interrupted' };

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let pending = '';
    for (;;) {
      const { done, value } = await reader.read();
      pending += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const lines = pending.split('\n');
      pending = done ? '' : (lines.pop() ?? '');
      for (const line of lines) {
        if (line.trim() === '') continue;
        let event: UpdateEvent;
        try {
          event = JSON.parse(line) as UpdateEvent;
        } catch {
          continue;
        }
        if (event?.type !== 'stage' && event?.type !== 'done' && event?.type !== 'error') continue;
        onEvent(event);
        if (event.type !== 'stage') {
          void reader.cancel().catch(() => {});
          return { kind: 'complete' };
        }
      }
      if (done) return { kind: 'interrupted' };
    }
  } catch {
    return { kind: 'interrupted' };
  }
}
