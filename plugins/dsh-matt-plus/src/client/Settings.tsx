import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Switch } from '@deepseek-ai/dsh-client-ui-primitives';
import type { ConfigForm } from './config-form.ts';

export type Translate = (key: string) => string;

interface Row {
  key: string;
  label: string;
  hint: string;
}

export const ROWS: readonly Row[] = [
  { key: 'formTool', label: 'card.tool', hint: 'card.toolHint' },
  { key: 'grillingSkill', label: 'card.skill', hint: 'card.skillHint' },
];

export function MattPlusCard({ t, form }: { t: Translate; form: ConfigForm }): ReactNode {
  const [snapshot, setSnapshot] = useState(() => form.getSnapshot());
  const [failure, setFailure] = useState<string | undefined>(undefined);
  const [writing, setWriting] = useState<ReadonlySet<string>>(() => new Set());
  useEffect(() => {
    const sync = (): void => { setSnapshot(form.getSnapshot()); };
    sync();
    return form.subscribe(sync);
  }, [form]);

  if (snapshot.status === 'unavailable') {
    return (
      <div className="dsg-settings">
        <p className="dsg-settingsEmpty">{t('card.unavailable')}</p>
      </div>
    );
  }

  const value = snapshot.value ?? {};
  const readOnly = snapshot.status !== 'ready' || snapshot.writable === false;
  const settle = (key: string, message: string | undefined): void => {
    setWriting((current) => {
      const next = new Set(current);
      next.delete(key);
      return next;
    });
    setFailure(message);
  };
  const write = (key: string, next: boolean): void => {
    setWriting((current) => new Set(current).add(key));
    form.set(key, next).then(
      (saved) => { settle(key, saved ? undefined : t('card.writeFailed')); },
      () => { settle(key, t('card.writeFailed')); },
    );
  };

  return (
    <div className="dsg-settings">
      <div className="dsg-settingsRows">
        {ROWS.map((row) => (
          <div className="dsg-settingsRow" key={row.key}>
            <div className="dsg-settingsInfo">
              <div className="dsg-settingsTitle">{t(row.label)}</div>
              <div className="dsg-settingsHint">{t(row.hint)}</div>
            </div>
            <div className="dsg-settingsField">
              <Switch
                label={t(row.label)}
                checked={value[row.key] !== false}
                disabled={readOnly || writing.has(row.key)}
                onChange={(next) => { write(row.key, next); }}
              />
            </div>
          </div>
        ))}
      </div>
      {failure === undefined ? null : <p className="dsg-settingsError">{failure}</p>}
      <p className="dsg-settingsNote">{t('card.note')}</p>
    </div>
  );
}
