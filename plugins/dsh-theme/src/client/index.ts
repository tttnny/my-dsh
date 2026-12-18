import { createElement, useSyncExternalStore, type ComponentType } from 'react';
import type { Context as ClientContext } from '@deepseek-ai/cordis';
import type {} from '@deepseek-ai/dsh-client-locale/client';
import type {} from '@deepseek-ai/dsh-client-ui-layout/client';
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client';
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client';
import type {} from '@deepseek-ai/dsh-client-ui-settings/client';

import { normalizeThemeConfig, SETTINGS_NAMESPACE } from '../shared/config.ts';
import { FONT_SPECS, FONTS_PATH } from '../shared/fonts.ts';
import { CARD_CSS } from './card-css.ts';
import { ThemeSettingsCard, type ConfigForm } from './card.tsx';
import { en, NS, zh } from './locales.ts';
import { buildStylesheet, preloadFiles, ROOT_ATTRIBUTE, WARM_THEME } from './stylesheet.ts';
import { bindProjection } from './conversation/binding.ts';
import tokensCss from './conversation/styles/tokens.css?inline';
import markdownCss from './conversation/styles/markdown.css?inline';
import headerCss from './conversation/styles/header.css?inline';
import { hoverDelays } from './sidebar/defaults.ts';
import { createPinHint } from './sidebar/pin-hint.tsx';
import { createPreviewStatus, type PreviewStatus } from './sidebar/preview-status.ts';
import { watchSidebarPreview } from './sidebar/preview.ts';
import { persistSidebar } from './sidebar/sidebar-preference.ts';
import { watchWorkspaceActivity, type ActivitySources, type SnapshotSource } from './sidebar/workspace-activity.ts';
import activityCss from './sidebar/activity.css';
import pinHintCss from './sidebar/pin-hint.css';
import previewCss from './sidebar/preview.css';

export { NS } from './locales.ts';
export { ThemeSettingsCard, TranslationSettingsSection } from './card.tsx';
export { bindProjection, readConversationSettings } from './conversation/binding.ts';
export {
  applyProjection, clearProjection, DEFAULT_CONVERSATION_SETTINGS, normalizeConversationSettings,
  projectSettings, ROOT_ATTRIBUTE as NATIVE_PLUS_ROOT_ATTRIBUTE,
} from './conversation/settings.ts';
export { SWITCHES, defaultConversationConfig, normalizeConversationConfig } from '../shared/conversation-schema.ts';
export { watchSidebarPreview } from './sidebar/preview.ts';
export {
  ACTIVITY_ATTRIBUTE, ACTIVITY_COUNT_ATTRIBUTE, applyActivity, runningWorkspaceCounts,
  runningWorkspaceKeys, watchWorkspaceActivity,
} from './sidebar/workspace-activity.ts';

export const name = '@lynn123411/dsh-theme';

export const inject = ['configForms', 'slots', 'locale'];

export const COT_TRANSLATION_BUNDLE = '@deepseek-ai/dsh-experimental-cot-translation-bundle';

const BUNDLE_CONFIG_SLOT = 'plugins.bundle.config';
const STYLE_ID = 'dsh-theme-sheet';
const CARD_STYLE_ID = 'dsh-theme-card';
const RELATIVE_FONTS = FONTS_PATH.startsWith('/') ? FONTS_PATH.slice(1) : FONTS_PATH;

interface ClientServices {
  configForms: {
    get(namespace: string): ConfigForm;
    whileServed(namespaces: readonly string[], register: (served: ReadonlySet<string>) => () => void): () => void;
  };
  slots: {
    inject(slot: string, register: () => () => void): () => void;
    register(options: Record<string, unknown>, component: unknown): () => void;
  };
  locale: {
    register(namespace: string, dictionaries: { zh: unknown; en: unknown }): () => void;
    bind(namespace: string): (key: string) => string;
    subscribe(listener: () => void): () => void;
  };
  layout?: { toggleSidebar(): void };
  workspaces: { list: ActivitySources['workspaces'] };
  sessions: { list: ActivitySources['sessions'] };
  uiSession: { sessionStatus: ActivitySources['statuses'] };
}

function readCssVariable(variableName: string): string {
  const body = typeof document === 'undefined' ? null : document.body;
  if (body === null) return '';
  const inline = body.style?.getPropertyValue?.(variableName) ?? '';
  if (inline.trim() !== '') return inline.trim();
  try {
    if (typeof getComputedStyle !== 'function') return '';
    return getComputedStyle(body).getPropertyValue(variableName).trim();
  } catch {
    return '';
  }
}

function syncPreloadLinks(
  doc: Document,
  files: readonly string[],
  links: Map<string, HTMLLinkElement>,
): void {
  const wanted = new Set(files);
  for (const [file, link] of [...links]) {
    if (wanted.has(file)) continue;
    link.remove();
    links.delete(file);
  }
  for (const spec of FONT_SPECS) {
    if (!spec.preload || !wanted.has(spec.file) || links.has(spec.file)) continue;
    const link = doc.createElement('link');
    link.setAttribute('rel', 'preload');
    link.setAttribute('as', 'font');
    link.setAttribute('type', spec.mime);
    link.setAttribute('href', `${RELATIVE_FONTS}${spec.file}`);
    link.setAttribute('crossorigin', 'anonymous');
    link.setAttribute('data-dsh-theme-preload', spec.file);
    doc.head.append(link);
    links.set(spec.file, link);
  }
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
  slots: unknown,
  doc: Document,
  previewWidth: SnapshotSource<number | null>,
  report: (status: PreviewStatus) => void,
): { available: () => boolean; dispose: () => void } {
  const candidate = slots as Partial<SidebarSlotRegistry>;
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
  const observer = view && typeof view.MutationObserver === 'function' ? new view.MutationObserver(records => {
    if (activeEntry === undefined && records.some(record => [...record.addedNodes].some(node => {
      const element = node as Element;
      return node.nodeType === 1 && (element.matches(target) || element.querySelector(target) !== null);
    }))) sync();
  }) : undefined;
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

export function activitySetting(form: SnapshotSource<{ value?: unknown }>): SnapshotSource<boolean> {
  return {
    getSnapshot: () => {
      const value = form.getSnapshot().value;
      return typeof value === 'object' && value !== null ? (value as { workspaceActivity?: boolean }).workspaceActivity !== false : true;
    },
    subscribe: listener => form.subscribe(listener),
  };
}

export function apply(ctx: ClientContext): void {
  if (typeof document === 'undefined') return;
  const services = ctx as unknown as ClientServices;
  const form = services.configForms.get(SETTINGS_NAMESPACE);
  const previewStatus = createPreviewStatus();
  let warned: string | undefined;
  const reportStatus = (next: PreviewStatus) => {
    previewStatus.set(next);
    if (next.state === 'degraded') {
      const version = typeof __DSH_THEME_VERSION__ === 'string' ? __DSH_THEME_VERSION__ : 'dev';
      const message = `[dsh-theme@${version}] hover preview degraded (DSH ${hostVersion(document)}): ${next.reason}`;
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
    getSnapshot: () => typeof services.locale.bind === 'function' ? services.locale.bind(NS)(key) : zh[key as keyof typeof zh] ?? key,
    subscribe: listener => typeof services.locale.subscribe === 'function' ? services.locale.subscribe(listener) : () => {},
  });

  ctx.effect(() => services.locale.register(NS, { zh, en }), 'dsh-theme: dictionaries');

  ctx.effect(() => {
    const sheets: readonly (readonly [string, string, string?])[] = [
      ['tokens.css', tokensCss],
      ['markdown.css', markdownCss],
      ['header.css', headerCss],
      ['activity.css', activityCss],
      ['pin-hint.css', pinHintCss],
      ['card.css', CARD_CSS, CARD_STYLE_ID],
    ];
    const tags = sheets.map(([file, css, id]) => {
      const tag = document.createElement('style');
      if (id !== undefined) tag.id = id;
      tag.dataset.plugin = name;
      tag.dataset.pluginCss = `${name}/${file}`;
      tag.textContent = css;
      return tag;
    });
    document.head.append(...tags);
    return () => { for (const tag of tags) tag.remove(); };
  }, 'dsh-theme: static stylesheets');

  ctx.effect(() => {
    const root = document.documentElement;
    root.setAttribute(ROOT_ATTRIBUTE, '');
    const element = document.createElement('style');
    element.id = STYLE_ID;
    element.dataset.plugin = name;
    document.head.append(element);
    const links = new Map<string, HTMLLinkElement>();

    const sync = (): void => {
      const config = normalizeThemeConfig(form.getSnapshot().value);
      const fonts = config.fonts ? buildStylesheet(config, {
        text: readCssVariable('--dsh-font-family-text'),
        code: readCssVariable('--dsh-font-family-code'),
      }) : '';
      const css = [config.warm ? WARM_THEME : '', fonts].filter(Boolean).join('\n');
      if (element.textContent !== css) element.textContent = css;
      syncPreloadLinks(document, config.fonts ? preloadFiles(config) : [], links);
    };
    sync();

    const unsubscribe = form.subscribe(sync);
    let observer: MutationObserver | undefined;
    if (typeof MutationObserver === 'function' && document.body !== null) {
      observer = new MutationObserver(sync);
      observer.observe(document.body, { attributes: true, attributeFilter: ['style'] });
    }
    return () => {
      unsubscribe();
      observer?.disconnect();
      for (const link of links.values()) link.remove();
      links.clear();
      element.remove();
      root.removeAttribute(ROOT_ATTRIBUTE);
    };
  }, 'dsh-theme: stylesheet, preloads and font projection');

  ctx.effect(() => bindProjection(document.documentElement, form as Parameters<typeof bindProjection>[1]), 'dsh-theme: conversation projection');

  ctx.effect(() => services.slots.inject(
    'shell.overlay',
    () => services.slots.register({ name: 'shell.overlay', id: `${name}.pin-hint` }, Overlay),
  ), 'dsh-theme: sidebar pin hint');

  ctx.effect(() => services.configForms.whileServed([SETTINGS_NAMESPACE], () => services.slots.inject(
    BUNDLE_CONFIG_SLOT,
    () => services.slots.register({
      name: BUNDLE_CONFIG_SLOT,
      key: name,
      locale: NS,
      inject: () => ({
        form,
        preview: previewStatus,
        openTranslationSettings: () => {
          const navigation = (ctx as unknown as { get?(service: string): unknown }).get?.('pluginNavigation') as
            { openBundle?(bundle: string): void } | undefined;
          navigation?.openBundle?.(COT_TRANSLATION_BUNDLE);
        },
      }),
    }, ThemeSettingsCard),
  )), 'dsh-theme: bundle config card');

  if (typeof (ctx as unknown as { inject?: unknown }).inject === 'function') {
    ctx.inject(['layout'], (scope) => {
      const layoutScope = scope as unknown as { layout: { toggleSidebar(): void }; effect: ClientContext['effect'] };
      layoutScope.effect(() => {
        const toggleSidebar = () => layoutScope.layout.toggleSidebar();
        const remembered: SnapshotSource<boolean> = {
          getSnapshot: () => {
            const value = form.getSnapshot().value;
            return typeof value === 'object' && value !== null ? (value as { rememberCollapsed?: boolean }).rememberCollapsed !== false : true;
          },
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
          const value = form.getSnapshot().value;
          const enabled = typeof value === 'object' && value !== null ? (value as { hoverPreview?: boolean }).hoverPreview !== false : true;
          if (enabled === (stopPreview !== undefined)) return;
          if (enabled) {
            const style = document.createElement('style');
            style.dataset.plugin = name;
            style.dataset.pluginCss = `${name}/preview.css`;
            style.textContent = previewCss;
            document.head.append(style);
            const wrapper = wrapSidebarSlot(services.slots, document, previewWidth, reportStatus);
            const dispose = watchSidebarPreview(
              document, toggleSidebar, localized('pin'), hint, preference.pin, previewWidth.set, wrapper.available,
              () => hoverDelays(form.getSnapshot().value as { hoverOpenDelayMs?: number; hoverCloseDelayMs?: number } | undefined),
            );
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
      }, 'dsh-theme: sidebar hover preview');
    });

    ctx.inject(['workspaces', 'sessions', 'uiSession', 'uiSession.sessionStatus'], (scope) => {
      const injected = scope as unknown as ClientServices;
      const enabled = activitySetting(form);
      scope.effect(() => watchWorkspaceActivity(document, {
        workspaces: injected.workspaces.list,
        sessions: injected.sessions.list,
        statuses: injected.uiSession.sessionStatus,
      }, {
        enabled,
        description: localized('activity.running'),
        countDescription: localized('activity.runningCount'),
      }), 'dsh-theme: workspace activity');
    });
  }
}
