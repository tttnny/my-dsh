import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots';
import { Pill, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives';
import { settingsStore, type SettingsPageState } from '../settings/store.ts';
import { NS } from '../locales.ts';

export type DockToggleProps = PropsLocale<typeof NS>;

export function ComposerTranslateToggle(props: DockToggleProps): ReactElement {
  const { t } = props;
  const [state, setState] = useState<SettingsPageState>(() => settingsStore.getState());

  useEffect(() => settingsStore.subscribe(() => setState(settingsStore.getState())), []);

  return (
    <Tooltip
      label={() => (state.committed.enabled ? t('dockOn') : t('dockOff'))}
      side="top"
      align="end"
      portal
    >
      <Pill
        active={state.committed.enabled}
        onClick={() => void settingsStore.setEnabled(!settingsStore.getState().committed.enabled)}
      >
        {t('dockLabel')}
      </Pill>
    </Tooltip>
  );
}

export function setupComposerToggle(ctx: any): () => void {
  if (typeof window === 'undefined') return () => {};
  const slots = ctx?.slots;
  if (!slots || typeof slots.inject !== 'function') return () => {};
  return slots.inject('conversation.composer.dock', () =>
    slots.register(
      {
        name: 'conversation.composer.dock',
        id: 'dsh-chat-translate-toggle',
        order: -2,
        locale: NS,
      },
      ComposerTranslateToggle
    )
  );
}
