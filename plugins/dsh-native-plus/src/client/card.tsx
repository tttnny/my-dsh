import { useEffect, useState } from 'react';
import * as React from 'react';
import { Input, Switch } from '@deepseek-ai/dsh-client-ui-primitives';
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots';
import { readSettings, type ConfigForm } from './binding.ts';
import { FIELDS, SWITCHES, defaultConfig, type Field } from './schema.ts';
import { NS } from './locales.ts';

type Translate = (key: string) => string;

type Value = string | number | boolean;

function valueOf(settings: Record<string, Value>, key: string): Value {
  return settings[key] ?? '';
}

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

function NumberControl({ field, value, onCommit }: {
  field: Field;
  value: number;
  onCommit: (next: number) => void;
}): React.ReactElement {
  const [text, setText] = useState(String(value));
  useEffect(() => { setText(String(value)) }, [value]);
  const commit = (): void => {
    const parsed = Number(text);
    if (!Number.isFinite(parsed)) { setText(String(value)); return; }
    const clamped = Math.min(field.max, Math.max(field.min, Math.round(parsed / field.step) * field.step));
    setText(String(clamped));
    if (clamped !== value) onCommit(clamped);
  };
  return (
    <>
      <input
        type="range"
        className="dsh-np-slider"
        min={field.min}
        max={field.max}
        step={field.step}
        value={value}
        aria-label={field.label}
        onChange={(event) => { onCommit(Number(event.currentTarget.value)) }}
      />
      <Input
        className="dsh-np-number"
        type="number"
        inputMode="decimal"
        min={field.min}
        max={field.max}
        step={field.step}
        value={text}
        aria-label={field.label}
        onChange={(event: React.ChangeEvent<HTMLInputElement>) => { setText(event.target.value) }}
        onBlur={commit}
        onKeyDown={(event: React.KeyboardEvent<HTMLInputElement>) => {
          if (event.key === 'Enter') { event.currentTarget.blur(); }
        }}
      />
      <span className="dsh-np-unit">{field.unit}</span>
    </>
  );
}

export function NativePlusCard(
  props: PropsRuntime<'plugins.bundle.config'> & PropsLocale<typeof NS> & { form: ConfigForm },
): React.ReactElement {
  const { form } = props;
  const t: Translate = (key: string) => (props as unknown as { t: (k: string) => string }).t(key);
  const [settings, setSettings] = useState<Record<string, Value> | undefined>(() => readSettings(form));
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

  const current: Record<string, Value> = settings ?? defaultConfig();
  const write = (key: string, next: Value): void => { void form.set(key, next); };

  return (
    <div className="dsh-np-card">
      <div className="dsh-np-rows">
        {SWITCHES.map((field) => (
          <Row key={field.key} title={t(field.label)}>
            <Switch label={t(field.label)} checked={current[field.key] === true}
              onChange={(next: boolean) => { write(field.key, next) }} />
          </Row>
        ))}
        {FIELDS.map((field) => (
          <Row
            key={field.key}
            title={t(field.label)}
            hint={field.hint === undefined ? undefined : t(field.hint)}
          >
            <NumberControl
              field={field}
              value={Number(valueOf(current, field.key))}
              onCommit={(next) => { write(field.key, next) }}
            />
          </Row>
        ))}
      </div>
      <div className="dsh-np-note">{t('note.scope')}</div>
    </div>
  );
}
