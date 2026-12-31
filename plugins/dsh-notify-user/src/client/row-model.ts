
export interface Update {
  title?: string;
  message: string;
}

export type NotifyFormat = 'summary' | 'structured';

export interface NotifyCardData {
  readonly title?: string;
  readonly message: string;
  readonly time: number;
  readonly settled: boolean;
  readonly format?: NotifyFormat;
  readonly failure?: { readonly detail: string };
}

export function isNotifyMeta(meta: unknown): boolean {
  return typeof meta === 'object' && meta !== null
    && (meta as Record<string, unknown>)['dshNotifyUser'] === true;
}

export function formatOfMeta(meta: unknown): NotifyFormat | undefined {
  if (typeof meta !== 'object' || meta === null) return undefined;
  const format = (meta as Record<string, unknown>)['format'];
  return format === 'summary' || format === 'structured' ? format : undefined;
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
  const rawTitle = typeof record['title'] === 'string' ? record['title'].trim() : '';
  const title = rawTitle.length > 0 ? rawTitle : undefined;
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

export function titleOf(update: Update, fallback: string): string {
  const explicit = update.title?.trim();
  if (explicit !== undefined && explicit.length > 0) return explicit;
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
