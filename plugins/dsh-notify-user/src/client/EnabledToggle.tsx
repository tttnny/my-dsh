import { useEffect, useId, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, IconInfoOutlineRegular, Switch, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives';
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots';
import type {} from '@deepseek-ai/dsh-client-ui-model-selection/client';
import type {} from '@deepseek-ai/dsh-client-ui-session/client';
import {
  enabledFor,
  readConfig,
  writeSessionEnabled,
  type ConfigForm,
} from './config.js';
import { NS } from './locales.js';


type EnabledToggleProps = PropsRuntime<'conversation.input.model.options'>
  & PropsLocale<typeof NS>
  & { form: ConfigForm };

export function EnabledToggle(props: EnabledToggleProps): ReactElement | null {
  const { sessionId, useSession, useSessions } = props;
  const addressedChild = useSession(snapshot => snapshot.subagent !== null);
  const listedChild = useSessions(state => state.byId[sessionId]?.origin === 'subagent');
  if (addressedChild || listedChild) return null;
  return <RootEnabledToggle key={sessionId} {...props} />;
}

function RootEnabledToggle(
  { sessionId, form, locked, reportFailure, t }: EnabledToggleProps,
): ReactElement | null {
  const [snapshot, setSnapshot] = useState(() => form.getSnapshot());
  const [pending, setPending] = useState<boolean>();
  const helpId = useId();

  useEffect(() => {
    const sync = (): void => { setSnapshot(form.getSnapshot()); };
    sync();
    return form.subscribe(sync);
  }, [form]);

  if (snapshot.status === 'unavailable') return null;
  const config = readConfig(snapshot);
  const hint = config === undefined ? t('toggle.loading') : snapshot.writable ? undefined : t('toggle.readOnly');
  const enabled = config === undefined ? undefined : enabledFor(config.sessionOverrides, config.defaultEnabled, sessionId);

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
    <>
      <div className="dsh-notify-toggle-row">
        <span className="dsh-notify-toggle-label">
          <span>{t('toggle.label')}</span>
          <Tooltip label={t('toggle.description')} side="top" delayMs={300} maxWidth={300} portal openOnClick>
            <Button variant="ghost" size="sm" className="dsh-notify-toggle-info" aria-label={t('toggle.infoLabel')}>
              <IconInfoOutlineRegular size={11} aria-hidden="true" />
            </Button>
          </Tooltip>
        </span>
        {enabled === undefined ? <span className="dsh-notify-toggle-placeholder" aria-hidden="true" /> : (
          <Switch
            className="dsh-notify-toggle-switch"
            checked={snapshot.writable ? pending ?? enabled : enabled}
            disabled={locked || !snapshot.writable || pending !== undefined}
            describedBy={hint === undefined ? undefined : helpId}
            label={t('toggle.label')}
            onChange={select}
          />
        )}
      </div>
      {hint === undefined ? null : <div className="dsh-notify-toggle-hint" id={helpId} role="status">{hint}</div>}
    </>
  );
}
