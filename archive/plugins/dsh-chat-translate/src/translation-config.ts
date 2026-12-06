import { resolvePrompt } from './prompt.ts';

export function translationConfigKey(config: {
  prompt?: string;
  baseUrl?: string;
  model?: string;
}): string {
  return JSON.stringify([resolvePrompt(config.prompt), config.baseUrl?.trim() ?? '', config.model?.trim() ?? '']);
}
