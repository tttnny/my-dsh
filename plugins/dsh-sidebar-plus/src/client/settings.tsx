import { Input, Switch } from '@deepseek-ai/dsh-client-ui-primitives';
import { useId, useState, useSyncExternalStore } from 'react';
import type { PluginConfigViewProps } from '@deepseek-ai/dsh-client-ui-plugin-manager/client';
import type { ConfigForm } from '@deepseek-ai/dsh-client-ui-settings/client';
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client';
import type { NS } from './locales.ts';
import type { SnapshotSource } from './workspace-activity.ts';
import {
  DEFAULT_HOVER_CLOSE_DELAY_MS, DEFAULT_HOVER_OPEN_DELAY_MS, MAX_HOVER_DELAY_MS, hoverDelay,
} from './defaults.ts';
import type { PreviewDegradeReason, PreviewStatus } from './preview-status.ts';

export const SETTINGS_NAMESPACE = 'dsh-sidebar-plus';
export const SETTINGS_SLOT = 'plugins.bundle.config';
export type SidebarPreferences = {
  workspaceActivity?: boolean;
  hoverPreview?: boolean;
  rememberCollapsed?: boolean;
  hoverOpenDelayMs?: number;
  hoverCloseDelayMs?: number;
};
type SidebarConfigForm = ConfigForm<SidebarPreferences>;
type SwitchField = 'workspaceActivity' | 'hoverPreview' | 'rememberCollapsed';
type DelayField = 'hoverOpenDelayMs' | 'hoverCloseDelayMs';

export function activitySetting(form: SnapshotSource<{ value?: { workspaceActivity?: boolean } | undefined }>): SnapshotSource<boolean> {
  return {
    getSnapshot: () => form.getSnapshot().value?.workspaceActivity !== false,
    subscribe: listener => form.subscribe(listener),
  };
}

function degradeMessage(reason: PreviewDegradeReason, t: TranslateNS<typeof NS>): string {
  switch (reason) {
    case 'slot-api': return t('preview.degraded.slotApi');
    case 'slot-entries': return t('preview.degraded.slotEntries');
    case 'slot-entry': return t('preview.degraded.slotEntry');
    case 'slot-writable': return t('preview.degraded.slotWritable');
    case 'slot-bump': return t('preview.degraded.slotBump');
    case 'anchor': return t('preview.degraded.anchor');
  }
}

export function SidebarPlusSettings({ settingsForm, preview, t }: Pick<PluginConfigViewProps, 'view'> & {
  settingsForm: SidebarConfigForm;
  preview: SnapshotSource<PreviewStatus>;
  t: TranslateNS<typeof NS>;
}) {
  const hintId = useId();
  const formState = useSyncExternalStore(listener => settingsForm.subscribe(listener), () => settingsForm.getSnapshot());
  const previewStatus = useSyncExternalStore(preview.subscribe, preview.getSnapshot);
  const [pending, setPending] = useState<Partial<SidebarPreferences>>({});
  const [failed, setFailed] = useState(false);
  const [drafts, setDrafts] = useState<Partial<Record<DelayField, string>>>({});
  const [invalid, setInvalid] = useState<DelayField | null>(null);
  const editable = formState.status === 'ready' && formState.writable;
  const preferences = {
    workspaceActivity: formState.value?.workspaceActivity !== false,
    hoverPreview: formState.value?.hoverPreview !== false,
    rememberCollapsed: formState.value?.rememberCollapsed !== false,
    hoverOpenDelayMs: hoverDelay(formState.value?.hoverOpenDelayMs, DEFAULT_HOVER_OPEN_DELAY_MS),
    hoverCloseDelayMs: hoverDelay(formState.value?.hoverCloseDelayMs, DEFAULT_HOVER_CLOSE_DELAY_MS),
  };
  const switches: readonly SwitchField[] = ['workspaceActivity', 'hoverPreview', 'rememberCollapsed'];
  const delays: readonly DelayField[] = ['hoverOpenDelayMs', 'hoverCloseDelayMs'];

  async function save(field: keyof SidebarPreferences, value: boolean | number): Promise<void> {
    if (!editable) return;
    setFailed(false);
    setPending(previous => ({ ...previous, [field]: value }));
    try {
      const accepted = await settingsForm.mutate([{ op: 'set', path: [field], value }]);
      if (!accepted) setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setPending(previous => {
        if (!(field in previous)) return previous;
        const next = { ...previous };
        delete next[field];
        return next;
      });
    }
  }

  function commitDelay(field: DelayField, raw: string): void {
    const text = raw.trim();
    const value = text === '' ? Number.NaN : Number(text);
    if (!Number.isInteger(value) || value < 0 || value > MAX_HOVER_DELAY_MS) {
      setInvalid(field);
      return;
    }
    setInvalid(null);
    setDrafts(previous => {
      const next = { ...previous };
      delete next[field];
      return next;
    });
    if (value === preferences[field]) return;
    void save(field, value);
  }

  return <div className="dsh-sbp-settings">
    {switches.map(field => <div key={field} className="dsh-sbp-setting-row">
      <div>
        <div className="dsh-sbp-setting-label">{t(`${field}.label`)}</div>
        <div id={`${hintId}-${field}`} className="dsh-sbp-setting-hint">{t(`${field}.hint`)}</div>
      </div>
      <Switch
        checked={pending[field] ?? preferences[field]}
        label={t(`${field}.label`)}
        describedBy={`${hintId}-${field}`}
        disabled={!editable || field in pending}
        onChange={next => { void save(field, next); }}
      />
    </div>)}
    {delays.map(field => <div key={field} className="dsh-sbp-setting-row">
      <div>
        <div className="dsh-sbp-setting-label">{t(`${field}.label`)}</div>
        <div id={`${hintId}-${field}`} className="dsh-sbp-setting-hint">{t(`${field}.hint`)}</div>
      </div>
      <span className="dsh-sbp-delay-field">
        <Input
          className="dsh-sbp-delay-input"
          type="number"
          inputMode="numeric"
          min={0}
          max={MAX_HOVER_DELAY_MS}
          step={1}
          value={drafts[field] ?? String(preferences[field])}
          aria-label={t(`${field}.label`)}
          aria-describedby={`${hintId}-${field}`}
          aria-invalid={invalid === field || undefined}
          disabled={!editable || field in pending}
          onChange={event => {
            if (invalid === field) setInvalid(null);
            setDrafts(previous => ({ ...previous, [field]: event.target.value }));
          }}
          onBlur={event => { commitDelay(field, event.currentTarget.value); }}
          onKeyDown={event => {
            if (event.key === 'Enter') event.currentTarget.blur();
            if (event.key === 'Escape') {
              setDrafts(previous => {
                const next = { ...previous };
                delete next[field];
                return next;
              });
              setInvalid(null);
            }
          }}
        />
        <span className="dsh-sbp-delay-unit">ms</span>
      </span>
    </div>)}
    {failed && <div role="status" className="dsh-sbp-settings-status">{t('settings.failed')}</div>}
    {invalid !== null && <div role="status" className="dsh-sbp-settings-status">{t('delay.invalid')}</div>}
    {previewStatus.state === 'degraded' && <div role="status" className="dsh-sbp-settings-degraded">
      <div className="dsh-sbp-setting-label">{t('preview.degraded')}</div>
      <div className="dsh-sbp-setting-hint">{degradeMessage(previewStatus.reason, t)}</div>
    </div>}
  </div>;
}
