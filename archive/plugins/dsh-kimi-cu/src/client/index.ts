import type { Context as ClientContext } from '@deepseek-ai/cordis';
import type {} from '@deepseek-ai/dsh-client-locale/client';
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client';
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client';

import { ConfigCard } from './ConfigCard.tsx';
import cardCss from './ConfigCard.css';
import { NS, en, zh } from './locales.ts';

export const name = '@lynn123411/dsh-kimi-cu';

export const inject = ['slots', 'locale'];

const BUNDLE_CONFIG_SLOT = 'plugins.bundle.config';

const STYLE_KEY = name + '/ConfigCard.css';

function injectStyles(): void {
  if (typeof document === 'undefined') return;
  const existing = document.head.querySelector<HTMLStyleElement>(`style[data-plugin-css="${STYLE_KEY}"]`);
  const tag = existing ?? document.createElement('style');
  tag.dataset.plugin = name;
  tag.dataset.pluginCss = STYLE_KEY;
  tag.textContent = cardCss;
  if (existing === null) document.head.appendChild(tag);
}

function removeStyles(): void {
  if (typeof document === 'undefined') return;
  for (const tag of document.head.querySelectorAll(`style[data-plugin="${name}"]`)) tag.remove();
}

export function apply(ctx: ClientContext): void {
  ctx.effect(() => {
    injectStyles();
    return () => {
      removeStyles();
    };
  }, 'dsh-kimi-cu: stylesheets');

  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-kimi-cu: dictionaries');

  ctx.slots.inject(BUNDLE_CONFIG_SLOT, () => ctx.slots.register({
    name: BUNDLE_CONFIG_SLOT,
    key: name,
    locale: NS,
  }, ConfigCard));
}
