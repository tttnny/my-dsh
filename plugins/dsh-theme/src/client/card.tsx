import { Fragment, useMemo, useState, useSyncExternalStore, type ReactElement } from 'react';
import { Button, MarkdownText, Menu } from '@deepseek-ai/dsh-client-ui-primitives';
import { ConfigError, ConfigGroup, ConfigPage, ConfigRow, ConfigSwitch } from '../../../../tools/ui/config-page.js';
import { BEHAVIOR_ENHANCEMENT_KEYS, CHAT_ENHANCEMENT_KEYS, DEFAULT_THEME_CONFIG, FONT_PRESETS, PALETTES, configWriteOps, normalizeThemeConfig, resetConfigOps, type ThemeConfig } from '../shared/config.ts';
import { projectSettings } from './conversation/settings.ts';
import type { PreviewDegradeReason, PreviewStatus } from './sidebar/preview-status.ts';
import type { SnapshotSource } from './sidebar/workspace-activity.ts';
import type { Translate } from './locales.ts';

export interface ConfigFormSnapshot {
  readonly status: 'loading' | 'ready' | 'unavailable';
  readonly value?: unknown;
  readonly writable?: boolean;
  readonly revision?: number;
}

type ConfigOp = { op: 'set'; path: readonly string[]; value: unknown };

export interface ConfigForm {
  getSnapshot(): ConfigFormSnapshot;
  subscribe(listener: () => void): () => void;
  set?(field: string, value: unknown): Promise<boolean>;
  mutate?(ops: readonly ConfigOp[]): Promise<boolean>;
}

type BooleanField = keyof Pick<ThemeConfig, 'blocks' | 'codeBlocks' | 'bubbles' | 'changedFiles' | 'headerTabs' | 'workspaceActivity' | 'hoverPreview'>;

const SWITCH_COPY: Readonly<Record<BooleanField, readonly [string, string]>> = {
  blocks: ['field.blocks', 'hint.blocks'],
  codeBlocks: ['field.codeBlocks', 'hint.codeBlocks'],
  bubbles: ['field.bubbles', 'hint.bubbles'],
  changedFiles: ['field.changedFiles', 'hint.changedFiles'],
  headerTabs: ['field.headerTabs', 'hint.headerTabs'],
  workspaceActivity: ['workspaceActivity.label', 'workspaceActivity.hint'],
  hoverPreview: ['hoverPreview.label', 'hoverPreview.hint'],
};

const PREVIEW_IMAGE_SRC = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='48' height='32'%3E%3Crect width='48' height='32' rx='4' fill='%23c6d4ec'/%3E%3C/svg%3E";

async function runMutate(form: ConfigForm, ops: readonly ConfigOp[]): Promise<boolean> {
  if (typeof form.mutate === 'function') return form.mutate(ops);
  if (typeof form.set !== 'function') return false;
  const results = await Promise.all(ops.map((item) => form.set?.(item.path.join('.'), item.value) ?? Promise.resolve(false)));
  return results.every(Boolean);
}

function degradeMessage(reason: PreviewDegradeReason, t: Translate): string {
  switch (reason) {
    case 'slot-api': return t('preview.degraded.slotApi');
    case 'slot-entries': return t('preview.degraded.slotEntries');
    case 'slot-entry': return t('preview.degraded.slotEntry');
    case 'slot-writable': return t('preview.degraded.slotWritable');
    case 'slot-bump': return t('preview.degraded.slotBump');
    case 'anchor': return t('preview.degraded.anchor');
  }
}

function ChoiceSelect<T extends string>({ label, describedBy, value, ids, labelKey, disabled, onChange, t }: {
  readonly label: string;
  readonly describedBy?: string;
  readonly value: T;
  readonly ids: readonly T[];
  readonly labelKey: string;
  readonly disabled: boolean;
  readonly onChange: (value: T) => void;
  readonly t: Translate;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const options = ids.map((id) => ({ id, label: t(`${labelKey}.${id}`) }));
  const current = t(`${labelKey}.${value}`);
  return (
    <Menu
      className="my-dsh-choice"
      open={open && !disabled}
      anchor={(
        <Button variant="outline" size="sm" className="my-dsh-menu" disabled={disabled} aria-label={`${label} · ${current}`}
          aria-describedby={describedBy} aria-haspopup="menu" aria-expanded={open && !disabled}
          onClick={() => setOpen(!open)}>
          <span>{current}</span>
        </Button>
      )}
      items={options}
      selectedId={value}
      onSelect={(id) => {
        setOpen(false);
        if (!disabled && id !== value) onChange(id as T);
      }}
      onClose={() => setOpen(false)}
      autoFocus
      portal
      minWidthFromAnchor
    />
  );
}

export interface ThemeSettingsCardProps {
  readonly t: Translate;
  readonly form: ConfigForm;
  readonly preview?: SnapshotSource<PreviewStatus>;
}

const IDLE_PREVIEW_STATE: PreviewStatus = Object.freeze({ state: 'idle' });

const IDLE_PREVIEW: SnapshotSource<PreviewStatus> = {
  getSnapshot: () => IDLE_PREVIEW_STATE,
  subscribe: () => () => {},
};

export function ThemeSettingsCard({ t, form, preview }: ThemeSettingsCardProps): ReactElement {
  const snapshot = useSyncExternalStore(listener => form.subscribe(listener), () => form.getSnapshot());
  const [failed, setFailed] = useState<Record<string, readonly ConfigOp[] | undefined>>({});
  const previewStore = preview ?? IDLE_PREVIEW;
  const previewStatus = useSyncExternalStore(listener => previewStore.subscribe(listener), () => previewStore.getSnapshot());
  const labels = useMemo(() => ({ code: { copyLabel: t('preview.copy'), copiedLabel: t('preview.copied') }, footnotes: t('preview.footnotes') }), [t]);

  if (snapshot.status === 'unavailable') {
    return <p className="dsh-cf-state">{t('state.unavailable')}</p>;
  }

  const config = normalizeThemeConfig(snapshot.value);
  const editable = snapshot.status === 'ready' && snapshot.writable !== false;
  const disabled = !editable;
  const isDefault = (Object.keys(DEFAULT_THEME_CONFIG) as (keyof ThemeConfig)[])
    .every((key) => config[key] === DEFAULT_THEME_CONFIG[key]);

  const writeOps = (key: string, ops: readonly ConfigOp[]): void => {
    if (!editable) return;
    setFailed((previous) => {
      const next = { ...previous };
      delete next[key];
      return next;
    });
    void runMutate(form, ops).then((ok) => {
      if (!ok) setFailed((previous) => ({ ...previous, [key]: ops }));
    });
  };
  const field = (key: BooleanField) => (
    <ConfigSwitch
      key={key}
      field={key}
      label={t(SWITCH_COPY[key][0])}
      hint={t(SWITCH_COPY[key][1])}
      checked={config[key]}
      disabled={disabled}
      onChange={(next) => { writeOps(key, configWriteOps(key, next)); }}
    />
  );
  const errorFor = (key: string): ReactElement | null => {
    const ops = failed[key];
    if (ops === undefined) return null;
    return (
      <ConfigError
        message={t('state.saveFailed')}
        retryLabel={t('action.retry')}
        disabled={disabled}
        onRetry={() => { writeOps(key, ops); }}
      />
    );
  };
  const previewAttributes = Object.fromEntries(
    Object.entries(projectSettings(config).attributes).filter(([, value]) => value !== null),
  );

  return (
    <ConfigPage wide>
      {snapshot.status === 'ready' && snapshot.writable === false && (
        <p className="dsh-cf-state" role="status">{t('state.readOnly')}</p>
      )}
      <div className="dsh-cf-toolbar">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={disabled || isDefault}
          onClick={() => { writeOps('reset', resetConfigOps()); }}
        >{t('action.resetDefault')}</Button>
      </div>
      {errorFor('reset')}
      <ConfigGroup title={t('appearance.title')}>
        <ConfigRow label={t('field.palette')} field="palette">
          {({ label, describedBy }) => (
            <ChoiceSelect
              label={label}
              describedBy={describedBy}
              ids={PALETTES}
              labelKey="palette"
              value={config.palette}
              disabled={disabled}
              onChange={(next) => { writeOps('palette', [{ op: 'set', path: ['palette'], value: next }]); }}
              t={t}
            />
          )}
        </ConfigRow>
        {errorFor('palette')}
        <ConfigRow label={t('field.fontPreset')} field="fontPreset">
          {({ label, describedBy }) => (
            <ChoiceSelect
              label={label}
              describedBy={describedBy}
              ids={FONT_PRESETS}
              labelKey="fontPreset"
              value={config.fontPreset}
              disabled={disabled}
              onChange={(next) => { writeOps('fontPreset', [{ op: 'set', path: ['fontPreset'], value: next }]); }}
              t={t}
            />
          )}
        </ConfigRow>
        <div className="dsh-cf-sample">
          <p className="dsh-cf-sample-line">{t('preview.fontSample')}</p>
        </div>
        {errorFor('fontPreset')}
      </ConfigGroup>
      <ConfigGroup title={t('conv.chatTitle')}>
        <div className="dsh-cf-enhance-grid" data-enhance-group="chat">
          {CHAT_ENHANCEMENT_KEYS.map((key) => (
            <Fragment key={key}>
              {field(key)}
              {errorFor(key)}
            </Fragment>
          ))}
        </div>
      </ConfigGroup>
      <ConfigGroup title={t('conv.behaviorTitle')}>
        {BEHAVIOR_ENHANCEMENT_KEYS.map((key) => (
          <Fragment key={key}>
            {field(key)}
            {errorFor(key)}
          </Fragment>
        ))}
      </ConfigGroup>
      <ConfigGroup title={t('conv.previewTitle')}>
        <div className="dsh-np-preview" {...previewAttributes}>
          <MarkdownText text={t('preview.markdown')} labels={labels} />
          <div className="dsh-np-preview-blocks">
            <img className="dsh-np-preview-image" alt={t('preview.imageAlt')} width={48} height={32} src={PREVIEW_IMAGE_SRC} />
            <div data-changed-files="" data-single="true">
              <div>
                <span aria-hidden="true">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
                    <path d="M14 3H5v18h14V8l-5-5Zm0 0v5h5M8 13h8m-8 4h5" />
                  </svg>
                </span>
                <span>
                  <span>{t('preview.changedFiles')}</span>
                  <span>
                    <span>
                      <span>+12</span>
                      <span>-2</span>
                    </span>
                  </span>
                </span>
              </div>
            </div>
          </div>
        </div>
      </ConfigGroup>
      {previewStatus.state === 'degraded' && (
        <div role="status" className="dsh-sbp-settings-degraded">
          <div className="dsh-sbp-setting-label">{t('preview.degraded')}</div>
          <div className="dsh-sbp-setting-hint">{degradeMessage(previewStatus.reason, t)}</div>
        </div>
      )}
    </ConfigPage>
  );
}
