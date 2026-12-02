
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client';

const BUNDLE_NAME = '@lynn123411/dsh-subagent-judge-dispatch';

export const BUNDLE_CONFIG_SLOT = 'plugins.bundle.config';

export const BUNDLE_CONFIG_KEY = BUNDLE_NAME;

interface PluginPageSlots {
  inject(name: string, callback: () => unknown): () => void;
}

export function setupPluginPage(
  slots: PluginPageSlots | null | undefined,
  register: () => () => void,
): () => void {
  if (!slots || typeof slots.inject !== 'function') return () => {};
  return slots.inject(BUNDLE_CONFIG_SLOT, register);
}
