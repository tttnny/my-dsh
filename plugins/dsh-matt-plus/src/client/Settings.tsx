import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Switch } from '@deepseek-ai/dsh-client-ui-primitives';
import type { ConfigForm } from './config-form.ts';
import { GRILLING_FIELD, grillingEnabled } from '../grilling-settings.ts';

export type Translate = (key: string) => string;

export function MattPlusCard({ t, form }: { t: Translate; form: ConfigForm }): ReactNode {
  const [snapshot, setSnapshot] = useState(() => form.getSnapshot());
  const [failure, setFailure] = useState<string | undefined>(undefined);
  const [writing, setWriting] = useState(false);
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
  const settle = (message: string | undefined): void => {
    setWriting(false);
    setFailure(message);
  };
  const write = (next: boolean): void => {
    setWriting(true);
    form.set(GRILLING_FIELD, next).then(
      (saved) => { settle(saved ? undefined : t('card.writeFailed')); },
      () => { settle(t('card.writeFailed')); },
    );
  };

  return (
    <div className="dsg-settings">
      <div className="dsg-settingsRows">
        <div className="dsg-settingsRow">
          <div className="dsg-settingsInfo">
            <div className="dsg-settingsTitle">{t('card.grilling')}</div>
            <div className="dsg-settingsHint">{t('card.grillingHint')}</div>
          </div>
          <div className="dsg-settingsField">
            <Switch
              label={t('card.grilling')}
              checked={grillingEnabled(value)}
              disabled={readOnly || writing}
              onChange={write}
            />
          </div>
        </div>
      </div>
      {failure === undefined ? null : <p className="dsg-settingsError">{failure}</p>}
      <p className="dsg-settingsNote">{t('card.note')}</p>
    </div>
  );
}
