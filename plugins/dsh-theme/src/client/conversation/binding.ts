import type { ConfigForm as HostConfigForm } from '@deepseek-ai/dsh-client-ui-settings/client';
import { normalizeThemeConfig } from '../../shared/config.ts';
import { applyProjection, clearProjection, projectSettings } from './settings.ts';

export type ConfigForm = HostConfigForm<Partial<Record<string, unknown>>>;

export function bindProjection(root: HTMLElement, form: ConfigForm): () => void {
  const sync = (): void => {
    const snapshot = form.getSnapshot();
    const value = snapshot.status === 'unavailable' ? undefined : snapshot.value;
    applyProjection(root, projectSettings(normalizeThemeConfig(value)));
  };
  sync();
  const off = form.subscribe(sync);
  return () => {
    off();
    clearProjection(root);
  };
}
