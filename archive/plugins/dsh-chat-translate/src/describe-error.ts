export function describeError(err: unknown): string {
  if (err === null || err === undefined) return String(err);
  const parts: string[] = [];
  const push = (s: string): void => {
    const t = String(s || '').trim();
    if (t && !parts.includes(t)) parts.push(t);
  };
  const head = (err as { message?: string }).message || String(err);
  push(head);
  const headCode = (err as { code?: string }).code;
  if (headCode && !head.includes(headCode)) push('[' + headCode + ']');
  let cause = (err as { cause?: unknown }).cause as
    | { message?: string; code?: string; cause?: unknown; errors?: unknown }
    | undefined;
  for (let depth = 0; cause && depth < 4; depth++) {
    const label = cause.message || String(cause);
    push(cause.code && !label.includes(cause.code) ? label + ' [' + cause.code + ']' : label);
    if (Array.isArray(cause.errors)) {
      for (const sub of (cause.errors as { message?: string; code?: string }[]).slice(0, 3)) {
        if (sub) push(sub.code || sub.message || String(sub));
      }
    }
    cause = cause.cause as typeof cause;
  }
  return parts.join(' ← ');
}