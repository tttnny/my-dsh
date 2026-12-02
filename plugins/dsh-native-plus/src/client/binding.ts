import {
  applyProjection,
  clearProjection,
  normalizeSettings,
  projectSettings,
  type Settings,
} from './settings.ts';

export const SETTINGS_NAMESPACE = 'dsh-native-plus';

export const BUNDLE_CONFIG_SLOT = 'plugins.bundle.config';

export const BUNDLE_NAME = '@lynn123411/dsh-native-plus';

export interface ConfigForm {
  getSnapshot(): {
    status: 'loading' | 'ready' | 'unavailable';
    value?: Partial<Record<string, unknown>> | undefined;
    writable?: boolean;
    revision?: number | undefined;
  };
  subscribe(listener: () => void): () => void;
  set(field: string, value: unknown): Promise<boolean>;
  mutate(ops: readonly FormOp[], expectedRevision?: number): Promise<boolean>;
}

export type FormOp =
  | { op: 'set'; path: string[]; value: unknown }
  | { op: 'unset'; path: string[] };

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
