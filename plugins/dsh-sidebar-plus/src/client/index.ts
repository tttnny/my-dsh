import type { Context as ClientContext } from '@deepseek-ai/cordis';
import type { SlotCore, SlotMap } from '@deepseek-ai/dsh-client-ui-slots/client';
import { NS, en, zh } from './locales.ts';
import { watchSidebarPreview } from './preview.ts';
import { activitySetting, SETTINGS_NAMESPACE, SETTINGS_SLOT, SidebarPlusSettings } from './settings.tsx';
import {
  watchWorkspaceActivity, ACTIVITY_ROOT_ATTRIBUTE,
  type ActivitySources, type SnapshotSource,
} from './workspace-activity.ts';
import activityCss from './activity.css';
import previewCss from './preview.css';
import settingsCss from './settings.css';

export { watchSidebarPreview } from './preview.ts';
export { activitySetting } from './settings.tsx';
export { ACTIVITY_ATTRIBUTE, ACTIVITY_ROOT_ATTRIBUTE, applyActivity, runningWorkspaceKeys, watchWorkspaceActivity } from './workspace-activity.ts';

export const name = '@lynn123411/dsh-sidebar-plus';
export const inject = ['configForms', 'slots', 'locale', 'layout'];

interface ClientServices {
  slots: {
    inject(slot: keyof SlotMap & string, register: () => () => void): () => void;
    register: SlotCore['register'];
  };
  locale: {
    register(namespace: string, dictionaries: { zh: typeof zh; en: typeof en }): () => void;
    bind(namespace: string): (key: string) => string;
    subscribe(listener: () => void): () => void;
  };
  layout: { toggleSidebar(): void };
  workspaces: { list: ActivitySources['workspaces'] };
  sessions: { list: ActivitySources['sessions'] };
  uiSession: { sessionStatus: ActivitySources['statuses'] };
}

export function apply(ctx: ClientContext): void {
  const services = ctx as unknown as ClientServices;
  const form = ctx.configForms.get<{ workspaceActivity?: boolean }>(SETTINGS_NAMESPACE);
  const legacy = ctx.configForms.get<{ workspaceActivity?: boolean }>('dsh-native-plus');
  const enabled = activitySetting(form, legacy);
  const localized = (key: string): SnapshotSource<string> => ({
    getSnapshot: () => services.locale.bind(NS)(key),
    subscribe: listener => services.locale.subscribe(listener),
  });

  ctx.effect(() => services.locale.register(NS, { zh, en }), 'dsh-sidebar-plus: dictionaries');
  ctx.effect(() => ctx.configForms.whileServed([SETTINGS_NAMESPACE], () => services.slots.inject(
    SETTINGS_SLOT,
    () => services.slots.register({ name: SETTINGS_SLOT, key: name, locale: NS, inject: () => ({ settingsForm: form, activity: enabled }) }, SidebarPlusSettings),
  )), 'dsh-sidebar-plus: plugin settings');

  ctx.effect(() => {
    const styles = Object.entries({ 'activity.css': activityCss, 'preview.css': previewCss, 'settings.css': settingsCss }).map(([file, css]) => {
      const style = document.createElement('style');
      style.dataset.plugin = name;
      style.dataset.pluginCss = `${name}/${file}`;
      style.textContent = css;
      document.head.append(style);
      return style;
    });
    const root = document.documentElement;
    const update = () => {
      if (enabled.getSnapshot()) root.setAttribute(ACTIVITY_ROOT_ATTRIBUTE, 'on');
      else root.removeAttribute(ACTIVITY_ROOT_ATTRIBUTE);
    };
    update();
    const stopSetting = enabled.subscribe(update);
    const stopPreview = watchSidebarPreview(document, () => services.layout.toggleSidebar(), localized('pin'));
    return () => {
      stopPreview();
      stopSetting();
      root.removeAttribute(ACTIVITY_ROOT_ATTRIBUTE);
      for (const style of styles) style.remove();
    };
  }, 'dsh-sidebar-plus: sidebar styles and hover');

  ctx.inject(['workspaces', 'sessions', 'uiSession', 'uiSession.sessionStatus'], (scope) => {
    const injected = scope as unknown as ClientServices;
    scope.effect(() => watchWorkspaceActivity(document, {
      workspaces: injected.workspaces.list,
      sessions: injected.sessions.list,
      statuses: injected.uiSession.sessionStatus,
    }, { enabled, description: localized('activity.running') }), 'dsh-sidebar-plus: workspace activity');
  });
}
