import { useEffect, useMemo, useState, useSyncExternalStore, type ReactElement } from 'react';
import { Button, Input, MarkdownText, SegmentedTabs } from '@deepseek-ai/dsh-client-ui-primitives';
import { ConfigError, ConfigGroup, ConfigPage, ConfigRow, ConfigSwitch } from '../../../../tools/ui/config-page.js';
import {
  DEFAULT_HOVER_CLOSE_DELAY_MS, DEFAULT_HOVER_OPEN_DELAY_MS, MAX_HOVER_DELAY_MS,
  THEME_CONFIG_KEYS, hoverDelay, normalizeSidebarConfig, normalizeThemeConfig,
  type ThemeConfigKey,
} from '../shared/config.ts';
import {
  INLINE_CODE_CHILDREN, SWITCHES, defaultConversationConfig, normalizeConversationConfig,
  type Toggle,
} from '../shared/conversation-schema.ts';
import { FEATURE_ATTRIBUTES, projectSettings } from './conversation/settings.ts';
import { TranslationPanel, type TranslationPanelHandle } from './conversation/translation-panel.tsx';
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

type TabId = 'appearance' | 'conversation' | 'sidebar';
type SidebarSwitchField = 'workspaceActivity' | 'hoverPreview' | 'rememberCollapsed';
type DelayField = 'hoverOpenDelayMs' | 'hoverCloseDelayMs';

const INLINE_CHILDREN = INLINE_CODE_CHILDREN
  .map((key) => SWITCHES.find((field) => field.key === key))
  .filter((field): field is Toggle => field !== undefined);

const MARKDOWN_GRID_ITEMS = SWITCHES.filter(
  (field) => field.section === 'markdown' && field.master !== true && field.key !== 'inlineCode' && !INLINE_CODE_CHILDREN.includes(field.key),
);

const SIDEBAR_SWITCHES: readonly SidebarSwitchField[] = ['workspaceActivity', 'hoverPreview', 'rememberCollapsed'];
const SIDEBAR_DELAYS: readonly DelayField[] = ['hoverOpenDelayMs', 'hoverCloseDelayMs'];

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

export interface ThemeSettingsCardProps {
  readonly t: Translate;
  readonly form: ConfigForm;
  readonly preview?: SnapshotSource<PreviewStatus>;
  readonly openTranslationSettings?: () => void;
}

const IDLE_PREVIEW_STATE: PreviewStatus = Object.freeze({ state: 'idle' });

const IDLE_PREVIEW: SnapshotSource<PreviewStatus> = {
  getSnapshot: () => IDLE_PREVIEW_STATE,
  subscribe: () => () => {},
};

export function ThemeSettingsCard({ t, form, preview, openTranslationSettings }: ThemeSettingsCardProps): ReactElement {
  const [tab, setTab] = useState<TabId>('appearance');
  const [snapshot, setSnapshot] = useState(() => form.getSnapshot());
  const [pending, setPending] = useState<Record<string, boolean | number>>({});
  const [failed, setFailed] = useState<Record<string, boolean | number>>({});
  const [drafts, setDrafts] = useState<Partial<Record<DelayField, string>>>({});
  const [invalidDelay, setInvalidDelay] = useState<DelayField | null>(null);
  const previewStore = preview ?? IDLE_PREVIEW;
  const previewStatus = useSyncExternalStore(previewStore.subscribe, previewStore.getSnapshot);

  const copyLabel = t('preview.copy');
  const copiedLabel = t('preview.copied');
  const footnotes = t('preview.footnotes');
  const markdownLabels = useMemo(() => ({ code: { copyLabel, copiedLabel }, footnotes }), [copyLabel, copiedLabel, footnotes]);

  useEffect(() => {
    const sync = (): void => {
      const next = form.getSnapshot();
      setSnapshot(next);
      const raw = typeof next.value === 'object' && next.value !== null ? next.value as Record<string, unknown> : {};
      setPending((previous) => {
        const keys = Object.keys(previous);
        if (keys.length === 0) return previous;
        const remaining: Record<string, boolean | number> = { ...previous };
        let changed = false;
        for (const key of keys) {
          if (raw[key] === remaining[key]) {
            delete remaining[key];
            changed = true;
          }
        }
        return changed ? remaining : previous;
      });
    };
    sync();
    return form.subscribe(sync);
  }, [form]);

  if (snapshot.status === 'unavailable') {
    return <p className="dsh-cf-state">{t('state.unavailable')}</p>;
  }

  const savedTheme = normalizeThemeConfig(snapshot.value);
  const savedConv = normalizeConversationConfig(snapshot.value as Partial<Record<string, unknown>> | undefined);
  const savedSidebar = normalizeSidebarConfig(snapshot.value);

  const currentTheme = { ...savedTheme };
  for (const key of THEME_CONFIG_KEYS) {
    if (typeof pending[key] === 'boolean') currentTheme[key] = pending[key] as boolean;
  }

  const currentConv = { ...savedConv };
  for (const field of SWITCHES) {
    if (typeof pending[field.key] === 'boolean') currentConv[field.key] = pending[field.key] as boolean;
  }

  const currentSidebar = {
    workspaceActivity: typeof pending.workspaceActivity === 'boolean' ? pending.workspaceActivity : savedSidebar.workspaceActivity,
    hoverPreview: typeof pending.hoverPreview === 'boolean' ? pending.hoverPreview : savedSidebar.hoverPreview,
    rememberCollapsed: typeof pending.rememberCollapsed === 'boolean' ? pending.rememberCollapsed : savedSidebar.rememberCollapsed,
    hoverOpenDelayMs: typeof pending.hoverOpenDelayMs === 'number' ? pending.hoverOpenDelayMs : savedSidebar.hoverOpenDelayMs,
    hoverCloseDelayMs: typeof pending.hoverCloseDelayMs === 'number' ? pending.hoverCloseDelayMs : savedSidebar.hoverCloseDelayMs,
  };

  const busy = Object.keys(pending).length > 0;
  const editable = snapshot.status === 'ready' && snapshot.writable !== false;
  const disabled = !editable || busy;

  const writeEntries = (entries: readonly (readonly [string, boolean | number])[]): void => {
    if (!editable || entries.length === 0) return;
    setFailed((previous) => {
      const next = { ...previous };
      for (const [key] of entries) delete next[key];
      return next;
    });
    setPending((previous) => {
      const next = { ...previous };
      for (const [key, value] of entries) next[key] = value;
      return next;
    });
    for (const [key, value] of entries) {
      const settle = (ok: boolean): void => {
        setPending((previous) => {
          if (previous[key] !== value) return previous;
          const next = { ...previous };
          delete next[key];
          return next;
        });
        if (!ok) setFailed((previous) => ({ ...previous, [key]: value }));
      };
      writeField(form, key, value).then(settle, () => { settle(false); });
    }
  };

  const resetConversationDefaults = (): void => {
    const defaults = defaultConversationConfig();
    const changes = SWITCHES
      .filter((field) => field.section !== 'translation' && savedConv[field.key] !== defaults[field.key])
      .map((field) => [field.key, defaults[field.key]] as const);
    if (changes.length > 0) writeEntries(changes);
  };

  const commitDelay = (field: DelayField, raw: string): void => {
    const text = raw.trim();
    const value = text === '' ? Number.NaN : Number(text);
    if (!Number.isInteger(value) || value < 0 || value > MAX_HOVER_DELAY_MS) {
      setInvalidDelay(field);
      return;
    }
    setInvalidDelay(null);
    setDrafts((previous) => {
      const next = { ...previous };
      delete next[field];
      return next;
    });
    const fallback = field === 'hoverOpenDelayMs' ? DEFAULT_HOVER_OPEN_DELAY_MS : DEFAULT_HOVER_CLOSE_DELAY_MS;
    const committed = hoverDelay(savedSidebar[field], fallback);
    if (value !== committed) writeEntries([[field, value]]);
  };

  const appearanceFailed = THEME_CONFIG_KEYS.filter((key) => failed[key] !== undefined);
  const conversationFailed = SWITCHES.map((f) => f.key).filter((key) => failed[key] !== undefined);
  const sidebarFailed = [...SIDEBAR_SWITCHES, ...SIDEBAR_DELAYS].filter((key) => failed[key] !== undefined);

  const previewAttributes = Object.fromEntries(
    Object.entries(projectSettings(currentConv).attributes)
      .filter(([attribute, value]) => value !== null && attribute !== FEATURE_ATTRIBUTES.headerTabs),
  );

  const themeSwitchRow = (key: ThemeConfigKey, hintKey?: string) => (
    <ConfigSwitch
      key={key}
      field={key}
      label={t(`field.${key}`)}
      hint={hintKey && t(hintKey)}
      checked={currentTheme[key]}
      disabled={disabled || (!currentTheme.fonts && key !== 'fonts' && key !== 'warm')}
      onChange={(next) => { writeEntries([[key, next]]); }}
    />
  );

  return (
    <ConfigPage>
      {snapshot.status === 'ready' && snapshot.writable === false && (
        <p className="dsh-cf-state" role="status">{t('state.readOnly')}</p>
      )}
      <SegmentedTabs
        items={[
          { value: 'appearance' as const, label: t('tab.appearance'), id: 'dsh-theme-tab-appearance', panelId: 'dsh-theme-panel-appearance' },
          { value: 'conversation' as const, label: t('tab.conversation'), id: 'dsh-theme-tab-conversation', panelId: 'dsh-theme-panel-conversation' },
          { value: 'sidebar' as const, label: t('tab.sidebar'), id: 'dsh-theme-tab-sidebar', panelId: 'dsh-theme-panel-sidebar' },
        ]}
        value={tab}
        onChange={setTab}
        label={t('tabs.label')}
      />

      {tab === 'appearance' && (
        <div className="dsh-theme-panel" role="tabpanel" id="dsh-theme-panel-appearance" aria-labelledby="dsh-theme-tab-appearance">
          <ConfigGroup title={t('theme.title')}>
            {themeSwitchRow('warm', 'hint.warm')}
          </ConfigGroup>
          <ConfigGroup title={t('fonts.title')} hint={t('hint.savedFonts')}>
            {themeSwitchRow('fonts')}
            {themeSwitchRow('serif')}
            {themeSwitchRow('sans')}
            {themeSwitchRow('mono')}
            {themeSwitchRow('preload', 'hint.preload')}
            {appearanceFailed.length > 0 && (
              <ConfigError
                message={t('state.saveFailed')}
                retryLabel={t('action.retry')}
                disabled={disabled}
                onRetry={() => { writeEntries(appearanceFailed.map((key) => [key, failed[key] as boolean] as const)); }}
              />
            )}
          </ConfigGroup>
          <ConfigGroup title={t('preview.fontsTitle')}>
            <div className="dsh-cf-sample">
              <p className="dsh-cf-sample-line dsh-cf-sample-prose">{t('preview.prose')}</p>
              <p className="dsh-cf-sample-line dsh-cf-sample-ui">{t('preview.ui')}</p>
              <p className="dsh-cf-sample-line dsh-cf-sample-code">{t('preview.code')}</p>
            </div>
          </ConfigGroup>
        </div>
      )}

      {tab === 'conversation' && (
        <div className="dsh-theme-panel" role="tabpanel" id="dsh-theme-panel-conversation" aria-labelledby="dsh-theme-tab-conversation">
          <ConfigGroup title={t('conv.headerTitle')}>
            <ConfigSwitch
              field="headerTabs"
              label={t('field.headerTabs')}
              hint={t('hint.headerTabs')}
              checked={currentConv.headerTabs}
              disabled={disabled}
              onChange={(next) => { writeEntries([['headerTabs', next]]); }}
            />
          </ConfigGroup>
          <ConfigGroup title={t('conv.markdownTitle')}>
            <ConfigSwitch
              field="markdown"
              label={t('field.markdown')}
              hint={t('hint.markdown')}
              checked={currentConv.markdown}
              disabled={disabled}
              onChange={(next) => { writeEntries([['markdown', next]]); }}
            />
            <div className="dsh-theme-grid">
              {MARKDOWN_GRID_ITEMS.map((field) => (
                <ConfigSwitch
                  key={field.key}
                  field={field.key}
                  label={t(field.label)}
                  checked={currentConv[field.key]}
                  disabled={disabled || !currentConv.markdown}
                  onChange={(next) => { writeEntries([[field.key, next]]); }}
                />
              ))}
            </div>
            <ConfigSwitch
              field="inlineCode"
              label={t('field.inlineCode')}
              checked={currentConv.inlineCode}
              disabled={disabled || !currentConv.markdown}
              onChange={(next) => { writeEntries([['inlineCode', next]]); }}
            />
            {currentConv.inlineCode && (
              <div className="dsh-theme-subrows">
                {INLINE_CHILDREN.map((child) => (
                  <ConfigSwitch
                    key={child.key}
                    field={child.key}
                    label={t(child.label)}
                    checked={currentConv[child.key]}
                    disabled={disabled || !currentConv.markdown}
                    onChange={(next) => { writeEntries([[child.key, next]]); }}
                  />
                ))}
              </div>
            )}
            {conversationFailed.length > 0 && (
              <ConfigError
                message={t('state.saveFailed')}
                retryLabel={t('action.retry')}
                disabled={disabled}
                onRetry={() => { writeEntries(conversationFailed.map((key) => [key, failed[key] as boolean] as const)); }}
              />
            )}
          </ConfigGroup>
          <ConfigGroup title={t('conv.previewTitle')}>
            <div className="dsh-np-preview" {...previewAttributes}>
              <MarkdownText text={t('preview.markdown')} labels={markdownLabels} />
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
            <div className="dsh-np-preview-actions">
              <Button size="sm" variant="outline" disabled={disabled} onClick={resetConversationDefaults}>
                {t('action.resetDefaults')}
              </Button>
            </div>
          </ConfigGroup>
          <ConfigGroup title={t('conv.translationTitle')}>
            <ConfigRow label={t('translationStatus.label')}>
              {() => (
                <div className="dsh-theme-translation-row">
                  <span className="dsh-theme-status-pill" data-active={savedConv.thirdPartyTranslation || undefined}>
                    {t(savedConv.thirdPartyTranslation ? 'translationStatus.on' : 'translationStatus.off')}
                  </span>
                  {openTranslationSettings !== undefined && (
                    <Button size="sm" variant="outline" onClick={openTranslationSettings}>
                      {t('translationStatus.open')}
                    </Button>
                  )}
                </div>
              )}
            </ConfigRow>
          </ConfigGroup>
        </div>
      )}

      {tab === 'sidebar' && (
        <div className="dsh-theme-panel" role="tabpanel" id="dsh-theme-panel-sidebar" aria-labelledby="dsh-theme-tab-sidebar">
          <ConfigGroup title={t('sidebar.behaviorTitle')}>
            {SIDEBAR_SWITCHES.map((field) => (
              <ConfigSwitch
                key={field}
                field={field}
                label={t(`${field}.label`)}
                hint={t(`${field}.hint`)}
                checked={currentSidebar[field]}
                disabled={disabled}
                onChange={(next) => { writeEntries([[field, next]]); }}
              />
            ))}
          </ConfigGroup>
          <ConfigGroup title={t('sidebar.delaysTitle')}>
            {SIDEBAR_DELAYS.map((field) => (
              <ConfigRow key={field} field={field} label={t(`${field}.label`)} hint={t(`${field}.hint`)}>
                {({ label, describedBy }) => (
                  <span className="dsh-sbp-delay-field">
                    <Input
                      className="dsh-sbp-delay-input"
                      type="number"
                      inputMode="numeric"
                      min={0}
                      max={MAX_HOVER_DELAY_MS}
                      step={1}
                      value={drafts[field] ?? String(currentSidebar[field])}
                      aria-label={label}
                      aria-describedby={describedBy}
                      aria-invalid={invalidDelay === field || undefined}
                      disabled={disabled}
                      onChange={(event) => {
                        if (invalidDelay === field) setInvalidDelay(null);
                        setDrafts((previous) => ({ ...previous, [field]: event.target.value }));
                      }}
                      onBlur={(event) => { commitDelay(field, event.currentTarget.value); }}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') event.currentTarget.blur();
                        if (event.key === 'Escape') {
                          setDrafts((previous) => {
                            const next = { ...previous };
                            delete next[field];
                            return next;
                          });
                          setInvalidDelay(null);
                        }
                      }}
                    />
                    <span className="dsh-sbp-delay-unit">ms</span>
                  </span>
                )}
              </ConfigRow>
            ))}
            {sidebarFailed.length > 0 && (
              <ConfigError
                message={t('state.saveFailed')}
                retryLabel={t('action.retry')}
                disabled={disabled}
                onRetry={() => { writeEntries(sidebarFailed.map((key) => [key, failed[key] as boolean | number] as const)); }}
              />
            )}
          </ConfigGroup>
          {invalidDelay !== null && <p role="status" className="dsh-sbp-settings-status">{t('delay.invalid')}</p>}
          {previewStatus.state === 'degraded' && (
            <div role="status" className="dsh-sbp-settings-degraded">
              <div className="dsh-sbp-setting-label">{t('preview.degraded')}</div>
              <div className="dsh-sbp-setting-hint">{degradeMessage(previewStatus.reason, t)}</div>
            </div>
          )}
        </div>
      )}
    </ConfigPage>
  );
}

export interface TranslationSettingsSectionProps {
  readonly t: Translate;
  readonly useConfiguration: <T>(selector: (snapshot: ConfigFormSnapshot) => T) => T;
  readonly setField: (field: string, value: boolean) => Promise<boolean>;
  readonly preferences?: { dirty: boolean; saving: boolean };
  readonly panel?: TranslationPanelHandle;
}

export function TranslationSettingsSection({
  t, useConfiguration, setField, preferences, panel,
}: TranslationSettingsSectionProps): ReactElement {
  const snapshot = useConfiguration((value) => value);
  const [phase, setPhase] = useState<'idle' | 'saving' | 'failed'>('idle');
  const [retryValue, setRetryValue] = useState<boolean | null>(null);

  if (snapshot.status !== 'ready') {
    return <p className="dsh-np-state">{t(`state.${snapshot.status}`)}</p>;
  }

  const saved = normalizeConversationConfig(snapshot.value as Partial<Record<string, unknown>> | undefined);
  const disabled = !snapshot.writable || !!preferences?.saving || phase === 'saving';

  const toggle = async (next: boolean): Promise<void> => {
    const api = panel?.state.getSnapshot();
    if (api?.saving || ((preferences?.dirty || api?.dirty) && !window.confirm(t('translation.discardChanges')))) return;
    setPhase('saving');
    setRetryValue(next);
    const ok = await setField('thirdPartyTranslation', next).catch(() => false);
    if (ok) {
      setPhase('idle');
      setRetryValue(null);
    } else {
      setPhase('failed');
    }
  };

  return (
    <ConfigGroup title={t('conv.translationTitle')}>
      <ConfigSwitch
        field="thirdPartyTranslation"
        label={t('field.thirdPartyTranslation')}
        hint={t('hint.thirdPartyTranslation')}
        checked={saved.thirdPartyTranslation}
        disabled={disabled}
        onChange={(next) => { void toggle(next); }}
      />
      {saved.thirdPartyTranslation && panel && <TranslationPanel t={t} panel={panel} />}
      {phase === 'failed' && retryValue !== null && (
        <ConfigError
          message={t('state.translationSaveFailed')}
          retryLabel={t('action.retry')}
          disabled={disabled}
          onRetry={() => { void toggle(retryValue); }}
        />
      )}
    </ConfigGroup>
  );
}
