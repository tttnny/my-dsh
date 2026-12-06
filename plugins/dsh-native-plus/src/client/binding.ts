import {
  applyProjection,
  clearProjection,
  normalizeSettings,
  projectSettings,
  type Settings,
} from './settings.ts';
import type { ConfigForm as HostConfigForm } from '@deepseek-ai/dsh-client-ui-settings/client';

export const SETTINGS_NAMESPACE = 'dsh-native-plus';

export const BUNDLE_CONFIG_SLOT = 'plugins.bundle.config';

export const BUNDLE_NAME = '@lynn123411/dsh-native-plus';

export type ConfigForm = HostConfigForm<Partial<Record<string, unknown>>>;

export function readSettings(form: ConfigForm): Settings | undefined {
  const snapshot = form.getSnapshot();
  if (snapshot.status === 'unavailable') return undefined;
  return normalizeSettings(snapshot.value);
}

export function bindProjection(root: HTMLElement, form: ConfigForm): () => void {
  const sync = (): void => {
    const settings = readSettings(form);
    applyProjection(root, projectSettings(settings ?? normalizeSettings(undefined)));
  };
  sync();
  const off = form.subscribe(sync);
  return () => {
    off();
    clearProjection(root);
  };
}
