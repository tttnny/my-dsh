import { Fragment, useEffect, useState } from 'react';
import * as React from 'react';
import { Switch } from '@deepseek-ai/dsh-client-ui-primitives';
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots';
import { readSettings, type ConfigForm } from './binding.ts';
import { INLINE_CODE_CHILDREN, SWITCHES, defaultConfig, type Config, type Toggle } from './schema.ts';
import { NS } from './locales.ts';

type Translate = (key: string) => string;

const INLINE_CHILDREN = INLINE_CODE_CHILDREN
  .map((key) => SWITCHES.find((field) => field.key === key))
  .filter((field): field is Toggle => field !== undefined);

const TOP_LEVEL = SWITCHES.filter((field) => !INLINE_CODE_CHILDREN.includes(field.key));

function Row({ title, hint, children }: {
  title: string;
  hint?: string | undefined;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="dsh-np-row">
      <div className="dsh-np-row-info">
        <div className="dsh-np-row-title">{title}</div>
        {hint !== undefined && <div className="dsh-np-row-hint">{hint}</div>}
      </div>
      <div className="dsh-np-row-field">{children}</div>
    </div>
  );
}

export function NativePlusCard(
  props: PropsRuntime<'plugins.bundle.config'> & PropsLocale<typeof NS> & { form: ConfigForm },
): React.ReactElement {
  const { form } = props;
  const t: Translate = (key: string) => (props as unknown as { t: (k: string) => string }).t(key);
  const [settings, setSettings] = useState<Config | undefined>(() => readSettings(form));
  const [available, setAvailable] = useState(() => form.getSnapshot().status !== 'unavailable');

  useEffect(() => {
    const sync = (): void => {
      setSettings(readSettings(form));
      setAvailable(form.getSnapshot().status !== 'unavailable');
    };
    sync();
    return form.subscribe(sync);
  }, [form]);

  if (!available) {
    return <div className="dsh-np-card"><div className="dsh-np-empty">{t('state.unavailable')}</div></div>;
  }

  const current: Config = settings ?? defaultConfig();
  const write = (key: string, next: boolean): void => { void form.set(key, next); };

  return (
    <div className="dsh-np-card">
      <div className="dsh-np-rows">
        {TOP_LEVEL.map((field) => (
          <Fragment key={field.key}>
            <Row
              title={t(field.label)}
              hint={field.hint === undefined ? undefined : t(field.hint)}
            >
              <Switch label={t(field.label)} checked={current[field.key] === true}
                onChange={(next: boolean) => { write(field.key, next) }} />
            </Row>
            {field.key === 'inlineCode' && current.inlineCode === true && (
              <div className="dsh-np-subrows">
                {INLINE_CHILDREN.map((child) => (
                  <Row key={child.key} title={t(child.label)}>
                    <Switch label={t(child.label)} checked={current[child.key] === true}
                      onChange={(next: boolean) => { write(child.key, next) }} />
                  </Row>
                ))}
              </div>
            )}
          </Fragment>
        ))}
      </div>
      <div className="dsh-np-note">{t('note.scope')}</div>
    </div>
  );
}
