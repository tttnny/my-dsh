import { useId, useState, useSyncExternalStore } from 'react';
import { Button, Switch } from '@deepseek-ai/dsh-client-ui-primitives';
import type { PluginConfigViewProps } from '@deepseek-ai/dsh-client-ui-plugin-manager/client';
import type { ConfigForm } from '@deepseek-ai/dsh-client-ui-settings/client';
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client';
import type { NS } from './locales.ts';
import type { SnapshotSource } from './workspace-activity.ts';

export const SETTINGS_NAMESPACE = 'dsh-sidebar-plus';
export const SETTINGS_SLOT = 'plugins.bundle.config';
export type SidebarConfigForm = ConfigForm<{ workspaceActivity?: boolean }>;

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
  const [draft, setDraft] = useState<{ value: boolean; revision: number | undefined }>();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const editable = formState.status === 'ready' && formState.writable && !saving;
  const dirty = draft !== undefined && draft.value !== enabled;

  async function save(): Promise<void> {
    if (!editable || !dirty) return;
    setSaving(true);
    setFailed(false);
    try {
      const revision = failed ? formState.revision : draft.revision;
      const accepted = await settingsForm.mutate([{ op: 'set', path: ['workspaceActivity'], value: draft.value }], revision);
      if (accepted) setDraft(undefined);
      else setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  return <form onSubmit={event => { event.preventDefault(); void save(); }}>
    <div className="dsh-sbp-settings">
      <div>
        <div>{t('activity.label')}</div>
        <div id={hintId} className="dsh-sbp-setting-hint">{t('activity.hint')}</div>
      </div>
      <Switch label={t('activity.label')} describedBy={hintId} checked={draft?.value ?? enabled} disabled={!editable}
        onChange={(value: boolean) => {
          setDraft(value === enabled ? undefined : { value, revision: formState.revision });
          setFailed(false);
        }} />
    </div>
    <div className="dsh-sbp-settings-actions">
      {failed && <div role="status">{t('settings.failed')}</div>}
      <Button type="submit" variant="primary" disabled={!editable || !dirty} aria-busy={saving}>
        {t(saving ? 'settings.saving' : 'settings.save')}
      </Button>
    </div>
  </form>;
}
