import z from '@deepseek-ai/schemastery';
import type { Context } from '@deepseek-ai/cordis';

export const name = 'dsh-sidebar-plus';
export const inject = ['settings'];
export const Config = z.object({
  workspaceActivity: z.boolean().volatile(),
  hoverPreview: z.boolean().volatile(),
  rememberCollapsed: z.boolean().default(true).volatile(),
  hoverOpenDelayMs: z.number().min(0).max(1000).step(1).default(80).volatile(),
  hoverCloseDelayMs: z.number().min(0).max(1000).step(1).default(220).volatile(),
});

interface HostContext extends Context {
  settings: { configure(presentation: { auto: boolean }, owner: Context['fiber']): () => void };
}

export function apply(ctx: HostContext): void {
  ctx.effect(() => ctx.settings.configure({ auto: false }, ctx.fiber));
}
