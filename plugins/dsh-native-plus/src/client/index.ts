import type { Context as ClientContext } from '@deepseek-ai/cordis';
import type {} from '@deepseek-ai/dsh-client-locale/client';
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client';
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client';
import type {} from '@deepseek-ai/dsh-client-ui-settings/client';
import { bindProjection, readSettings, BUNDLE_NAME, BUNDLE_CONFIG_SLOT, SETTINGS_NAMESPACE, type ConfigForm } from './binding.ts';
import { CARD_CSS } from './card-css.ts';
import { NativePlusCard } from './card.tsx';
import { NS, en, zh } from './locales.ts';
import tokens from './styles/tokens.css?inline';
import markdown from './styles/markdown.css?inline';
import sidebar from './styles/sidebar.css?inline';
import {
  watchWorkspaceActivity,
  type SessionListLike,
  type SessionStatusLike,
  type SnapshotSource,
  type WorkspaceListLike,
} from './workspace-activity.ts';

export { NS } from './locales.ts';
export {
  BUNDLE_CONFIG_SLOT, BUNDLE_NAME, SETTINGS_NAMESPACE, bindProjection, readSettings,
} from './binding.ts';
export { NativePlusCard } from './card.tsx';
export {
  applyProjection, clearProjection, DEFAULT_SETTINGS, normalizeSettings,
  projectSettings, ROOT_ATTRIBUTE, ROOT_VARIABLES,
} from './settings.ts';
export { FIELDS, clampNumber, defaultConfig, normalizeConfig } from './schema.ts';
export {
  ACTIVITY_ATTRIBUTE, applyActivity, runningWorkspaceKeys, watchWorkspaceActivity,
} from './workspace-activity.ts';

export const name = '@lynn123411/dsh-native-plus';

export const inject = ['configForms', 'slots', 'locale'];

const SHEETS: readonly (readonly [string, string])[] = [
  ['tokens.css', tokens],
  ['markdown.css', markdown],
  ['card.css', CARD_CSS],
  ['sidebar.css', sidebar],
];

function injectStyles(): void {
  if (typeof document === 'undefined') return;
  for (const [file, css] of SHEETS) {
    const key = `${name}/${file}`;
    const existing = document.head.querySelector<HTMLStyleElement>(`style[data-plugin-css="${key}"]`);
    const tag = existing ?? document.createElement('style');
    tag.dataset.plugin = name;
    tag.dataset.pluginCss = key;
    tag.textContent = css;
    if (existing === null) document.head.appendChild(tag);
  }
}

function removeStyles(): void {
  if (typeof document === 'undefined') return;
  for (const tag of document.head.querySelectorAll(`style[data-plugin="${name}"]`)) tag.remove();
}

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
  workspaces: { list: SnapshotSource<WorkspaceListLike> };
  sessions: { list: SnapshotSource<SessionListLike> };
  uiSession: { sessionStatus: SnapshotSource<SessionStatusLike> };
}

export function apply(ctx: ClientContext): void {
  const services = ctx as unknown as ClientServices;

  ctx.effect(() => {
    injectStyles();
    return () => { removeStyles(); };
  }, 'dsh-native-plus: stylesheets');

  ctx.effect(
    () => services.locale.register(NS, { zh, en }),
    'dsh-native-plus: dictionaries',
  );

  ctx.effect(() => {
    if (typeof document === 'undefined') return () => {};
    return bindProjection(document.documentElement, services.configForms.get(SETTINGS_NAMESPACE));
  }, 'dsh-native-plus: projection');

  ctx.effect(
    () => services.configForms.whileServed([SETTINGS_NAMESPACE], () => services.slots.inject(
      BUNDLE_CONFIG_SLOT,
      () => services.slots.register({
        name: BUNDLE_CONFIG_SLOT,
        key: BUNDLE_NAME,
        locale: NS,
        inject: () => ({ form: services.configForms.get(SETTINGS_NAMESPACE) }),
      }, NativePlusCard),
    )),
    'dsh-native-plus: plugins page config',
  );

  ctx.inject(['workspaces', 'sessions', 'uiSession', 'uiSession.sessionStatus'], (scope) => {
    const injected = scope as unknown as ClientServices;
    scope.effect(
      () => typeof document === 'undefined'
        ? () => {}
        : watchWorkspaceActivity(document, {
          workspaces: injected.workspaces.list,
          sessions: injected.sessions.list,
          statuses: injected.uiSession.sessionStatus,
        }, {
          enabled: {
            getSnapshot: () => readSettings(services.configForms.get(SETTINGS_NAMESPACE))?.workspaceActivity !== false,
            subscribe: (listener) => services.configForms.get(SETTINGS_NAMESPACE).subscribe(listener),
          },
          description: {
            getSnapshot: () => services.locale.bind(NS)('activity.running'),
            subscribe: (listener) => services.locale.subscribe(listener),
          },
        }),
      'dsh-native-plus: workspace activity',
    );
  });
}
