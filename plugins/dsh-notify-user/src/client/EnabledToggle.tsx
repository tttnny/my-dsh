import { useEffect, useState } from 'react';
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
  const [config, setConfig] = useState(() => readConfig(form.getSnapshot()));
  const [pending, setPending] = useState<boolean>();

  useEffect(() => {
    const sync = (): void => { setConfig(readConfig(form.getSnapshot())); };
    sync();
    return form.subscribe(sync);
  }, [form]);

  if (config === undefined) return null;

  const enabled = enabledFor(config.sessionOverrides, config.defaultEnabled, sessionId);

  const select = (next: boolean): void => {
    setPending(next);
    void writeSessionEnabled(form, sessionId, next).catch(() => false).then((accepted) => {
      setConfig(readConfig(form.getSnapshot()));
      if (!accepted) reportFailure(t('toggle.failed'));
    }).finally(() => { setPending(undefined); });
  };

  return (
    <div className="dsh-notify-toggle-row">
      <span className="dsh-notify-toggle-label">
        <span>{t('toggle.label')}</span>
        <Tooltip label={t('toggle.description')} side="top" delayMs={300} maxWidth={300} portal openOnClick>
          <Button variant="ghost" size="sm" className="dsh-notify-toggle-info" aria-label={t('toggle.infoLabel')}>
            <IconInfoOutlineRegular size={11} aria-hidden="true" />
          </Button>
        </Tooltip>
      </span>
      <Switch
        className="dsh-notify-toggle-switch"
        checked={pending ?? enabled}
        disabled={locked || pending !== undefined}
        label={t('toggle.label')}
        onChange={select}
      />
    </div>
  );
}
