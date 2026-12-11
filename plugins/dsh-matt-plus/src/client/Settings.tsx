import { useEffect, useId, useState } from 'react';
import type { ReactNode } from 'react';
import type { ConfigForm } from './config-form.ts';
import { GRILLING_FIELD, grillingEnabled } from '../grilling-settings.ts';

export type Translate = (key: string) => string;

export function MattPlusCard({ t, form }: { t: Translate; form: ConfigForm }): ReactNode {
  const id = useId();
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
        <p>{t('card.unavailable')}</p>
      </div>
    );
  }

  const checked = grillingEnabled(snapshot.value ?? {});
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
      <div className="dsg-settingsRow">
        <label htmlFor={id}>{t('card.grilling')}</label>
        <button
          id={id}
          className="dsg-settingsSwitch"
          type="button"
          role="switch"
          aria-checked={checked}
          aria-describedby={`${id}-hint`}
          disabled={readOnly || writing}
          onClick={() => { write(!checked); }}
        >
          <span />
        </button>
      </div>
      <p id={`${id}-hint`}>{t('card.grillingHint')}</p>
      {failure === undefined ? null : <p role="alert">{failure}</p>}
    </div>
  );
}
