import { useEffect, useId, useState } from 'react';
import type { ReactElement } from 'react';
import { IconChevronRightOutlineRegular, Switch } from '@deepseek-ai/dsh-client-ui-primitives';
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots';
import type {} from '@deepseek-ai/dsh-client-ui-model-selection/client';
import type {} from '@deepseek-ai/dsh-client-ui-session/client';
import { isSubagent } from '../shared/config.js';
import {
  MODEL_PANE_KEY,
  enabledFor,
  readConfig,
  writeSessionEnabled,
  type ConfigForm,
  type ConfigSnapshot,
} from './config.js';
import { NS } from './locales.js';


interface MenuInjected {
  form: ConfigForm;
  openSettings?: () => boolean;
  hasSettingsEntry?: () => boolean;
}

type EnabledToggleProps = PropsRuntime<'conversation.input.model.options'>
  & PropsLocale<typeof NS>
  & MenuInjected;

type EnabledTogglePaneProps = PropsRuntime<'conversation.input.model.pane'>
  & PropsLocale<typeof NS>
  & MenuInjected;

function useSubagentSession(props: Pick<EnabledToggleProps, 'useSession' | 'useSessions' | 'sessionId'>): boolean {
  const addressedChild = props.useSession(snapshot => snapshot.subagent !== null);
  const listedOrigin = props.useSessions(state => state.byId[props.sessionId]?.origin);
  return isSubagent({ origin: listedOrigin, addressedSubagent: addressedChild });
}

export function EnabledToggle(props: EnabledToggleProps): ReactElement | null {
  if (useSubagentSession(props)) return null;
  return <RootEnabledSummary key={props.sessionId} {...props} />;
}

function RootEnabledSummary(props: EnabledToggleProps): ReactElement {
  const { sessionId, form, locked, openPane, t } = props;
  const [snapshot, setSnapshot] = useState<ConfigSnapshot>(() => form.getSnapshot());

  useEffect(() => {
    const sync = (): void => { setSnapshot(form.getSnapshot()); };
    sync();
    return form.subscribe(sync);
  }, [form]);

  const config = readConfig(snapshot);
  const enabled = config !== undefined && enabledFor(config.sessionOverrides, config.defaultEnabled, sessionId);
  const state = snapshot.status === 'unavailable'
    ? t('toggle.stateUnavailable')
    : snapshot.status === 'error'
      ? t('toggle.stateError')
      : config === undefined
        ? t('toggle.stateLoading')
        : t(enabled ? 'toggle.stateOn' : 'toggle.stateOff');

  return (
    <button
      type="button"
      role="menuitem"
      className="dsh-notify-toggle-summary"
      data-model-menu-pane={MODEL_PANE_KEY}
      disabled={locked}
      onClick={() => { openPane({ key: MODEL_PANE_KEY, title: t('toggle.label') }); }}
    >
      <span className="dsh-notify-toggle-summary-label">{t('toggle.label')}</span>
      <span className="dsh-notify-toggle-summary-state" data-enabled={enabled || undefined}>{state}</span>
      <IconChevronRightOutlineRegular className="dsh-notify-toggle-summary-chevron" aria-hidden="true" />
    </button>
  );
}

export function EnabledTogglePane(props: EnabledTogglePaneProps): ReactElement | null {
  if (useSubagentSession(props)) return null;
  return <RootEnabledPane key={props.sessionId} {...props} />;
}

function RootEnabledPane(
  { sessionId, form, locked, dismiss, reportFailure, t, openSettings, hasSettingsEntry }: EnabledTogglePaneProps,
): ReactElement {
  const [snapshot, setSnapshot] = useState<ConfigSnapshot>(() => form.getSnapshot());
  const [pending, setPending] = useState<boolean>();
  const hintId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const sync = (): void => { setSnapshot(form.getSnapshot()); };
    sync();
    return form.subscribe(sync);
  }, [form]);

  const config = readConfig(snapshot);
  const unavailable = snapshot.status === 'unavailable';
  const readError = snapshot.status === 'error' ? snapshot.error ?? t('toggle.stateError') : undefined;
  const hint = unavailable
    ? t('config.unavailable')
    : readError !== undefined
      ? t('config.error', { message: readError })
      : config === undefined
        ? t('toggle.loading')
        : snapshot.writable ? undefined : t('toggle.readOnly');
  const enabled = config === undefined ? undefined : enabledFor(config.sessionOverrides, config.defaultEnabled, sessionId);
  const settingsAvailable = hasSettingsEntry?.() === true && openSettings !== undefined;
  const describedBy = [hint === undefined ? undefined : hintId, descriptionId].filter(Boolean).join(' ') || undefined;

  const select = (next: boolean): void => {
    const latest = form.getSnapshot();
    if (locked || pending !== undefined || latest.status !== 'ready' || !latest.writable) return;
    setPending(next);
    void writeSessionEnabled(form, sessionId, next).catch(() => false).then((accepted) => {
      setSnapshot(form.getSnapshot());
      if (accepted === false) reportFailure(t('toggle.failed'));
    }).finally(() => { setPending(undefined); });
  };

  return (
    <div className="dsh-notify-pane">
      {enabled === undefined ? (
        <div className="dsh-notify-pane-row">
          <span className="dsh-notify-pane-label">{t('toggle.label')}</span>
          {unavailable
            ? <span className="dsh-notify-pane-state">{t('toggle.stateUnavailable')}</span>
            : readError !== undefined
              ? <span className="dsh-notify-pane-state">{t('toggle.stateError')}</span>
            : <span className="dsh-notify-pane-placeholder" aria-hidden="true" />}
        </div>
      ) : (
        <div className="dsh-notify-pane-row">
          <span className="dsh-notify-pane-label">{t('toggle.label')}</span>
          <Switch
            className="dsh-notify-pane-switch"
            checked={snapshot.writable ? pending ?? enabled : enabled}
            disabled={locked || !snapshot.writable || pending !== undefined}
            describedBy={describedBy}
            label={t('toggle.label')}
            onChange={select}
            autoFocus
          />
        </div>
      )}
      {hint === undefined ? null : <div className="dsh-notify-pane-hint" id={hintId} role="status">{hint}</div>}
      <p className="dsh-notify-pane-description" id={descriptionId}>{t('toggle.description')}</p>
      {settingsAvailable ? (
        <div className="dsh-notify-pane-actions">
          <button
            type="button"
            className="dsh-notify-pane-settings"
            aria-label={t('toggle.settingsLabel')}
            onClick={() => {
              dismiss();
              openSettings?.();
            }}
          >
            {t('toggle.settings')}
          </button>
        </div>
      ) : null}
    </div>
  );
}
