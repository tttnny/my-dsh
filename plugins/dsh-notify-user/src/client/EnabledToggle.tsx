import { useEffect, useState } from 'react';
import type { ReactElement } from 'react';
import { Button, IconInfoOutlineRegular, Switch, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives';
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots';
import type {} from '@deepseek-ai/dsh-client-ui-model-selection/client';
import type {} from '@deepseek-ai/dsh-client-ui-session/client';
import {
  enabledFor,
  overridesAfterWrite,
  readConfig,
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
  return <RootEnabledToggle {...props} />;
}

function RootEnabledToggle(
  { sessionId, form, locked, reportFailure, t }: EnabledToggleProps,
): ReactElement | null {
  const [config, setConfig] = useState(() => readConfig(form));
  const [pending, setPending] = useState(false);

  useEffect(() => {
    const sync = (): void => { setConfig(readConfig(form)); };
    sync();
    return form.subscribe(sync);
  }, [form]);

  if (config === undefined) return null;

  const enabled = enabledFor(config.sessionOverrides, config.defaultEnabled, sessionId);

  const select = (next: boolean): void => {
    const overrides = overridesAfterWrite(config.sessionOverrides, sessionId, next, config.defaultEnabled);
    if (overrides === config.sessionOverrides) return;
    setConfig({ ...config, sessionOverrides: overrides });
    setPending(true);
    void form.set('sessionOverrides', overrides).then(
      (accepted) => {
        if (!accepted) {
          setConfig(readConfig(form));
          reportFailure(t('toggle.failed'));
        }
      },
      () => {
        setConfig(readConfig(form));
        reportFailure(t('toggle.failed'));
      },
    ).finally(() => { setPending(false); });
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
        checked={enabled}
        disabled={locked || pending}
        label={t('toggle.label')}
        onChange={select}
      />
    </div>
  );
}
