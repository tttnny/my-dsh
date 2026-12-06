import { useId, useState, useSyncExternalStore } from 'react';
import { Button, Switch } from '@deepseek-ai/dsh-client-ui-primitives';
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
  const [draft, setDraft] = useState<{ values: SidebarPreferences; revision: number | undefined }>();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const editable = formState.status === 'ready' && formState.writable && !saving;
  const preferences = { workspaceActivity: enabled, hoverPreview: formState.value?.hoverPreview !== false };
  const fields = ['workspaceActivity', 'hoverPreview'] as const;
  const changes = fields.flatMap(field => {
    const value = draft?.values[field];
    return value === undefined || value === preferences[field] ? [] : [{ op: 'set' as const, path: [field], value }];
  });

  async function save(): Promise<void> {
    if (!editable || !draft || changes.length === 0) return;
    setSaving(true);
    setFailed(false);
    try {
      const revision = failed ? formState.revision : draft.revision;
      const accepted = await settingsForm.mutate(changes, revision);
      if (accepted) setDraft(undefined);
      else setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  return <form onSubmit={event => { event.preventDefault(); void save(); }}>
    {fields.map(field => <div key={field} className="dsh-sbp-settings">
      <div>
        <div className="dsh-sbp-setting-label">{t(`${field}.label`)}</div>
        <div id={`${hintId}-${field}`} className="dsh-sbp-setting-hint">{t(`${field}.hint`)}</div>
      </div>
      <Switch label={t(`${field}.label`)} describedBy={`${hintId}-${field}`} checked={draft?.values[field] ?? preferences[field]} disabled={!editable}
        onChange={(value: boolean) => {
          setDraft(previous => {
            const values = { ...previous?.values };
            if (value === preferences[field]) delete values[field];
            else values[field] = value;
            return Object.keys(values).length ? { values, revision: previous ? previous.revision : formState.revision } : undefined;
          });
          setFailed(false);
        }} />
    </div>)}
    <div className="dsh-sbp-settings-actions">
      {failed && <div role="status">{t('settings.failed')}</div>}
      <Button type="submit" variant="primary" disabled={!editable || changes.length === 0} aria-busy={saving}>
        {t(saving ? 'settings.saving' : 'settings.save')}
      </Button>
    </div>
  </form>;
}
