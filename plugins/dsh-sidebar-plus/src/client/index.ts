import type { Context as ClientContext } from '@deepseek-ai/cordis';
import type {} from '@deepseek-ai/dsh-client-ui-layout/client';
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client';
import { ACTIVITY_BADGE_SLOT, ActivityBadge } from './activity-badge.tsx';
import { NS, en, zh } from './locales.ts';
import { createPinHint } from './pin-hint.tsx';
import { watchSidebarPreview } from './preview.ts';
import { activitySetting, SETTINGS_NAMESPACE, SETTINGS_SLOT, SidebarPlusSettings, type SidebarPreferences } from './settings.tsx';
import { persistSidebar } from './sidebar-preference.ts';
import {
  watchWorkspaceActivity,
  type ActivitySources, type SnapshotSource,
} from './workspace-activity.ts';
import activityCss from './activity.css';
import pinHintCss from './pin-hint.css';
import previewCss from './preview.css';
import settingsCss from './settings.css';

export { watchSidebarPreview } from './preview.ts';
export { activitySetting } from './settings.tsx';
export { ACTIVITY_ATTRIBUTE, applyActivity, runningWorkspaceKeys, watchWorkspaceActivity } from './workspace-activity.ts';

export const name = '@lynn123411/dsh-sidebar-plus';
export const inject = ['configForms', 'slots', 'locale', 'layout'];

interface ClientServices {
  locale: {
    register(namespace: string, dictionaries: { zh: typeof zh; en: typeof en }): () => void;
    bind(namespace: string): (key: string) => string;
    subscribe(listener: () => void): () => void;
  };
  workspaces: { list: ActivitySources['workspaces'] };
  sessions: { list: ActivitySources['sessions'] };
  uiSession: { sessionStatus: ActivitySources['statuses'] };
}

export function apply(ctx: ClientContext): void {
  const services = ctx as unknown as ClientServices;
  const form = ctx.configForms.get<SidebarPreferences>(SETTINGS_NAMESPACE);
  const legacy = ctx.configForms.get<{ workspaceActivity?: boolean }>('dsh-native-plus');
  const enabled = activitySetting(form, legacy);
  const desktop = (globalThis as typeof globalThis & { dshDesktop?: { protocolVersion?: number } }).dshDesktop;
  const { hint, Overlay } = createPinHint();
  const localized = (key: string): SnapshotSource<string> => ({
    getSnapshot: () => services.locale.bind(NS)(key),
    subscribe: listener => services.locale.subscribe(listener),
  });

  ctx.effect(() => services.locale.register(NS, { zh, en }), 'dsh-sidebar-plus: dictionaries');
  ctx.effect(() => ctx.configForms.whileServed([SETTINGS_NAMESPACE], () => ctx.slots.inject(
    SETTINGS_SLOT,
    () => ctx.slots.register({ name: SETTINGS_SLOT, key: name, locale: NS, inject: () => ({ settingsForm: form, activity: enabled }) }, SidebarPlusSettings),
  )), 'dsh-sidebar-plus: plugin settings');
  ctx.effect(() => ctx.slots.inject(
    'shell.overlay',
    () => ctx.slots.register({ name: 'shell.overlay', id: `${name}.pin-hint` }, Overlay),
  ), 'dsh-sidebar-plus: pin hint');

  ctx.effect(() => {
    const styles = Object.entries({
      'activity.css': activityCss,
      'pin-hint.css': pinHintCss,
      'settings.css': settingsCss,
    }).map(([file, css]) => {
      const style = document.createElement('style');
      style.dataset.plugin = name;
      style.dataset.pluginCss = `${name}/${file}`;
      style.textContent = css;
      document.head.append(style);
      return style;
    });
    return () => {
      for (const style of styles) style.remove();
    };
  }, 'dsh-sidebar-plus: sidebar styles');

  ctx.effect(() => {
    const toggleSidebar = () => ctx.layout.toggleSidebar();
    const preference = persistSidebar(document, `${name}:sidebar-collapsed`, toggleSidebar);
    let stopPreview: (() => void) | undefined;
    const update = () => {
      const enabled = form.getSnapshot().value?.hoverPreview !== false;
      if (enabled === (stopPreview !== undefined)) return;
      if (enabled) {
        const style = document.createElement('style');
        style.dataset.plugin = name;
        style.dataset.pluginCss = `${name}/preview.css`;
        style.textContent = previewCss;
        document.head.append(style);
        const dispose = watchSidebarPreview(document, toggleSidebar, localized('pin'), hint, preference.pin);
        stopPreview = () => { dispose(); style.remove(); };
      } else {
        stopPreview?.();
        stopPreview = undefined;
      }
    };
    update();
    const stopSetting = form.subscribe(update);
    return () => { preference.dispose(); stopSetting(); stopPreview?.(); };
  }, 'dsh-sidebar-plus: hover preview');

  ctx.inject(['workspaces', 'sessions', 'uiSession', 'uiSession.sessionStatus'], (scope) => {
    const injected = scope as unknown as ClientServices;
    scope.effect(() => {
      const description = localized('activity.running');
      let stopBadge: (() => void) | undefined;
      const stopActivity = watchWorkspaceActivity(document, {
        workspaces: injected.workspaces.list,
        sessions: injected.sessions.list,
        statuses: injected.uiSession.sessionStatus,
      }, { enabled, description, onActiveChange: active => {
        if (desktop?.protocolVersion === 1) return;
        if (active) stopBadge = scope.slots.inject(ACTIVITY_BADGE_SLOT, () => scope.slots.register({
          name: ACTIVITY_BADGE_SLOT,
          priority: -1,
          inject: () => ({ description }),
        }, ActivityBadge));
        else { stopBadge?.(); stopBadge = undefined; }
      } });
      return () => { stopActivity(); stopBadge?.(); };
    }, 'dsh-sidebar-plus: workspace activity');
  });
}
