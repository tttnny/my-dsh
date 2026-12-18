import { ConfigPage, ConfigGroup, ConfigSwitch, ConfigError } from '../../../../tools/ui/config-page.js';
import { useEffect, useState, type ReactElement } from 'react';
import {
  THEME_CONFIG_KEYS, normalizeThemeConfig, type ThemeConfigKey,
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
type Failed = Partial<Record<ThemeConfigKey, boolean>>;
type Pending = Partial<Record<ThemeConfigKey, boolean>>;

export interface FontCardProps {
  readonly t: Translate;
  readonly form: ConfigForm;
}

export function FontCard({ t, form }: FontCardProps): ReactElement {
  const [snapshot, setSnapshot] = useState(() => form.getSnapshot());
  const [pending, setPending] = useState<Pending>({});
  const [failed, setFailed] = useState<Failed>({});

  const sync = (): void => {
    const next = form.getSnapshot();
    setSnapshot(next);
    const saved = normalizeThemeConfig(next.value);
    setPending((previous) => {
      const remaining: Pending = { ...previous };
      let changed = false;
      for (const key of THEME_CONFIG_KEYS) {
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

  const saved = normalizeThemeConfig(snapshot.value);
  const current = { ...saved, ...pending };
  const busy = Object.keys(pending).length > 0;
  const disabled = snapshot.status !== 'ready' || snapshot.writable === false || busy;
  const failedKeys = THEME_CONFIG_KEYS.filter((key) => failed[key] !== undefined);

  const write = (entries: readonly (readonly [ThemeConfigKey, boolean])[]): void => {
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

  const switchRow = (key: ThemeConfigKey, hintKey?: string) => (
    <ConfigSwitch
      field={key}
      label={t(`field.${key}`)}
      hint={hintKey && t(hintKey)}
      checked={current[key]}
      disabled={disabled || (!current.fonts && key !== 'fonts' && key !== 'warm')}
      onChange={(next) => { write([[key, next]]); }}
    />
  );

  return (
    <ConfigPage>
      <ConfigGroup title={t('theme.title')}>
        {switchRow('warm', 'hint.warm')}
      </ConfigGroup>
      <ConfigGroup title={t('title')} hint={t('hint.savedFonts')}>
        {switchRow('fonts')}
        {switchRow('serif')}
        {switchRow('sans')}
        {switchRow('mono')}
        {switchRow('preload', 'hint.preload')}
        {failedKeys.length > 0 && (
          <ConfigError
            message={t('state.saveFailed')}
            retryLabel={t('action.retry')}
            disabled={busy || snapshot.writable === false}
            onRetry={() => { write(failedKeys.map((key) => [key, failed[key] as boolean] as const)); }}
          />
        )}
      </ConfigGroup>
      <ConfigGroup title={t('preview.title')}>
        <div className="dsh-cf-sample">
          <p className="dsh-cf-sample-line dsh-cf-sample-prose">{t('preview.prose')}</p>
          <p className="dsh-cf-sample-line dsh-cf-sample-ui">{t('preview.ui')}</p>
          <p className="dsh-cf-sample-line dsh-cf-sample-code">{t('preview.code')}</p>
        </div>
      </ConfigGroup>
    </ConfigPage>
  );
}
