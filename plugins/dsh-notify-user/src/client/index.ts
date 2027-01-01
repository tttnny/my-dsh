import type { Context as ClientContext } from '@deepseek-ai/cordis';
import type {} from '@deepseek-ai/dsh-client-locale/client';
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client';
import type {} from '@deepseek-ai/dsh-client-ui-settings/client';
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client';
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client';
import type { SyncedConfig } from '@deepseek-ai/dsh-client-config/types';
import type { PluginConfig } from '../config.js';
import { ConfigCard } from './ConfigCard.js';
import {
  BUNDLE_CONFIG_SLOT,
  BUNDLE_NAME,
  MODEL_OPTIONS_SLOT,
  MODEL_PANE_KEY,
  MODEL_PANE_SLOT,
  SETTINGS_NAMESPACE,
} from './config.js';
import { EnabledToggle, EnabledTogglePane } from './EnabledToggle.js';
import { NS, en, zh } from './locales.js';
import { createNotifyDefinition } from './notify-node.js';
import { NOTIFY_NODE_KIND } from './notify-node.js';
import { createNudgeDefinition } from './nudge-node.js';
import { NUDGE_NODE_KIND } from './nudge-node.js';
import type { CardHooks } from './NotifyCard.js';
import { NotifyNodeView } from './NotifyNodeView.js';
import { NudgeRowView } from './NudgeRowView.js';
import controlsCss from '../../../../tools/ui/config-controls.css';
import configCss from './ConfigCard.css';
import cardCss from './NotifyCard.css';
import nudgeCss from './NudgeRow.css';
import toggleCss from './EnabledToggle.css';

export { NS } from './locales.js';


export const name = BUNDLE_NAME;

export const inject = ['configForms', 'slots', 'locale', 'uiConversation'];

const SHEETS: readonly (readonly [string, string])[] = [
  ['NotifyCard.css', cardCss],
  ['NudgeRow.css', nudgeCss],
  ['ConfigCard.css', controlsCss + configCss],
  ['EnabledToggle.css', toggleCss],
];

function injectStyles(): void {
  if (typeof document === 'undefined') return;
  for (const [file, css] of SHEETS) {
    const key = `${BUNDLE_NAME}/${file}`;
    const existing = document.head.querySelector<HTMLStyleElement>(`style[data-plugin-css="${key}"]`);
    const tag = existing ?? document.createElement('style');
    tag.dataset.plugin = BUNDLE_NAME;
    tag.dataset.pluginCss = key;
    tag.textContent = css;
    if (existing === null) document.head.appendChild(tag);
  }
}

function removeStyles(): void {
  if (typeof document === 'undefined') return;
  for (const tag of document.head.querySelectorAll(`style[data-plugin="${BUNDLE_NAME}"]`)) tag.remove();
}

export function apply(ctx: ClientContext, config: SyncedConfig<PluginConfig>): void {
  const cardHooks: CardHooks = {
    collapsible: config.collapsible,
    summaryRender: config.summaryRender,
    bodyExpandedByDefault: config.bodyExpandedByDefault,
    showTime: config.showTime,
  };
  ctx.effect(() => {
    injectStyles();
    return () => { removeStyles(); };
  }, 'dsh-notify-user: stylesheets');

  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-notify-user: dictionaries');

  ctx.effect(
    () => {
      const disposeCard = ctx.uiConversation.events.register(createNotifyDefinition());
      const disposeNudge = ctx.uiConversation.events.register(createNudgeDefinition());
      return () => { disposeNudge(); disposeCard(); };
    },
    'dsh-notify-user: conversation nodes',
  );

  ctx.slots.inject('conversation.chat.node', () => ctx.slots.register({
    name: 'conversation.chat.node',
    key: NOTIFY_NODE_KIND,
    locale: NS,
    inject: () => ({ hooks: cardHooks }),
  }, NotifyNodeView));

  ctx.slots.inject('conversation.chat.node', () => ctx.slots.register({
    name: 'conversation.chat.node',
    key: NUDGE_NODE_KIND,
    locale: NS,
  }, NudgeRowView));

  const openSettings = (): boolean => {
    const navigation = ctx.get('pluginNavigation');
    if (navigation === undefined) return false;
    navigation.openBundle(BUNDLE_NAME);
    return true;
  };
  const hasSettingsEntry = (): boolean => ctx.get('pluginNavigation') !== undefined;
  const menuInjected = () => ({
    form: ctx.configForms.get(SETTINGS_NAMESPACE),
    openSettings,
    hasSettingsEntry,
  });

  ctx.slots.inject(MODEL_OPTIONS_SLOT, () => ctx.slots.register({
    name: MODEL_OPTIONS_SLOT,
    id: 'notify-user-enabled',
    locale: NS,
    inject: menuInjected,
  }, EnabledToggle));

  ctx.slots.inject(MODEL_PANE_SLOT, () => ctx.slots.register({
    name: MODEL_PANE_SLOT,
    key: MODEL_PANE_KEY,
    locale: NS,
    inject: menuInjected,
  }, EnabledTogglePane));

  ctx.effect(() => ctx.configForms.whileServed([SETTINGS_NAMESPACE], () => ctx.slots.inject(
    BUNDLE_CONFIG_SLOT,
    () => ctx.slots.register({
      name: BUNDLE_CONFIG_SLOT,
      key: BUNDLE_NAME,
      locale: NS,
      inject: () => ({ form: ctx.configForms.get(SETTINGS_NAMESPACE) }),
    }, ConfigCard),
  )), 'dsh-notify-user: plugins page config');
}
