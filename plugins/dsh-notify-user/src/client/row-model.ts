
export interface Update {
  title?: string;
  message: string;
}

export interface NotifyCardData {
  readonly title?: string;
  readonly message: string;
  readonly time: number;
  readonly settled: boolean;
  readonly failure?: { readonly detail: string };
}

export function failureOf(
  content: readonly { readonly type: string; readonly text?: string }[],
  error?: { readonly name: string; readonly code: string; readonly reason?: string },
): NonNullable<NotifyCardData['failure']> {
  const text = content.flatMap(block => block.type === 'text' && block.text?.trim() ? [block.text] : []).join('\n');
  const detail = text || (error === undefined ? '' : error.reason || `${error.name}: ${error.code}`);
  return { detail };
}

export function parseUpdate(value: unknown): Update | null {
  if (typeof value !== 'object' || value === null) return null;
  const record = value as Record<string, unknown>;
  const message = typeof record['message'] === 'string' ? record['message'] : '';
  const title = typeof record['title'] === 'string' && record['title'].length > 0 ? record['title'] : undefined;
  if (message.length === 0 && title === undefined) return null;
  return title === undefined ? { message } : { title, message };
}

export function parseArgs(raw: string | undefined): Update | null {
  if (typeof raw !== 'string' || raw.length === 0) return null;
  try {
    return parseUpdate(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function readUpdate(block: unknown): Update {
  if (typeof block !== 'object' || block === null) return { message: '' };
  const record = block as Record<string, unknown>;
  const fromMeta = parseUpdate(record['meta']);
  if (fromMeta !== null) return fromMeta;
  const call = record['call'];
  if (typeof call === 'object' && call !== null) {
    const fromCall = parseArgs((call as Record<string, unknown>)['argsRaw'] as string | undefined);
    if (fromCall !== null) return fromCall;
  }
  return parseArgs(record['argsRaw'] as string | undefined) ?? { message: '' };
}

export function titleOf(update: Update, fallback: string): string {
  if (update.title !== undefined) return update.title;
  const first = update.message
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  if (first === undefined) return fallback;
  const chars = [...first];
  return chars.length > 60 ? `${chars.slice(0, 59).join('')}…` : first;
}

export function formatClock(ms: unknown): string | null {
  if (typeof ms !== 'number' || !Number.isFinite(ms)) return null;
  const date = new Date(ms);
  const pad = (value: number): string => String(value).padStart(2, '0');
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
