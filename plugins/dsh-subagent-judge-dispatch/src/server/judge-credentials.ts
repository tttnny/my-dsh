import { judgeKeyRef, judgeOrigin, JUDGE_API_KEY_REF, type CredentialsServiceLike } from './credentials.ts';

const LEGACY_ORIGIN_KEY = 'dsh-subagent-judge-dispatch/legacy-origin';

/** Pin the old key to the endpoint present when migrating, without copying the secret. */
export function createJudgeCredentials(service: CredentialsServiceLike, initialEndpoint: string) {
  const initialOrigin = judgeOrigin(initialEndpoint);
  const migration = initialOrigin === undefined ? Promise.resolve() : (async () => {
    if (await service.readRecord(LEGACY_ORIGIN_KEY)) return;
    await service.modifyRecord(LEGACY_ORIGIN_KEY, async (current) =>
      current === undefined ? { kind: 'grant', payload: initialOrigin } : undefined);
  })().catch(() => {
    // A migration that cannot be persisted must never unlock the unscoped key.
  });

  async function legacyApplies(endpoint: string): Promise<boolean> {
    await migration;
    const legacy = await service.readRecord(LEGACY_ORIGIN_KEY);
    return legacy?.kind === 'grant' && legacy.payload === judgeOrigin(endpoint);
  }

  return {
    async resolve(endpoint: string): Promise<string> {
      const ref = await judgeKeyRef(endpoint);
      if (ref === undefined) return '';
      const scoped = (await service.resolve(ref))?.value.trim();
      if (scoped) return scoped;
      return await legacyApplies(endpoint) ? (await service.resolve(JUDGE_API_KEY_REF))?.value.trim() ?? '' : '';
    },
    async configured(endpoint: string): Promise<boolean> {
      const ref = await judgeKeyRef(endpoint);
      if (ref === undefined) return false;
      return (await service.describe(ref)).configured
        || await legacyApplies(endpoint) && (await service.describe(JUDGE_API_KEY_REF)).configured;
    },
  };
}
