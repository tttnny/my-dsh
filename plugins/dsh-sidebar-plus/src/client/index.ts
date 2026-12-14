import { createElement, useSyncExternalStore, type ComponentType } from 'react';
import type { Context as ClientContext } from '@deepseek-ai/cordis';
import type {} from '@deepseek-ai/dsh-client-ui-layout/client';
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client';
import { NS, en, zh } from './locales.ts';
import { createPinHint } from './pin-hint.tsx';
import { watchSidebarPreview } from './preview.ts';
import { activitySetting, SETTINGS_NAMESPACE, SETTINGS_SLOT, SidebarPlusSettings, type SidebarPreferences } from './settings.tsx';
import { persistSidebar } from './sidebar-preference.ts';
import { hoverDelays } from './defaults.ts';
import { createPreviewStatus, type PreviewStatus } from './preview-status.ts';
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
export {
  ACTIVITY_ATTRIBUTE, ACTIVITY_COUNT_ATTRIBUTE, applyActivity, runningWorkspaceCounts, runningWorkspaceKeys, watchWorkspaceActivity,
} from './workspace-activity.ts';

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

function hostVersion(doc: Document): string {
  const boot = (doc.defaultView as unknown as { __DSH_BOOT__?: { release?: { version?: string } } } | null)?.__DSH_BOOT__;
  return typeof boot?.release?.version === 'string' ? boot.release.version : 'unknown';
}

type SidebarEntry = { component: ComponentType<Record<string, unknown>> };
interface SidebarSlotRegistry {
  entries(key: string): readonly SidebarEntry[];
  subscribe(key: string, fn: () => void): () => void;
  register(options: { name: string; priority?: number }, component: ComponentType<Record<string, unknown>>): () => void;
}

function wrapSidebarSlot(
  slots: ClientContext['slots'],
  doc: Document,
  previewWidth: SnapshotSource<number | null>,
  report: (status: PreviewStatus) => void,
): { available: () => boolean; dispose: () => void } {





  const candidate = slots as unknown as Partial<SidebarSlotRegistry>;
  if (typeof candidate.entries !== 'function' || typeof candidate.subscribe !== 'function' || typeof candidate.register !== 'function') {
    report({ state: 'degraded', reason: 'slot-api' });
    return { available: () => false, dispose: () => {} };
  }
  const registry = candidate as SidebarSlotRegistry;
  const view = doc.defaultView;
  let activeEntry: SidebarEntry | undefined;
  let original: ComponentType<Record<string, unknown>> | undefined;
  let wrapped: ComponentType<Record<string, unknown>> | undefined;
  let bumping = false;
  let anchorTimer: number | undefined;
  const bumpStub: ComponentType<Record<string, unknown>> = () => null;
  const findToggle = () => doc.querySelector('[data-shell-overlay]')?.parentElement?.querySelector('button[data-sidebar-toggle]');

  const clearAnchorTimer = () => {
    if (anchorTimer === undefined) return;
    view?.clearTimeout(anchorTimer);
    anchorTimer = undefined;
  };

  const bump = () => {
    if (bumping || registry.entries('sidebar').length !== 1 || findToggle() == null) return;
    bumping = true;
    try {
      const undo = registry.register({ name: 'sidebar', priority: 999 }, bumpStub);
      if (typeof undo !== 'function') throw new Error('sidebar slot register returned no disposer');
      undo();
    } finally {
      bumping = false;
    }
  };

  const restore = () => {
    if (activeEntry !== undefined && original !== undefined && activeEntry.component === wrapped) {
      activeEntry.component = original;
    }
    activeEntry = undefined;
    original = undefined;
    wrapped = undefined;
  };

  const sync = (): void => {
    if (bumping) return;
    clearAnchorTimer();
    const entries = registry.entries('sidebar');
    if (entries.length === 0) {
      restore();
      report({ state: 'idle' });
      return;
    }
    if (entries.length !== 1) {
      restore();
      report({ state: 'degraded', reason: 'slot-entries' });
      return;
    }
    const entry = entries[0];
    if (typeof entry.component !== 'function') {
      restore();
      report({ state: 'degraded', reason: 'slot-entry' });
      return;
    }
    const descriptor = Object.getOwnPropertyDescriptor(entry, 'component');
    if (descriptor === undefined || !(descriptor.writable === true || typeof descriptor.set === 'function')) {
      restore();
      report({ state: 'degraded', reason: 'slot-writable' });
      return;
    }
    if (findToggle() === null) {


      restore();
      report({ state: 'idle' });
      if (view !== null) {
        anchorTimer = view.setTimeout(() => {
          anchorTimer = undefined;
          if (findToggle() === null) report({ state: 'degraded', reason: 'anchor' });
          else sync();
        }, 0);
      }
      return;
    }
    if (entry === activeEntry && entry.component === wrapped) {
      report({ state: 'ready' });
      return;
    }
    restore();
    const Comp = entry.component;
    const Wrapper: ComponentType<Record<string, unknown>> = (props) => {
      const width = useSyncExternalStore(previewWidth.subscribe, previewWidth.getSnapshot);
      if (width === null) return createElement(Comp, props);
      return createElement(Comp, { ...props, collapsed: false, width, animating: false });
    };
    activeEntry = entry;
    original = Comp;
    wrapped = Wrapper;
    entry.component = Wrapper;
    try {
      bump();
    } catch {
      restore();
      report({ state: 'degraded', reason: 'slot-bump' });
      return;
    }
    report({ state: 'ready' });
  };

  const unsubscribe = registry.subscribe('sidebar', sync);
  const target = '[data-shell-overlay], button[data-sidebar-toggle]';
  const observer = view && new view.MutationObserver(records => {
    if (activeEntry === undefined && records.some(record => [...record.addedNodes].some(node => {
      const element = node as Element;
      return node.nodeType === 1 && (element.matches(target) || element.querySelector(target) !== null);
    }))) sync();
  });
  observer?.observe(doc.documentElement, { childList: true, subtree: true });
  sync();
  return {
    available: () => activeEntry !== undefined && activeEntry.component === wrapped,
    dispose: () => {
      clearAnchorTimer();
      observer?.disconnect();
      unsubscribe();
      const wasWrapped = activeEntry !== undefined;
      restore();
      if (wasWrapped) {
        try { bump(); } catch {}
      }
    },
  };
}

export function apply(ctx: ClientContext): void {
  const services = ctx as unknown as ClientServices;
  const form = ctx.configForms.get<SidebarPreferences>(SETTINGS_NAMESPACE);
  const enabled = activitySetting(form);
  const previewStatus = createPreviewStatus();
  let warned: string | undefined;
  const reportStatus = (next: PreviewStatus) => {
    previewStatus.set(next);
    if (next.state === 'degraded') {
      const message = `[dsh-sidebar-plus@${__SIDEBAR_PLUS_VERSION__}] hover preview degraded (DSH ${hostVersion(document)}): ${next.reason}`;
      if (warned !== message) {
        warned = message;
        console.warn(message);
      }
    } else {
      warned = undefined;
    }
  };
  const { hint, Overlay } = createPinHint();
  const localized = (key: string): SnapshotSource<string> => ({
    getSnapshot: () => services.locale.bind(NS)(key),
    subscribe: listener => services.locale.subscribe(listener),
  });

  ctx.effect(() => services.locale.register(NS, { zh, en }), 'dsh-sidebar-plus: dictionaries');
  ctx.effect(() => ctx.configForms.whileServed([SETTINGS_NAMESPACE], () => ctx.slots.inject(
    SETTINGS_SLOT,
    () => ctx.slots.register({ name: SETTINGS_SLOT, key: name, locale: NS, inject: () => ({ settingsForm: form, preview: previewStatus }) }, SidebarPlusSettings),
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
    const remembered: SnapshotSource<boolean> = {
      getSnapshot: () => form.getSnapshot().value?.rememberCollapsed !== false,
      subscribe: listener => form.subscribe(listener),
    };
    const preference = persistSidebar(document, `${name}:sidebar-collapsed`, toggleSidebar, remembered);
    let width: number | null = null;
    const widthListeners = new Set<() => void>();
    const previewWidth = {
      getSnapshot: () => width,
      subscribe: (listener: () => void) => {
        widthListeners.add(listener);
        return () => { widthListeners.delete(listener); };
      },
      set: (next: number | null) => {
        if (width === next) return;
        width = next;
        for (const listener of widthListeners) listener();
      },
    };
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
        const wrapper = wrapSidebarSlot(ctx.slots, document, previewWidth, reportStatus);
        const dispose = watchSidebarPreview(document, toggleSidebar, localized('pin'), hint, preference.pin, previewWidth.set, wrapper.available,
          () => hoverDelays(form.getSnapshot().value));
        stopPreview = () => { dispose(); wrapper.dispose(); style.remove(); reportStatus({ state: 'idle' }); };
      } else {
        stopPreview?.();
        stopPreview = undefined;
        reportStatus({ state: 'idle' });
      }
    };
    update();
    const stopSetting = form.subscribe(update);
    return () => { preference.dispose(); stopSetting(); stopPreview?.(); };
  }, 'dsh-sidebar-plus: hover preview');

  ctx.inject(['workspaces', 'sessions', 'uiSession', 'uiSession.sessionStatus'], (scope) => {
    const injected = scope as unknown as ClientServices;
    scope.effect(() => {
      return watchWorkspaceActivity(document, {
        workspaces: injected.workspaces.list,
        sessions: injected.sessions.list,
        statuses: injected.uiSession.sessionStatus,
      }, { enabled, description: localized('activity.running'), countDescription: localized('activity.runningCount') });
    }, 'dsh-sidebar-plus: workspace activity');
  });
}
