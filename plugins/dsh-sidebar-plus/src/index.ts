import z from '@deepseek-ai/schemastery';
import type { Context } from '@deepseek-ai/cordis';
import type { Entry } from '@deepseek-ai/cordis-plugin-loader';

export const name = 'dsh-sidebar-plus';
export const inject = ['settings'];
export const Config = z.object({ workspaceActivity: z.boolean().volatile(), hoverPreview: z.boolean().volatile() });

declare module '@deepseek-ai/cordis' {
  interface Events {
    'app-boot/config-reload'(): void;
  }
}

interface HostContext extends Context {
  settings: { configure(presentation: { auto: boolean }, owner: Context['fiber']): () => void };
  configEditor: {
    entries(): Entry[];
    edit(entry: Entry, change: (current: Record<string, unknown>) => Record<string, unknown>): Promise<void>;
  };
}

export function apply(ctx: HostContext): void {
  ctx.effect(() => ctx.settings.configure({ auto: false }, ctx.fiber));

  const entry = ctx.fiber.entry;
  const editor = ctx.get('configEditor');
  if (!entry || !editor) return;

  const noMigration = new Error('Workspace activity migration no longer applies');
  const shouldMigrate = (raw: Record<string, unknown> | undefined): boolean => {
    if (Object.hasOwn(raw ?? {}, 'workspaceActivity')) return false;
    const legacy = editor.entries().find(({ options }) => options.id === 'dsh-native-plus'
      && options.name === '@lynn123411/dsh-native-plus');
    return legacy?.options.config?.workspaceActivity === false;
  };

  let active = true;
  let pending = false;
  ctx.effect(() => () => { active = false; });
  const migrate = async (): Promise<void> => {
    if (!active || pending) return;
    pending = true;
    try {
      if (!shouldMigrate(entry.options.config)) return;
      await editor.edit(entry, current => {
        if (!active || !shouldMigrate(current)) throw noMigration;
        return { ...current, workspaceActivity: false };
      });
    } catch (error) {
      if (error !== noMigration) ctx.logger.warn('Could not migrate the workspace activity preference', error);
    } finally {
      pending = false;
    }
  };

  void entry.loader.await().then(migrate).catch(error => ctx.logger.warn('Could not start workspace activity migration', error));
  ctx.on('app-boot/config-reload', () => { void migrate(); });
}
