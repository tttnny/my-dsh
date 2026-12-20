import { judgeKeyRef, type CredentialsServiceLike } from './credentials.ts';

export function createJudgeCredentials(service: CredentialsServiceLike) {
  return {
    async resolve(endpoint: string): Promise<string> {
      const ref = await judgeKeyRef(endpoint);
      if (ref === undefined) return '';
      return (await service.resolve(ref))?.value.trim() ?? '';
    },
    async configured(endpoint: string): Promise<boolean> {
      const ref = await judgeKeyRef(endpoint);
      if (ref === undefined) return false;
      return (await service.describe(ref)).configured;
    },
  };
}
