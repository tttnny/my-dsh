import { useState, useSyncExternalStore, type ReactElement } from 'react';
import { Button } from '@deepseek-ai/dsh-client-ui-primitives';
import { ConfigError, ConfigGroup, ConfigPage, ConfigRow, ConfigSwitch } from '../../../../tools/ui/config-page.js';
import { normalizeCotTranslationConfig } from '../shared/config.ts';
import { TranslationPanel, type TranslationPanelHandle } from './conversation/translation-panel.tsx';
import type { Translate } from './locales.ts';

export interface ConfigFormSnapshot {
  readonly status: 'loading' | 'ready' | 'unavailable';
  readonly value?: unknown;
  readonly writable?: boolean;
  readonly revision?: number;
}

export interface ConfigForm {
  getSnapshot(): ConfigFormSnapshot;
  subscribe(listener: () => void): () => void;
  set?(field: string, value: unknown): Promise<boolean>;
  mutate?(ops: readonly { op: 'set'; path: readonly string[]; value: unknown }[]): Promise<boolean>;
}

async function writeField(form: ConfigForm, field: string, value: unknown): Promise<boolean> {
  if (typeof form.set === 'function') return form.set(field, value);
  if (typeof form.mutate === 'function') return form.mutate([{ op: 'set', path: [field], value }]);
  return false;
}

export interface CotTranslationSettingsCardProps {
  readonly t: Translate;
  readonly form: ConfigForm;
  readonly openTranslationSettings?: () => void;
}

export function CotTranslationSettingsCard({ t, form, openTranslationSettings }: CotTranslationSettingsCardProps): ReactElement {
  const snapshot = useSyncExternalStore((listener) => form.subscribe(listener), () => form.getSnapshot());
  const [pending, setPending] = useState<boolean | undefined>(undefined);
  const [failed, setFailed] = useState<boolean | undefined>(undefined);


  if (snapshot.status === 'unavailable') {
    return <p className="dsh-np-state">{t('state.unavailable')}</p>;
  }
  if (snapshot.status === 'loading') {
    return <p className="dsh-np-state">{t('state.loading')}</p>;
  }

  const saved = normalizeCotTranslationConfig(snapshot.value);
  const editable = snapshot.writable !== false;
  const disabled = !editable || pending !== undefined;
  const shown = pending ?? saved.thirdPartyTranslation;

  const toggle = (next: boolean): void => {
    if (!editable || pending !== undefined) return;
    setFailed(undefined);
    setPending(next);
    writeField(form, 'thirdPartyTranslation', next).then((ok) => {
      setPending(undefined);
      if (!ok) setFailed(next);
    }, () => {
      setPending(undefined);
      setFailed(next);
    });
  };

  return <ConfigPage>
    {snapshot.writable === false && <p className="dsh-np-state" role="status">{t('state.readOnly')}</p>}
    <ConfigGroup title={t('conv.translationTitle')}>
      <ConfigSwitch
        field="thirdPartyTranslation"
        label={t('field.thirdPartyTranslation')}
        hint={t('hint.thirdPartyTranslation')}
        checked={shown}
        disabled={disabled}
        onChange={toggle}
      />
      <ConfigRow label={t('translationStatus.label')}>
        {() => (
          <div className="dsh-cot-translation-row">
            <span className="dsh-cot-status-pill" data-active={shown || undefined}>
              {t(shown ? 'translationStatus.on' : 'translationStatus.off')}
            </span>
            {openTranslationSettings !== undefined && (
              <Button size="sm" variant="outline" onClick={openTranslationSettings}>
                {t('translationStatus.open')}
              </Button>
            )}
          </div>
        )}
      </ConfigRow>
      {failed !== undefined && (
        <ConfigError
          message={t('state.translationSaveFailed')}
          retryLabel={t('action.retry')}
          disabled={disabled}
          onRetry={() => { toggle(failed); }}
        />
      )}
    </ConfigGroup>
  </ConfigPage>;
}

export interface TranslationSettingsSectionProps {
  readonly t: Translate;
  readonly useConfiguration: <T>(selector: (snapshot: ConfigFormSnapshot) => T) => T;
  readonly setField: (field: string, value: boolean) => Promise<boolean>;
  readonly preferences?: { dirty: boolean; saving: boolean };
  readonly panel?: TranslationPanelHandle;
}

export function TranslationSettingsSection({
  t, useConfiguration, setField, preferences, panel,
}: TranslationSettingsSectionProps): ReactElement {
  const snapshot = useConfiguration((value) => value);
  const [phase, setPhase] = useState<'idle' | 'saving' | 'failed'>('idle');
  const [retryValue, setRetryValue] = useState<boolean | null>(null);

  if (snapshot.status !== 'ready') {
    return <p className="dsh-np-state">{t(`state.${snapshot.status}`)}</p>;
  }

  const saved = normalizeCotTranslationConfig(snapshot.value);
  const disabled = !snapshot.writable || !!preferences?.saving || phase === 'saving';

  const toggle = async (next: boolean): Promise<void> => {
    const api = panel?.state.getSnapshot();
    if (api?.saving || ((preferences?.dirty || api?.dirty) && !window.confirm(t('translation.discardChanges')))) return;
    setPhase('saving');
    setRetryValue(next);
    const ok = await setField('thirdPartyTranslation', next).catch(() => false);
    if (ok) {
      setPhase('idle');
      setRetryValue(null);
    } else {
      setPhase('failed');
    }
  };

  return (
    <ConfigGroup title={t('conv.translationTitle')}>
      <ConfigSwitch
        field="thirdPartyTranslation"
        label={t('field.thirdPartyTranslation')}
        hint={t('hint.thirdPartyTranslation')}
        checked={saved.thirdPartyTranslation}
        disabled={disabled}
        onChange={(next) => { void toggle(next); }}
      />
      {saved.thirdPartyTranslation && panel && <TranslationPanel t={t} panel={panel} />}
      {phase === 'failed' && retryValue !== null && (
        <ConfigError
          message={t('state.translationSaveFailed')}
          retryLabel={t('action.retry')}
          disabled={disabled}
          onRetry={() => { void toggle(retryValue); }}
        />
      )}
    </ConfigGroup>
  );
}
