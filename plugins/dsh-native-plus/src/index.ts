import z from '@deepseek-ai/schemastery';

import { SWITCHES } from './client/schema.ts';

export const name = 'dsh-native-plus';

export const inject = ['settings'];

export const SETTINGS_NAMESPACE = name;

function buildShape(): Record<string, unknown> {
  const shape: Record<string, unknown> = { workspaceActivity: z.boolean().default(true).volatile() };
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
