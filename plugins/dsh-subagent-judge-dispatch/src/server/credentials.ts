/**
 * Where the judgement key lives, and the Host service it is read through.
 *
 * Each service origin has its own write-only credential reference. The older
 * unscoped reference remains usable at the origin it was migrated from.
 *
 * The key value crosses in one direction only: it is written, and read back by
 * the Host half alone. The browser face reads a status-only view.
 */

/** The legacy unscoped credential reference. */
export const JUDGE_API_KEY_REF = 'SUBAGENT_JUDGE_API_KEY';

export function judgeOrigin(endpoint: string): string | undefined {
  const url = URL.parse(endpoint.trim());
  return url && (url.protocol === 'http:' || url.protocol === 'https:') && !url.username && !url.password
    ? url.origin : undefined;
}

/** Derive a valid DSH environment-style reference from the exact origin. */
export async function judgeKeyRef(endpoint: string): Promise<string | undefined> {
  const origin = judgeOrigin(endpoint);
  if (origin === undefined) return undefined;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(origin));
  const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('').toUpperCase();
  return `${JUDGE_API_KEY_REF}_${hash}`;
}

type CredentialRecord = { kind: 'grant'; payload: unknown } | { kind: 'api-key' };

/** Minimal structural shape of the Host's `ctx.credentials` service. */
export interface CredentialsServiceLike {
  /** Resolve a reference to its stored or inherited value. */
  resolve(ref: string): Promise<{ value: string; source?: string } | undefined>;
  describe(ref: string): Promise<{ configured: boolean }>;
  readRecord(key: string): Promise<CredentialRecord | undefined>;
  modifyRecord(key: string, mutate: (record?: CredentialRecord) => Promise<CredentialRecord | undefined>): Promise<CredentialRecord | undefined>;
}

/** Minimal structural shape of the browser's `ctx.remote.credentials` face. */
export interface CredentialsRemoteLike {
  describe(refs: string[]): Promise<
    { ok: true; value: Record<string, { configured: boolean; source?: string; writable: boolean }> }
    | { ok: false; error: { message: string } }
  >;
  set(ref: string, value: string): Promise<{ ok: true } | { ok: false; error: { message: string } }>;
}
