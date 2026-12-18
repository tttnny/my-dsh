import type { Context as ClientContext } from '@deepseek-ai/cordis';

import { normalizeThemeConfig, SETTINGS_NAMESPACE } from '../shared/config.ts';
import { FONT_SPECS, FONTS_PATH } from '../shared/fonts.ts';
import { CARD_CSS } from './card-css.ts';
import { FontCard, type ConfigForm } from './card.tsx';
import { en, NS, zh } from './locales.ts';
import { buildStylesheet, preloadFiles, ROOT_ATTRIBUTE, WARM_THEME } from './stylesheet.ts';

export const name = '@lynn123411/dsh-theme';

export const inject = ['configForms', 'slots', 'locale'];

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
  };
}

function readCssVariable(name: string): string {
  const body = typeof document === 'undefined' ? null : document.body;
  if (body === null) return '';
  const inline = body.style?.getPropertyValue?.(name) ?? '';
  if (inline.trim() !== '') return inline.trim();
  try {
    if (typeof getComputedStyle !== 'function') return '';
    return getComputedStyle(body).getPropertyValue(name).trim();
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

export function apply(ctx: ClientContext): void {
  if (typeof document === 'undefined') return;
  const services = ctx as unknown as ClientServices;

  ctx.effect(() => services.locale.register(NS, { zh, en }), 'dsh-theme: dictionaries');

  ctx.effect(() => {
    const element = document.createElement('style');
    element.id = CARD_STYLE_ID;
    element.dataset.plugin = name;
    element.textContent = CARD_CSS;
    document.head.append(element);
    return () => { element.remove(); };
  }, 'dsh-theme: card stylesheet');

  ctx.effect(() => {
    const form = services.configForms.get(SETTINGS_NAMESPACE);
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

  ctx.effect(() => services.configForms.whileServed([SETTINGS_NAMESPACE], () => services.slots.inject(
    BUNDLE_CONFIG_SLOT,
    () => services.slots.register({
      name: BUNDLE_CONFIG_SLOT,
      key: name,
      locale: NS,
      inject: () => ({ form: services.configForms.get(SETTINGS_NAMESPACE) }),
    }, FontCard),
  )), 'dsh-theme: bundle config card');
}
