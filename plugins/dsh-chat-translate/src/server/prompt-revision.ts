import { createHash } from 'node:crypto';
import { translationConfigKey } from '../translation-config.ts';
import { SAMPLING_TEMPERATURE, SAMPLING_TOP_P } from './sampling.ts';

export const PROMPT_REVISION = 'r8';

export function cacheGeneration(config: Parameters<typeof translationConfigKey>[0] = {}): string {
  const source = [
    translationConfigKey(config),
    `temperature=${SAMPLING_TEMPERATURE}`,
    `top_p=${SAMPLING_TOP_P}`,
  ].join('\u0000');
  const digest = createHash('sha256').update(source, 'utf8').digest('hex').slice(0, 12);
  return `exact-text:${PROMPT_REVISION}:${digest}`;
}
