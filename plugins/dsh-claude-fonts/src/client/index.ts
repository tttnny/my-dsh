import type { Context as ClientContext } from '@deepseek-ai/cordis';

import { STYLESHEET } from './stylesheet.ts';

export const name = '@lynn123411/dsh-claude-fonts';

export const inject: string[] = [];

const STYLE_ID = 'dsh-claude-fonts-sheet';

export function apply(ctx: ClientContext): void {
  if (typeof document === 'undefined') return;
  ctx.effect(() => {
    const element = document.createElement('style');
    element.id = STYLE_ID;
    element.dataset.plugin = name;
    element.textContent = STYLESHEET;
    document.head.append(element);
    return () => {
      element.remove();
    };
  }, 'dsh-claude-fonts: stylesheet');
}
