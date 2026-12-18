import z from '@deepseek-ai/schemastery';
import { SWITCHES } from './shared/conversation-schema.ts';
import { DEFAULT_HOVER_CLOSE_DELAY_MS, DEFAULT_HOVER_OPEN_DELAY_MS, MAX_HOVER_DELAY_MS } from './shared/config.ts';

const conversationShape: Record<string, unknown> = {};
for (const field of SWITCHES) {
  conversationShape[field.key] = z.boolean().default(field.default).volatile();
}

export const Config = z.object({
  warm: z.boolean().default(true).volatile(),
  fonts: z.boolean().default(false).volatile(),
  serif: z.boolean().default(true).volatile(),
  sans: z.boolean().default(true).volatile(),
  mono: z.boolean().default(true).volatile(),
  preload: z.boolean().default(true).volatile(),
  ...conversationShape,
  workspaceActivity: z.boolean().default(true).volatile(),
  hoverPreview: z.boolean().default(true).volatile(),
  rememberCollapsed: z.boolean().default(true).volatile(),
  hoverOpenDelayMs: z.number().min(0).max(MAX_HOVER_DELAY_MS).step(1).default(DEFAULT_HOVER_OPEN_DELAY_MS).volatile(),
  hoverCloseDelayMs: z.number().min(0).max(MAX_HOVER_DELAY_MS).step(1).default(DEFAULT_HOVER_CLOSE_DELAY_MS).volatile(),
});
