import { useEffect, useState } from 'react';
import { IconCheckOutlineRegular, IconChevronRightOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives';
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots';
import type {} from '@deepseek-ai/dsh-client-ui-model-selection/client';
import type {} from '@deepseek-ai/dsh-client-ui-session/client';
import type { ConfigForm } from '@deepseek-ai/dsh-client-ui-settings/client';
import { BUNDLE_NAME, DEFAULT_TAKEOVER_MODE, type TakeoverMode } from '../contract.ts';
import { DEFAULT_ENABLED, SESSION_CHOICES, resolveSessionChoice, type SessionChoice } from '../enablement.ts';
import { NS } from './locales.ts';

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

function modeOf(value: Record<string, unknown>): TakeoverMode {
  return value.takeoverMode === 'fixed' ? 'fixed'
    : value.takeoverMode === 'pstack' ? 'pstack' : DEFAULT_TAKEOVER_MODE;
}

function fallbackChoiceOf(value: Record<string, unknown>): SessionChoice {
  return (typeof value.enabled === 'boolean' ? value.enabled : DEFAULT_ENABLED) ? modeOf(value) : 'off';
}

function choiceOf(value: Record<string, unknown>, sessionId: string): SessionChoice {
  return resolveSessionChoice({ overrides: value.sessionOverrides, enabled: typeof value.enabled === 'boolean' ? value.enabled : DEFAULT_ENABLED,
    mode: modeOf(value), forceRoute: true, sessionId }).choice;
}

function choiceText(choice: SessionChoice, t: Translate): string {
  return choice === 'off' ? t('sessionToggle.stateOff') : t(`takeoverMode.${choice}`);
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
  let active = false;
  if (value === undefined) {
    stateText = stateTextOf(snapshot.status, t);
  } else {
    const choice = choiceOf(value, sessionId);
    active = choice !== 'off';
    stateText = choiceText(choice, t);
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
      <span className="dsh-judge-summary-state" data-enabled={active || undefined}>{stateText}</span>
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
  { sessionId, form, locked, reportFailure, dismiss, t, openBundle, useSession }: PaneProps,
) {
  const [snapshot, setSnapshot] = useConfigSnapshot(form);
  const [pending, setPending] = useState<SessionChoice | null>(null);
  const canSwitch = useSession(snapshot => snapshot.blank === true
    && snapshot.promptAttempted !== true
    && snapshot.running !== true
    && snapshot.inbox?.hasUnsettled !== true);
  const value = snapshot.status === 'ready' ? snapshot.value : undefined;
  const choice = value === undefined ? undefined : choiceOf(value, sessionId);

  async function select(next: SessionChoice) {
    if (!canSwitch || value === undefined || locked || pending !== null || !snapshot.writable) return;
    if (next === choice) { dismiss(); return; }
    setPending(next);
    let accepted = false;
    try {
      const path = ['sessionOverrides', sessionId];
      const base = snapshot.base as { sessionOverrides?: unknown } | null | undefined;
      const afterUnset = resolveSessionChoice({ overrides: base?.sessionOverrides,
        enabled: typeof value.enabled === 'boolean' ? value.enabled : DEFAULT_ENABLED, mode: modeOf(value), forceRoute: true, sessionId }).choice;
      accepted = await form.mutate([next === fallbackChoiceOf(value) && next === afterUnset
        ? { op: 'unset', path }
        : { op: 'set', path, value: next }], snapshot.revision);
      if (!accepted) reportFailure(t('sessionToggle.failed'));
    } catch {
      reportFailure(t('sessionToggle.failed'));
    } finally {
      setSnapshot(form.getSnapshot());
      setPending(null);
      if (accepted) dismiss();
    }
  }

  return (
    <div className="dsh-judge-pane">
      {!canSwitch && <p className="dsh-judge-pane-note" role="note">{t('sessionToggle.lockedAfterStart')}</p>}
      <div className="dsh-judge-pane-choices" role="group" aria-label={t('sessionToggle.label')}>
        {SESSION_CHOICES.map(option => {
          const selected = option === choice;
          return (
            <button
              key={option}
              type="button"
              role="menuitemradio"
              aria-checked={selected}
              className="dsh-judge-pane-choice"
              data-choice={option}
              disabled={locked || pending !== null || value === undefined || !snapshot.writable || !canSwitch}
              autoFocus={selected}
              onClick={() => { void select(option); }}
            >
              <span className="dsh-judge-pane-choice-label">{choiceText(option, t)}</span>
              {selected && <IconCheckOutlineRegular className="dsh-judge-pane-choice-check" aria-hidden="true" />}
            </button>
          );
        })}
      </div>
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
