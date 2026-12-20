import { useEffect, useId, useState } from 'react';
import { IconChevronRightOutlineRegular, Switch } from '@deepseek-ai/dsh-client-ui-primitives';
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots';
import type {} from '@deepseek-ai/dsh-client-ui-model-selection/client';
import type {} from '@deepseek-ai/dsh-client-ui-session/client';
import type { ConfigForm } from '@deepseek-ai/dsh-client-ui-settings/client';
import { BUNDLE_NAME, DEFAULT_TAKEOVER_MODE } from '../contract.ts';
import { DEFAULT_ENABLED, enabledFor } from '../enablement.ts';
import { isOfferedRow } from '../server/judge-prompt.ts';
import { NS } from './locales.ts';
import { readFixedRoute, readRow } from './settings/store.ts';

export const MODEL_OPTIONS_SLOT = 'conversation.input.model.options';
export const MODEL_PANE_SLOT = 'conversation.input.model.pane';
export const MODEL_PANE_KEY = 'subagent-judge-dispatch';

type Translate = PropsLocale<typeof NS>['t'];

type ModelMenuInjected = {
  form: ConfigForm<Record<string, unknown>>;
  openBundle?: (packageName: string) => void;
};

type ToggleProps = PropsRuntime<typeof MODEL_OPTIONS_SLOT> & PropsLocale<typeof NS> & ModelMenuInjected;
type PaneProps = PropsRuntime<typeof MODEL_PANE_SLOT> & PropsLocale<typeof NS> & ModelMenuInjected;

function useConfigSnapshot(form: ConfigForm<Record<string, unknown>>) {
  const [snapshot, setSnapshot] = useState(() => form.getSnapshot());
  useEffect(() => {
    const sync = () => setSnapshot(form.getSnapshot());
    sync();
    return form.subscribe(sync);
  }, [form]);
  return [snapshot, setSnapshot] as const;
}

function policySummary(value: Record<string, unknown>, t: Translate): string {
  const mode = value.takeoverMode === 'when-unspecified' || value.takeoverMode === 'fixed'
    ? value.takeoverMode : DEFAULT_TAKEOVER_MODE;
  const usableRules = Array.isArray(value.rows) ? value.rows.map(readRow).filter(isOfferedRow).length : 0;
  const fixed = readFixedRoute(value.fixedRoute);
  const fixedConfigured = fixed.provider !== '' && fixed.model !== ''
    && (fixed.useDefaultEffort === true || fixed.effort !== '');
  return mode === 'fixed'
    ? t(fixedConfigured ? 'sessionToggle.summaryFixedSet' : 'sessionToggle.summaryFixedUnset')
    : t('sessionToggle.summary').replace('{mode}', t(`takeoverMode.${mode}`)).replace('{count}', String(usableRules));
}

function stateTextOf(status: string, t: Translate): string {
  return t(status === 'loading'
    ? 'sessionToggle.stateLoading'
    : status === 'error' ? 'sessionToggle.stateError' : 'sessionToggle.stateUnavailable');
}

export function SessionToggle(props: ToggleProps) {
  const { sessionId, useSession, useSessions } = props;
  const addressedChild = useSession(snapshot => snapshot.subagent !== null);
  const listedChild = useSessions(state => state.byId[sessionId]?.origin === 'subagent');
  if (addressedChild || listedChild) return null;
  return <RootSessionSummary key={sessionId} {...props} />;
}

function RootSessionSummary({ sessionId, form, locked, openPane, t }: ToggleProps) {
  const [snapshot] = useConfigSnapshot(form);
  const value = snapshot.status === 'ready' ? snapshot.value : undefined;
  let stateText: string;
  let enabled = false;
  if (value === undefined) {
    stateText = stateTextOf(snapshot.status, t);
  } else {
    const fallback = typeof value.enabled === 'boolean' ? value.enabled : DEFAULT_ENABLED;
    enabled = enabledFor(value.sessionOverrides, fallback, sessionId);
    stateText = t(enabled ? 'sessionToggle.stateOn' : 'sessionToggle.stateOff');
  }
  const label = t('sessionToggle.label');

  return (
    <button
      type="button"
      role="menuitem"
      className="dsh-judge-summary"
      data-model-menu-pane={MODEL_PANE_KEY}
      disabled={locked || value === undefined}
      onClick={() => { openPane({ key: MODEL_PANE_KEY, title: label }); }}
    >
      <span className="dsh-judge-summary-label">{label}</span>
      <span className="dsh-judge-summary-state" data-enabled={enabled || undefined}>{stateText}</span>
      <IconChevronRightOutlineRegular className="dsh-judge-summary-chevron" aria-hidden="true" />
    </button>
  );
}

export function SessionPane(props: PaneProps) {
  const { sessionId, useSession, useSessions } = props;
  const addressedChild = useSession(snapshot => snapshot.subagent !== null);
  const listedChild = useSessions(state => state.byId[sessionId]?.origin === 'subagent');
  if (addressedChild || listedChild) return null;
  return <RootSessionPane key={sessionId} {...props} />;
}

function RootSessionPane(
  { sessionId, form, locked, reportFailure, dismiss, t, openBundle }: PaneProps,
) {
  const [snapshot, setSnapshot] = useConfigSnapshot(form);
  const [pending, setPending] = useState(false);
  const descriptionId = useId();
  const value = snapshot.status === 'ready' ? snapshot.value : undefined;
  const fallback = value !== undefined && typeof value.enabled === 'boolean' ? value.enabled : DEFAULT_ENABLED;
  const enabled = value === undefined ? false : enabledFor(value.sessionOverrides, fallback, sessionId);
  const summary = value === undefined
    ? stateTextOf(snapshot.status, t)
    : policySummary(value, t);
  const paneDescription = t(value?.takeoverMode === 'fixed'
    ? 'sessionToggle.paneDescriptionFixed' : 'sessionToggle.paneDescription');

  async function select(next: boolean) {
    if (value === undefined || locked || pending || !snapshot.writable) return;
    setPending(true);
    try {
      const path = ['sessionOverrides', sessionId];
      const base = snapshot.base as { sessionOverrides?: unknown } | null | undefined;
      const afterUnset = enabledFor(base?.sessionOverrides, fallback, sessionId);
      const accepted = await form.mutate([next === fallback && next === afterUnset
        ? { op: 'unset', path }
        : { op: 'set', path, value: next }], snapshot.revision);
      if (!accepted) reportFailure(t('sessionToggle.failed'));
    } catch {
      reportFailure(t('sessionToggle.failed'));
    } finally {
      setSnapshot(form.getSnapshot());
      setPending(false);
    }
  }

  return (
    <div className="dsh-judge-pane">
      <div className="dsh-judge-pane-row">
        <span className="dsh-judge-pane-label">{t('sessionToggle.label')}</span>
        <Switch
          className="dsh-judge-pane-toggle"
          checked={enabled}
          disabled={locked || pending || value === undefined || !snapshot.writable}
          label={t('sessionToggle.label')}
          onChange={select}
          autoFocus
          describedBy={descriptionId}
        />
      </div>
      <p className="dsh-judge-pane-summary">{summary}</p>
      <p id={descriptionId} className="dsh-judge-pane-desc">{paneDescription}</p>
      {typeof openBundle === 'function' && (
        <div className="dsh-judge-pane-action">
          <button
            type="button"
            className="dsh-judge-pane-config"
            aria-label={t('sessionToggle.configureLabel')}
            onClick={() => { dismiss(); openBundle(BUNDLE_NAME); }}
          >{t('sessionToggle.configure')}</button>
        </div>
      )}
    </div>
  );
}
