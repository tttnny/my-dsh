import type { Context as ClientContext } from '@deepseek-ai/cordis';
import type {} from '@deepseek-ai/dsh-client-locale/client';
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client';
import type {} from '@deepseek-ai/dsh-client-ui-settings/client';
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client';
import type {} from '@deepseek-ai/dsh-client-ui-tool/client';
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client';
import type { SyncedConfig } from '@deepseek-ai/dsh-client-config/types';
import type { PluginConfig } from '../config.js';
import { NOTIFY_TOOL_NAME } from '../shared/config.js';
import { ConfigCard } from './ConfigCard.js';
import {
  BUNDLE_CONFIG_SLOT,
  BUNDLE_NAME,
  DEFAULT_CARD_PLACEMENT,
  MODEL_OPTIONS_SLOT,
  SETTINGS_NAMESPACE,
} from './config.js';
import { EnabledToggle } from './EnabledToggle.js';
import { NS, en, zh } from './locales.js';
import { NOTIFY_NODE_KIND, createNotifyDefinition } from './notify-node.js';
import type { CardHooks } from './NotifyCard.js';
import { NotifyNodeView } from './NotifyNodeView.js';
import { NotifyRow } from './NotifyRow.js';
import controlsCss from '../../../../tools/ui/config-controls.css';
import configCss from './ConfigCard.css';
import cardCss from './NotifyCard.css';
import toggleCss from './EnabledToggle.css';

export { NS } from './locales.js';


export const name = BUNDLE_NAME;

export const inject = ['configForms', 'slots', 'locale', 'uiConversation'];

const SHEETS: readonly (readonly [string, string])[] = [
  ['NotifyCard.css', cardCss],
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
    summaryOnly: config.summaryOnly,
    summaryRender: config.summaryRender,
    bodyExpandedByDefault: config.bodyExpandedByDefault,
    showTime: config.showTime,
  };
  ctx.effect(() => {
    injectStyles();
    return () => { removeStyles(); };
  }, 'dsh-notify-user: stylesheets');

  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-notify-user: dictionaries');

  ctx.effect(() => {
    let placement: 'boundary' | 'inline' | undefined;
    let dispose: (() => void) | undefined;
    const sync = (): void => {
      const next = config.cardPlacement.get() === 'inline' ? 'inline' : DEFAULT_CARD_PLACEMENT;
      if (next === placement) return;
      dispose?.();
      placement = next;
      dispose = next === 'boundary'
        ? ctx.uiConversation.events.register(createNotifyDefinition())
        : ctx.slots.inject('tool.call.toolview', () => ctx.slots.register({
          name: 'tool.call.toolview',
          key: NOTIFY_TOOL_NAME,
          locale: NS,
          inject: () => ({ hooks: cardHooks }),
        }, NotifyRow));
    };
    sync();
    const unsubscribe = config.cardPlacement.subscribe(sync);
    return () => {
      unsubscribe();
      dispose?.();
    };
  }, 'dsh-notify-user: card placement');

  ctx.slots.inject('conversation.chat.node', () => ctx.slots.register({
    name: 'conversation.chat.node',
    key: NOTIFY_NODE_KIND,
    locale: NS,
    inject: () => ({ hooks: cardHooks }),
  }, NotifyNodeView));

  ctx.slots.inject(MODEL_OPTIONS_SLOT, () => ctx.slots.register({
    name: MODEL_OPTIONS_SLOT,
    id: 'notify-user-enabled',
    locale: NS,
    inject: () => ({ form: ctx.configForms.get(SETTINGS_NAMESPACE) }),
  }, EnabledToggle));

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
