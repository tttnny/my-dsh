import { useId, useState, useSyncExternalStore } from 'react';
import type { PluginConfigViewProps } from '@deepseek-ai/dsh-client-ui-plugin-manager/client';
import type { ConfigForm } from '@deepseek-ai/dsh-client-ui-settings/client';
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client';
import type { NS } from './locales.ts';
import type { SnapshotSource } from './workspace-activity.ts';

export const SETTINGS_NAMESPACE = 'dsh-sidebar-plus';
export const SETTINGS_SLOT = 'plugins.bundle.config';
export type SidebarPreferences = { workspaceActivity?: boolean; hoverPreview?: boolean };
type SidebarConfigForm = ConfigForm<SidebarPreferences>;

type ActivityPreference = SnapshotSource<{ value?: { workspaceActivity?: boolean } | undefined }>;

export function activitySetting(form: ActivityPreference, legacy: ActivityPreference): SnapshotSource<boolean> {
  return {
    getSnapshot: () => {
      const preference = form.getSnapshot().value?.workspaceActivity;
      return typeof preference === 'boolean' ? preference : legacy.getSnapshot().value?.workspaceActivity !== false;
    },
    subscribe: (listener) => {
      const stopCurrent = form.subscribe(listener);
      const stopLegacy = legacy.subscribe(listener);
      return () => { stopCurrent(); stopLegacy(); };
    },
  };
}

export function SidebarPlusSettings({ settingsForm, activity, t }: Pick<PluginConfigViewProps, 'view'> & {
  settingsForm: SidebarConfigForm;
  activity: SnapshotSource<boolean>;
  t: TranslateNS<typeof NS>;
}) {
  const hintId = useId();
  const enabled = useSyncExternalStore(activity.subscribe, activity.getSnapshot);
  const formState = useSyncExternalStore(listener => settingsForm.subscribe(listener), () => settingsForm.getSnapshot());
  const [pending, setPending] = useState<Partial<SidebarPreferences>>({});
  const [failed, setFailed] = useState(false);
  const editable = formState.status === 'ready' && formState.writable;
  const preferences = { workspaceActivity: enabled, hoverPreview: formState.value?.hoverPreview !== false };
  const fields = ['workspaceActivity', 'hoverPreview'] as const;

  async function update(field: (typeof fields)[number], value: boolean): Promise<void> {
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

  return <div className="dsh-sbp-settings">
    {fields.map(field => <div key={field} className="dsh-sbp-setting-row">
      <div>
        <div className="dsh-sbp-setting-label">{t(`${field}.label`)}</div>
        <div id={`${hintId}-${field}`} className="dsh-sbp-setting-hint">{t(`${field}.hint`)}</div>
      </div>
      <button
        type="button"
        role="switch"
        className="dsh-sbp-switch"
        aria-label={t(`${field}.label`)}
        aria-describedby={`${hintId}-${field}`}
        aria-checked={pending[field] ?? preferences[field]}
        disabled={!editable || field in pending}
        onClick={() => { void update(field, !preferences[field]); }}
      >
        <span />
      </button>
    </div>)}
    {failed && <div role="status" className="dsh-sbp-settings-status">{t('settings.failed')}</div>}
  </div>;
}
