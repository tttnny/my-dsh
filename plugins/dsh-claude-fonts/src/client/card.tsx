import { useEffect, useId, useState, type ReactElement } from 'react';
import {
  FONT_CONFIG_KEYS, normalizeFontConfig, type FontConfigKey,
} from '../shared/config.ts';

export interface ConfigFormSnapshot {
  readonly status: 'loading' | 'ready' | 'unavailable';
  readonly value?: unknown;
  readonly writable?: boolean;
  readonly revision?: number;
}

export interface ConfigForm {
  getSnapshot(): ConfigFormSnapshot;
  subscribe(listener: () => void): () => void;
  set(field: string, value: unknown): Promise<boolean>;
}

type Translate = (key: string) => string;
type Failed = Partial<Record<FontConfigKey, boolean>>;
type Pending = Partial<Record<FontConfigKey, boolean>>;

export interface FontCardProps {
  readonly t: Translate;
  readonly form: ConfigForm;
}

export function FontCard({ t, form }: FontCardProps): ReactElement {
  const titleId = useId();
  const sampleTitleId = useId();
  const [snapshot, setSnapshot] = useState(() => form.getSnapshot());
  const [pending, setPending] = useState<Pending>({});
  const [failed, setFailed] = useState<Failed>({});

  const sync = (): void => {
    const next = form.getSnapshot();
    setSnapshot(next);
    const saved = normalizeFontConfig(next.value);
    setPending((previous) => {
      const remaining: Pending = { ...previous };
      let changed = false;
      for (const key of FONT_CONFIG_KEYS) {
        if (remaining[key] !== undefined && remaining[key] === saved[key]) {
          delete remaining[key];
          changed = true;
        }
      }
      return changed ? remaining : previous;
    });
  };

  useEffect(() => {
    sync();
    return form.subscribe(sync);
  }, [form]);

  if (snapshot.status === 'unavailable') {
    return <p className="dsh-cf-state">{t('state.unavailable')}</p>;
  }

  const saved = normalizeFontConfig(snapshot.value);
  const current = { ...saved, ...pending };
  const busy = Object.keys(pending).length > 0;
  const disabled = snapshot.status !== 'ready' || snapshot.writable === false || busy;
  const failedKeys = FONT_CONFIG_KEYS.filter((key) => failed[key] !== undefined);

  const write = (entries: readonly (readonly [FontConfigKey, boolean])[]): void => {
    if (entries.length === 0) return;
    setFailed({});
    setPending((previous) => {
      const next: Pending = { ...previous };
      for (const [key, value] of entries) next[key] = value;
      return next;
    });
    for (const [key, value] of entries) {
      const settle = (ok: boolean): void => {
        setPending((previous) => {
          if (previous[key] !== value) return previous;
          const next: Pending = { ...previous };
          delete next[key];
          return next;
        });
        if (!ok) setFailed((previous) => ({ ...previous, [key]: value }));
      };
      form.set(key, value).then(settle, () => { settle(false); });
    }
  };

  const toggle = (key: FontConfigKey): void => {
    write([[key, !current[key]]]);
  };

  const switchRow = (key: FontConfigKey, hintKey?: string): ReactElement => {
    const hintId = hintKey === undefined ? undefined : `${titleId}-${key}-hint`;
    return (
      <div className="dsh-cf-row" key={key}>
        <div className="dsh-cf-row-text">
          <div className="dsh-cf-row-title">{t(`field.${key}`)}</div>
          {hintKey !== undefined && <p className="dsh-cf-row-hint" id={hintId}>{t(hintKey)}</p>}
        </div>
        <div className="dsh-cf-row-field">
          <button
            type="button"
            role="switch"
            aria-checked={current[key]}
            aria-label={t(`field.${key}`)}
            aria-describedby={hintId}
            className="dsh-cf-switch"
            data-config-key={key}
            disabled={disabled}
            onClick={() => { toggle(key); }}
          >
            <span className="dsh-cf-thumb" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="dsh-cf-form">
      <section className="dsh-cf-group" aria-labelledby={titleId}>
        <h3 className="dsh-cf-title" id={titleId}>{t('title')}</h3>
        <p className="dsh-cf-hint">{t('hint.savedFonts')}</p>
        <div className="dsh-cf-card">
          {switchRow('serif')}
          {switchRow('sans')}
          {switchRow('mono')}
          {switchRow('preload', 'hint.preload')}
          {failedKeys.length > 0 && (
            <div className="dsh-cf-alert">
              <p role="alert">{t('state.saveFailed')}</p>
              <button
                type="button"
                className="dsh-cf-retry"
                disabled={busy || snapshot.writable === false}
                onClick={() => { write(failedKeys.map((key) => [key, failed[key] as boolean] as const)); }}
              >
                {t('action.retry')}
              </button>
            </div>
          )}
        </div>
      </section>
      <section className="dsh-cf-sample-section" aria-labelledby={sampleTitleId}>
        <h3 className="dsh-cf-title" id={sampleTitleId}>{t('preview.title')}</h3>
        <div className="dsh-cf-sample">
          <p className="dsh-cf-sample-line dsh-cf-sample-prose">{t('preview.prose')}</p>
          <p className="dsh-cf-sample-line dsh-cf-sample-ui">{t('preview.ui')}</p>
          <p className="dsh-cf-sample-line dsh-cf-sample-code">{t('preview.code')}</p>
        </div>
      </section>
    </div>
  );
}
