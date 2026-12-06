import { useEffect, useRef, useState } from 'react';
import * as React from 'react';
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots';
import { Button, Input, Switch, Tag } from '@deepseek-ai/dsh-client-ui-primitives';
import { isDefaultPrompt } from '../../prompt.ts';
import {
  settingsStore,
  SETTINGS_NAMESPACE,
  TRANSLATE_API_KEY_REF,
  type SettingsPageState,
} from './store.ts';
import { SETTINGS_CSS } from './styles.ts';
import { NS, en, zh } from '../locales.ts';
import { BUNDLE_CONFIG_KEY, BUNDLE_CONFIG_SLOT, setupPluginPage } from './plugin-page.ts';
import { testServerChannel } from '../translate/api.ts';

const CREDENTIALS_PATH = '~/.dsh/.credentials.yaml';

function withSamples(text: string, samples: Record<string, string>): React.ReactNode {
  return text.split(/(\{\w+\})/g).map((part, index) => {
    const name = /^\{\w+\}$/.test(part) ? part.slice(1, -1) : '';
    const sample = name === '' ? undefined : samples[name];
    return sample === undefined ? part : <code key={index}>{sample}</code>;
  });
}

export function TidySettingsPanel(
  props: PropsRuntime<'plugins.bundle.config'> & PropsLocale<typeof NS>
): React.ReactElement {
  const { t } = props;

  const [state, setState] = useState<SettingsPageState>(() => settingsStore.getState());
  const [testing, setTesting] = useState<{ running: boolean; ok?: boolean; message?: string } | null>(null);
  const [editingPrompt, setEditingPrompt] = useState(false);
  const promptRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    setState(settingsStore.getState());
    return settingsStore.subscribe(() => setState(settingsStore.getState()));
  }, []);

  useEffect(() => {
    if (editingPrompt) promptRef.current?.focus();
  }, [editingPrompt]);

  useEffect(() => {
    const el = promptRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const border = el.offsetHeight - el.clientHeight;
    el.style.height = `${el.scrollHeight + border}px`;
  }, [state.prompt.text, editingPrompt]);

  const runTest = async (): Promise<void> => {
    setTesting({ running: true });
    const res = await testServerChannel('openai');
    setTesting({
      running: false,
      ok: res.ok,
      message: res.ok ? t('testOk').replace('{latency}', String(res.latencyMs)) : res.error || t('unknownError'),
    });
  };

  return (
    <div className="dsh-tidy-settings">
      <style data-tidy-settings="true">{SETTINGS_CSS}</style>
      { }
      <div className="dsh-tidy-card">
        <div className="dsh-tidy-title">
          <span>{t('masterTitle')}</span>
          <Switch
            checked={state.committed.enabled}
            onChange={(next: boolean) => {
              void settingsStore.setEnabled(next);
            }}
            label={t('enableTranslation')}
          />
        </div>
      </div>

      { }
      <div className="dsh-tidy-card">
        <div className="dsh-tidy-title">
          <span>{t('aiTitle')}</span>
          <Tag tone={state.committed.aiConfigured ? 'success' : 'warning'}>
            {t(state.committed.aiConfigured ? 'badgeConfigured' : 'badgeUnconfigured')}
          </Tag>
        </div>
        <div className="dsh-tidy-desc">{t('aiRule')}</div>

        <div className="dsh-tidy-row">
          <div className="dsh-tidy-row-info">
            <div className="dsh-tidy-row-title">{t('apiKeyTitle')}</div>
            <div className="dsh-tidy-row-desc">
              {withSamples(t('apiKeyDesc'), {
                home: CREDENTIALS_PATH,
                ref: TRANSLATE_API_KEY_REF,
              })}
            </div>
          </div>
          <Input
            type="password"
            className="dsh-tidy-field-wide"
            placeholder={state.committed.aiConfigured ? t('apiKeyPlaceholderConfigured') : 'sk-...'}
            value={state.apiKey.text}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => settingsStore.draft('apiKey', e.target.value)}
            onBlur={() => {
              void settingsStore.save();
            }}
            aria-label={t('apiKeyTitle')}
          />
        </div>

        <div className="dsh-tidy-row">
          <div className="dsh-tidy-row-info">
            <div className="dsh-tidy-row-title">{t('baseUrlTitle')}</div>
            <div className="dsh-tidy-row-desc">
              {withSamples(t('baseUrlDesc'), {
                url1: 'https://api.openai.com/v1',
                url2: 'https://api.deepseek.com/v1',
              })}
            </div>
          </div>
          <Input
            type="text"
            className="dsh-tidy-field-wide"
            placeholder="https://api.openai.com/v1"
            value={state.baseUrl.text}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => settingsStore.draft('baseUrl', e.target.value)}
            onBlur={() => {
              void settingsStore.save();
            }}
            aria-label={t('baseUrlTitle')}
          />
        </div>

        <div className="dsh-tidy-row">
          <div className="dsh-tidy-row-info">
            <div className="dsh-tidy-row-title">{t('modelTitle')}</div>
            <div className="dsh-tidy-row-desc">
              {withSamples(t('modelDesc'), { model1: 'gpt-4o-mini', model2: 'deepseek-chat' })}
            </div>
          </div>
          <Input
            type="text"
            className="dsh-tidy-field-wide"
            placeholder="gpt-4o-mini"
            value={state.model.text}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) => settingsStore.draft('model', e.target.value)}
            onBlur={() => {
              void settingsStore.save();
            }}
            aria-label={t('modelTitle')}
          />
        </div>

        <div className="dsh-tidy-row">
          <div className="dsh-tidy-row-info">
            <div className="dsh-tidy-row-title">{t('timeoutTitle')}</div>
            <div className="dsh-tidy-row-desc">{t('timeoutDesc')}</div>
          </div>
          <Input
            type="number"
            className="dsh-tidy-field-timeout"
            min={500}
            max={900000}
            step={1000}
            value={state.aiTimeoutMs.text}
            onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
              settingsStore.draft('aiTimeoutMs', e.target.value)
            }
            onBlur={() => {
              void settingsStore.save();
            }}
            aria-label={t('timeoutTitle')}
          />
        </div>
        {state.invalid && (
          <div className="dsh-tidy-test-result fail" role="status">
            {t('invalidTimeout')}
          </div>
        )}

        <div className="dsh-tidy-row">
          <Button variant="outline" size="sm" disabled={testing?.running} onClick={runTest}>
            {testing?.running ? t('testing') : t('test')}
          </Button>
          {testing !== null && !testing.running && (
            <span className={`dsh-tidy-test-result ${testing.ok ? 'ok' : 'fail'}`}>
              {testing.message}
            </span>
          )}
        </div>
      </div>

      { }
      <div className="dsh-tidy-card">
        <div className="dsh-tidy-title">
          <span>{t('promptTitle')}</span>
          <div className="dsh-tidy-title-actions">
            {editingPrompt ? (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={isDefaultPrompt(state.prompt.text)}
                  onClick={() => settingsStore.restoreDefaultPrompt()}
                >
                  {t('promptRestore')}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    void settingsStore.save().then(() => {
                      if (settingsStore.getState().prompt.dirty) return;
                      settingsStore.settlePromptDraft();
                      setEditingPrompt(false);
                    });
                  }}
                >
                  {t('promptDone')}
                </Button>
              </>
            ) : (
              <Button variant="outline" size="sm" onClick={() => setEditingPrompt(true)}>
                {t('promptEdit')}
              </Button>
            )}
          </div>
        </div>
        <div className="dsh-tidy-desc">{t('promptDesc')}</div>
        <textarea
          ref={promptRef}
          className="dsh-tidy-prompt"
          value={state.prompt.text}
          spellCheck={false}
          readOnly={!editingPrompt}
          aria-label={t('promptTitle')}
          onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => {
            if (!editingPrompt) return;
            settingsStore.draft('prompt', e.target.value);
          }}
          onBlur={() => {
            if (!editingPrompt) return;
            void settingsStore.save();
          }}
        />
      </div>

      { }
      <div className="dsh-tidy-autosave" role="status">
        {state.saving
          ? t('saving')
          : state.saveFailed
            ? t('saveFailed').replace('{error}', t('unknownError'))
            : t('autoSaveHint')}
      </div>
    </div>
  );
}

export function setupSettingsUi(ctx: any): void {
  if (typeof window === 'undefined') return;

  const configForms = ctx.configForms;
  const remoteCredentials = ctx.remote?.credentials ?? null;
  try {
    settingsStore.attach(configForms.get(SETTINGS_NAMESPACE), remoteCredentials);
  } catch (err) {
    console.warn('[dsh-chat-translate] Failed to bind the configuration form:', err);
  }

  const locale = ctx.locale;
  if (locale && typeof locale.register === 'function') {
    ctx.effect(
      () => locale.register(NS, { zh, en }),
      'dsh-chat-translate: locale dictionaries'
    );
  }
  ctx.effect(
    () => configForms.whileServed([SETTINGS_NAMESPACE], () => setupPluginPage(
      ctx.slots,
      () => ctx.slots.register(
        {
          name: BUNDLE_CONFIG_SLOT,
          key: BUNDLE_CONFIG_KEY,
          locale: NS,
        },
        TidySettingsPanel
      )
    )),
    'dsh-chat-translate: plugins page config'
  );
}
