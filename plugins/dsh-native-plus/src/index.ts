import z from '@deepseek-ai/schemastery';

import { FIELDS, SWITCHES } from './client/schema.ts';

export const name = 'dsh-native-plus';

export const inject = ['settings'];

export const SETTINGS_NAMESPACE = name;

function buildShape(): Record<string, unknown> {
  const shape: Record<string, unknown> = {};
  for (const field of FIELDS) {
    shape[field.key] = z.number().step(field.step).min(field.min).max(field.max).default(field.default).volatile();
  }
  for (const field of SWITCHES) shape[field.key] = z.boolean().default(field.default).volatile();
  return shape;
}

export const Config = z.object(buildShape());

interface HostContext {
  fiber: unknown;
  settings: {
    configure(presentation: { auto?: boolean }, owner?: unknown): () => void;
  };
}

export function apply(ctx: HostContext): void {
  ctx.settings.configure({ auto: false }, ctx.fiber);
}
