import type { ConfigForm as HostConfigForm } from '@deepseek-ai/dsh-client-ui-settings/client';
import {
  applyProjection, clearProjection, normalizeConversationSettings, projectSettings,
  type ConversationSettings,
} from './settings.ts';

export type ConfigForm = HostConfigForm<Partial<Record<string, unknown>>>;

export function readConversationSettings(form: ConfigForm): ConversationSettings | undefined {
  const snapshot = form.getSnapshot();
  if (snapshot.status === 'unavailable') return undefined;
  return normalizeConversationSettings(snapshot.value);
}

export function bindProjection(root: HTMLElement, form: ConfigForm): () => void {
  const sync = (): void => {
    const settings = readConversationSettings(form);
    applyProjection(root, projectSettings(settings ?? normalizeConversationSettings(undefined)));
  };
  sync();
  const off = form.subscribe(sync);
  return () => {
    off();
    clearProjection(root);
  };
}
