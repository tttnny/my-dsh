import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { Button, SettingsFormModel, SettingsValueField, settingsTextField,
  type SettingsFormScope } from '@deepseek-ai/dsh-client-ui-primitives/client';
import { openAIEndpoint } from '../../openai-endpoint.ts';
import type { TranslationFailureDetail } from '../../openai-failure.ts';
import type { Translate } from '../locales.ts';
import { TranslationKey } from './translation-key.ts';
import { TranslationKeyField } from './translation-key-field.tsx';
import { probeFailure, translationFailureMessage, type ProbeResult } from './translation-failure.ts';

type Scope = SettingsFormScope<Record<string, unknown>>;
type Probe = (signal: AbortSignal) => Promise<ProbeResult>;

function bindPanel(local: Scope, credentials: ConstructorParameters<typeof TranslationKey>[0],
  t: Translate, probe: Probe) {
  const key = new TranslationKey(credentials, () => String(local.getSnapshot().value?.openAIBaseUrl ?? ''));
  const form = new SettingsFormModel(local, [{
    ...settingsTextField('openAIBaseUrl'),
    parse: text => !text.trim() ? { kind: 'clear' } : openAIEndpoint(text) ? { kind: 'set', value: text.trim() } : undefined,
  }, settingsTextField('openAIModel')], key.specs());
  const state = form.bind(() => ({ ...form.shell(), base: form.field('openAIBaseUrl'), model: form.field('openAIModel'),
    key: form.field('openAIKey'), removing: form.field('removeOpenAIKey') }));
  return { state, ...key.actions(form), t, probe, dispose: () => form.dispose() };
}

export type TranslationPanelHandle = ReturnType<typeof bindPanel>;

export function createTranslationPanel(...args: Parameters<typeof bindPanel>): TranslationPanelHandle {
  return bindPanel(...args);
}

export function TranslationPanel({ panel, t }: { panel: TranslationPanelHandle; t: Translate }) {
  const id = useId();
  const { state, edit, resetField, t: label } = panel;
  const draft = useSyncExternalStore<ReturnType<typeof state.getSnapshot>>(state.subscribe, state.getSnapshot);
  const { base, model, saving } = draft;
  const disabled = !draft.writable || saving;
  const endpoint = openAIEndpoint(base.text);
  const ready = !!endpoint && !!model.text.trim();
  const incomplete = !ready && !!(base.text.trim() || model.text.trim() || draft.key.text.trim());
  const common = { disabled, overriddenLabel: label('overridden'), resetLabel: label('reset') };
  useEffect(() => () => panel.discard(), [panel]);
  if (!draft.available) {
    return <p className="dsh-np-state">{label('unavailable')}</p>;
  }
  return <div className="dsh-np-translation">
    {!draft.writable && <p className="dsh-np-state">{label('readOnly')}</p>}
    <div className="dsh-np-endpoint">
      <SettingsValueField {...common} {...base} id={id + '-base'} label={t('translation.baseUrl')} invalidLabel={label('openAIRequired')}
        hint={endpoint ? `→ ${endpoint}` : undefined}
        onEdit={value => edit('openAIBaseUrl', value)} onReset={() => resetField('openAIBaseUrl')} />
      <SettingsValueField {...common} {...model} id={id + '-model'} label={t('translation.modelId')} invalidLabel={label('openAIRequired')}
        onEdit={value => edit('openAIModel', value)} onReset={() => resetField('openAIModel')} />
    </div>
    <TranslationKeyField id={id + '-key'} base={base.text} text={draft.key.text} removing={!!draft.removing.text}
      disabled={disabled} saving={saving} describe={panel.describeKey} edit={edit} t={label} fieldLabel={t('translation.apiKey')} />
    {incomplete && !base.invalid && <p role="status" className="dsh-np-alert-text">{label('openAIRequired')}</p>}
    {draft.failed && <p role="alert" className="dsh-np-alert-text">{label('saveFailed')}</p>}
    <div className="dsh-np-actions">
      <Button size="sm" variant="primary" disabled={disabled || !draft.dirty || draft.invalid || incomplete} onClick={panel.save}>
        {label(saving ? 'saving' : 'save')}
      </Button>
      <ProbeButton key={JSON.stringify([base.text, model.text, draft.dirty, saving])} probe={panel.probe}
        disabled={!ready || draft.dirty || saving || draft.invalid} t={t} />
    </div>
  </div>;
}

function ProbeButton({ disabled, probe, t }: { disabled: boolean; probe: Probe; t: Translate }) {
  const [status, setStatus] = useState<'idle' | 'pending' | 'success' | 'failed'>('idle');
  const [elapsedMs, setElapsedMs] = useState(0);
  const [failure, setFailure] = useState<TranslationFailureDetail>();
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const pending = status === 'pending';
  async function test() {
    if (request.current || disabled) return;
    request.current = new AbortController();
    setStatus('pending');
    setFailure(undefined);
    try {
      const start = performance.now();
      const result = await probe(AbortSignal.any([request.current.signal, AbortSignal.timeout(15000)]));
      if (result.ok && typeof result.value === 'string' && result.value.trim()) {
        setElapsedMs(Math.round(performance.now() - start));
        setStatus('success');
      } else {
        setStatus('failed');
        setFailure(probeFailure(result, undefined));
      }
    } catch (error) {
      setStatus('failed');
      setFailure(probeFailure(undefined, error));
    }
    finally { request.current = null; }
  }
  const message = disabled
    ? t('translation.saveFirst')
    : status === 'failed'
      ? translationFailureMessage(t, failure)
      : status === 'success' ? `${t('translation.success')} · ${elapsedMs} ms` : t('translation.idle');
  return <>
    <Button size="sm" variant="outline" disabled={disabled || pending} onClick={test}>{t(pending ? 'translation.pending' : 'translation.test')}</Button>
    <span role="status" data-state={status} data-failure={failure?.reason}>
      {!pending && message}
    </span>
  </>;
}
