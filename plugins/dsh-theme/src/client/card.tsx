import { Fragment, useMemo, useState, useSyncExternalStore, type ReactElement } from 'react';
import { Button, MarkdownText, Menu } from '@deepseek-ai/dsh-client-ui-primitives';
import { ConfigError, ConfigGroup, ConfigPage, ConfigRow, ConfigSwitch } from '../../../../tools/ui/config-page.js';
import { CHAT_ENHANCEMENT_KEYS, FONT_PRESETS, GLOBAL_ENHANCEMENT_KEYS, PALETTES, TOP_ENHANCEMENT_KEYS, normalizeThemeConfig, type EnhancementKey } from '../shared/config.ts';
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

export interface ConfigForm {
  getSnapshot(): ConfigFormSnapshot;
  subscribe(listener: () => void): () => void;
  set?(field: string, value: unknown): Promise<boolean>;
  mutate?(ops: readonly { op: 'set'; path: readonly string[]; value: unknown }[]): Promise<boolean>;
}

type BooleanField = 'markdown' | 'workspaceActivity' | 'hoverPreview' | EnhancementKey;

const ENHANCEMENT_COPY: Readonly<Record<EnhancementKey, readonly [string, string]>> = {
  typography: ['field.typography', 'hint.typography'],
  headings: ['field.headings', 'hint.headings'],
  quotes: ['field.quotes', 'hint.quotes'],
  tables: ['field.tables', 'hint.tables'],
  codeBlocks: ['field.codeBlocks', 'hint.codeBlocks'],
  rules: ['field.rules', 'hint.rules'],
  images: ['field.images', 'hint.images'],
  changedFiles: ['field.changedFiles', 'hint.changedFiles'],
  presentedFiles: ['field.presentedFiles', 'hint.presentedFiles'],
  bubbles: ['field.bubbles', 'hint.bubbles'],
  questionReply: ['field.questionReply', 'hint.questionReply'],
  processActivity: ['field.processActivity', 'hint.processActivity'],
  cards: ['field.cards', 'hint.cards'],
  headerTabs: ['field.headerTabs', 'hint.headerTabs'],
  settingsNav: ['field.settingsNav', 'hint.settingsNav'],
};

const SWITCH_COPY: Readonly<Record<BooleanField, readonly [string, string]>> = {
  markdown: ['field.markdown', 'hint.markdown'],
  ...ENHANCEMENT_COPY,
  workspaceActivity: ['workspaceActivity.label', 'workspaceActivity.hint'],
  hoverPreview: ['hoverPreview.label', 'hoverPreview.hint'],
};

const PREVIEW_IMAGE_SRC = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='48' height='32'%3E%3Crect width='48' height='32' rx='4' fill='%23c6d4ec'/%3E%3C/svg%3E";

async function writeField(form: ConfigForm, field: string, value: unknown): Promise<boolean> {
  if (typeof form.set === 'function') return form.set(field, value);
  if (typeof form.mutate === 'function') return form.mutate([{ op: 'set', path: [field], value }]);
  return false;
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
  const [failed, setFailed] = useState<Record<string, boolean | string>>({});
  const previewStore = preview ?? IDLE_PREVIEW;
  const previewStatus = useSyncExternalStore(listener => previewStore.subscribe(listener), () => previewStore.getSnapshot());
  const labels = useMemo(() => ({ code: { copyLabel: t('preview.copy'), copiedLabel: t('preview.copied') }, footnotes: t('preview.footnotes') }), [t]);

  if (snapshot.status === 'unavailable') {
    return <p className="dsh-cf-state">{t('state.unavailable')}</p>;
  }

  const config = normalizeThemeConfig(snapshot.value);
  const editable = snapshot.status === 'ready' && snapshot.writable !== false;
  const disabled = !editable;

  const write = (field: string, value: boolean | string): void => {
    if (!editable) return;
    setFailed((previous) => {
      const next = { ...previous };
      delete next[field];
      return next;
    });
    void writeField(form, field, value).then((ok) => {
      if (!ok) setFailed((previous) => ({ ...previous, [field]: value }));
    });
  };
  const field = (key: BooleanField, locked = false) => (
    <ConfigSwitch
      key={key}
      field={key}
      label={t(SWITCH_COPY[key][0])}
      hint={t(SWITCH_COPY[key][1])}
      checked={config[key]}
      disabled={disabled || locked}
      onChange={(next) => { write(key, next); }}
    />
  );
  const errorFor = (key: string): ReactElement | null => {
    const value = failed[key];
    if (value === undefined) return null;
    return (
      <ConfigError
        message={t('state.saveFailed')}
        retryLabel={t('action.retry')}
        disabled={disabled}
        onRetry={() => { write(key, value); }}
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
      <ConfigGroup title={t('theme.title')}>
        <ConfigRow label={t('field.palette')} field="palette">
          {({ label, describedBy }) => (
            <ChoiceSelect
              label={label}
              describedBy={describedBy}
              ids={PALETTES}
              labelKey="palette"
              value={config.palette}
              disabled={disabled}
              onChange={(next) => { write('palette', next); }}
              t={t}
            />
          )}
        </ConfigRow>
        {errorFor('palette')}
      </ConfigGroup>
      <ConfigGroup title={t('fonts.title')} hint={t('hint.fontPreset')}>
        <ConfigRow label={t('field.fontPreset')} field="fontPreset">
          {({ label, describedBy }) => (
            <ChoiceSelect
              label={label}
              describedBy={describedBy}
              ids={FONT_PRESETS}
              labelKey="fontPreset"
              value={config.fontPreset}
              disabled={disabled}
              onChange={(next) => { write('fontPreset', next); }}
              t={t}
            />
          )}
        </ConfigRow>
        <div className="dsh-cf-sample">
          <p className="dsh-cf-sample-line dsh-cf-sample-prose">{t('preview.prose')}</p>
          <p className="dsh-cf-sample-line dsh-cf-sample-ui">{t('preview.ui')}</p>
          <p className="dsh-cf-sample-line dsh-cf-sample-code">{t('preview.code')}</p>
        </div>
        {errorFor('fontPreset')}
      </ConfigGroup>
      <ConfigGroup title={t('conv.markdownTitle')} hint={t('conv.featuresHint')}>
        {field('markdown')}
        {errorFor('markdown')}
      </ConfigGroup>
      <ConfigGroup title={t('conv.chatTitle')} hint={t('conv.chatHint')}>
        <div className="dsh-cf-enhance-grid" data-enhance-group="chat">
          {CHAT_ENHANCEMENT_KEYS.map((key) => (
            <Fragment key={key}>
              {field(key, !config.markdown)}
              {errorFor(key)}
            </Fragment>
          ))}
        </div>
      </ConfigGroup>
      <ConfigGroup title={t('conv.topTitle')} hint={t('conv.topHint')}>
        <div className="dsh-cf-enhance-grid" data-enhance-group="top">
          {TOP_ENHANCEMENT_KEYS.map((key) => (
            <Fragment key={key}>
              {field(key)}
              {errorFor(key)}
            </Fragment>
          ))}
        </div>
      </ConfigGroup>
      <ConfigGroup title={t('conv.globalTitle')} hint={t('conv.globalHint')}>
        <div className="dsh-cf-enhance-grid" data-enhance-group="global">
          {GLOBAL_ENHANCEMENT_KEYS.map((key) => (
            <Fragment key={key}>
              {field(key, !config.markdown)}
              {errorFor(key)}
            </Fragment>
          ))}
        </div>
      </ConfigGroup>
      <ConfigGroup title={t('conv.previewTitle')}>
        <div className="dsh-np-preview" {...previewAttributes}>
          <MarkdownText text={t('preview.markdown')} labels={labels} />
          <div className="dsh-np-preview-samples">
            <img className="dsh-np-preview-image" alt={t('preview.imageAlt')} width={48} height={32} src={PREVIEW_IMAGE_SRC} />
            <div className="dsh-np-preview-file" data-changed-files="true">
              <span className="dsh-np-preview-tile" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
                  <path d="M14 3H5v18h14V8l-5-5Zm0 0v5h5M8 13h8m-8 4h5" />
                </svg>
              </span>
              <span className="dsh-np-preview-name">{t('preview.changedFiles')}</span>
            </div>
            <div className="dsh-np-preview-file" data-presented-file="true">
              <span className="dsh-np-preview-tile" aria-hidden="true">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
                  <rect x="2" y="5" width="20" height="14" rx="2" />
                  <path d="M6 15V9l3 4 3-4v6m5-6v6m-2-2 2 2 2-2" />
                </svg>
              </span>
              <span className="dsh-np-preview-name">{t('preview.presentedFile')}</span>
            </div>
          </div>
        </div>
      </ConfigGroup>
      <ConfigGroup title={t('sidebar.behaviorTitle')}>
        {field('workspaceActivity')}
        {errorFor('workspaceActivity')}
        {field('hoverPreview')}
        {errorFor('hoverPreview')}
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
