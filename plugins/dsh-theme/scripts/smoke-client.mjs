import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { JSDOM } from 'jsdom';
import * as React from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import * as ReactDOM from 'react-dom';
import * as zod from 'zod';

import { FONT_SPECS } from '../src/shared/fonts.ts';
import { CHAT_ENHANCEMENT_KEYS, ENHANCEMENT_KEYS, FONT_PRESETS, GLOBAL_ENHANCEMENT_KEYS, TOP_ENHANCEMENT_KEYS } from '../src/shared/config.ts';
import { ENHANCEMENT_THEME } from '../src/client/stylesheet.ts';

assert.deepEqual(FONT_PRESETS, ['native', 'claude']);

const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
const { name: pkgName, dsh } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const primitivesId = '@deepseek-ai/dsh-client-ui-primitives';
assert.ok(dsh.client.inject.includes(primitivesId));

const dom = new JSDOM(`<!doctype html>
<html>
  <head></head>
  <body>
    <div class="root_abc123" data-phase="hero">
      <div class="stack_def456">
        <span id="hero-title" class="h4sh_titleGroup"><span>探索未至之境</span></span>
      </div>
    </div>
    <div data-chat-flow-kind="assistant-step">
      <div id="assistant-markdown" class="m3dd_markdown">
        <h1 id="assistant-h1">Heading</h1>
        <h2 id="assistant-h2">Subheading</h2>
        <p>正文段落正文</p>
        <table>
          <thead><tr><th id="assistant-th">Head</th></tr></thead>
          <tbody><tr><td id="assistant-td">Cell</td></tr></tbody>
        </table>
        <pre><code>const answer = 42;</code></pre>
      </div>
    </div>
    <div data-chat-flow-kind="assistant-step">
      <div id="plain-markdown" class="markdown"><p>Settled markdown</p></div>
    </div>
    <div id="outside-markdown" class="m3dd_markdown"><p>Not in an assistant step</p></div>
    <div id="outside-title" class="h4sh_titleGroup">Not in hero</div>
    <div id="composer-input" contenteditable="true" role="textbox" aria-multiline="true" data-composer-input></div>
  </body>
</html>`, { url: 'http://localhost/', pretendToBeVisual: true });

const { window } = dom;
const setGlobal = (key, value) => {
  try {
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  } catch {
    globalThis[key] = value;
  }
};
setGlobal('window', window);
setGlobal('document', window.document);
setGlobal('MutationObserver', window.MutationObserver);
setGlobal('getComputedStyle', window.getComputedStyle.bind(window));
setGlobal('navigator', window.navigator);
setGlobal('HTMLElement', window.HTMLElement);
setGlobal('Element', window.Element);
setGlobal('Node', window.Node);
setGlobal('Event', window.Event);
setGlobal('MouseEvent', window.MouseEvent);
setGlobal('IS_REACT_ACT_ENVIRONMENT', true);

const { createRoot } = await import('react-dom/client');
const act = React.act;

const flush = (ms = 0) => new Promise((resolveFlush) => setTimeout(resolveFlush, ms));

let exported;
const primitives = {
  Switch({ checked, onChange, label, describedBy, disabled }) {
    return React.createElement('button', {
      'data-primitive': 'Switch',
      role: 'switch', disabled, 'aria-checked': checked, 'aria-label': label,
      'aria-describedby': describedBy, onClick: () => onChange(!checked),
    });
  },
  Button({ size, variant, ...props }) {
    assert.equal(size, 'sm');
    assert.equal(variant, 'outline');
    return React.createElement('button', { ...props, 'data-primitive': 'Button' });
  },
  SegmentedTabs({ items, value, onChange, label }) {
    return React.createElement(
      'div',
      { role: 'tablist', 'aria-label': label, 'data-primitive': 'SegmentedTabs' },
      items.map((item) => React.createElement('button', {
        key: item.value, id: item.id, role: 'tab', 'aria-selected': item.value === value,
        'aria-controls': item.panelId, onClick: () => onChange(item.value),
      }, item.label)),
    );
  },
  Menu({ anchor, items = [], selectedId, onSelect }) {
    return React.createElement('div', { 'data-primitive': 'Menu' },
      anchor,
      React.createElement('div', { role: 'menu' }, items.map((item) => React.createElement('button', {
        key: item.id, 'data-menu-id': item.id, 'aria-selected': item.id === selectedId,
        onClick: () => onSelect(item.id),
      }, item.label))),
    );
  },
  Input({ className, ...props }) {
    return React.createElement('span', { className, 'data-primitive': 'Input' }, React.createElement('input', props));
  },
  MarkdownText({ text }) {
    return React.createElement('div', { 'data-primitive': 'MarkdownText' }, text);
  },
};
const loaded = [];
window.__ModuleLoader__ = {
  load({ id, factory }) {
    loaded.push(id);
    exported = factory((spec) => {
      if (spec === 'react') return React;
      if (spec === 'react/jsx-runtime') return jsxRuntime;
      if (spec === 'react-dom') return ReactDOM;
      if (spec === 'zod') return zod;
      if (spec === primitivesId || spec === `${primitivesId}/client`) return primitives;
      if (spec === '@deepseek-ai/dsh-client-store') return { useSnapshot: () => ({}) };
      throw new Error(`unexpected require: ${spec}`);
    });
  },
};

await import(`${pathToFileURL(join(root, 'lib/client.js')).href}?smoke=${Date.now()}`);

assert.equal(loaded[0], pkgName);
assert.equal(exported.name, pkgName);
assert.deepEqual(exported.inject, ['configForms', 'slots', 'locale', 'theme']);
assert.ok(dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-theme'));
assert.equal(document.documentElement.hasAttribute('data-dsh-theme'), false);

let snapshot = {
  status: 'ready',
  value: { fontPreset: 'claude', palette: 'warm', markdown: true, workspaceActivity: true, hoverPreview: true },
  writable: true,
  revision: 1,
};
let failNext = false;
const formListeners = new Set();
const notify = () => { for (const listener of [...formListeners]) listener(); };
const form = {
  getSnapshot: () => snapshot,
  subscribe(listener) { formListeners.add(listener); return () => { formListeners.delete(listener); }; },
  async set(field, value) {
    if (failNext) { failNext = false; return false; }
    snapshot = { ...snapshot, value: { ...snapshot.value, [field]: value }, revision: snapshot.revision + 1 };
    notify();
    return true;
  },
  update(next) { snapshot = next; notify(); },
  listenerCount: () => formListeners.size,
};

const slotRegistrations = [];
const localeRegistrations = [];
const serviceState = { slotDisposed: false, localeDisposed: false, whileServedDisposed: false };
let themeSnapshot = {
  active: { colorScheme: 'light' },
  fontFamilies: { text: '', code: '' },
};
const themeLayers = new Map();
const themeListeners = new Set();
const emitTheme = () => { for (const listener of [...themeListeners]) listener(themeSnapshot); };
const theme = {
  getTheme: () => themeSnapshot,
  overrideTokens(source, tokens) {
    themeLayers.set(source, tokens);
    emitTheme();
    return () => { if (themeLayers.get(source) === tokens) { themeLayers.delete(source); emitTheme(); } };
  },
};
const services = {
  configForms: {
    get(namespace) { assert.equal(namespace, 'dsh-theme'); return form; },
    whileServed(namespaces, register) {
      if (namespaces.includes('dsh-theme')) {
        const dispose = register(new Set(namespaces));
        return () => { serviceState.whileServedDisposed = true; dispose?.(); };
      }
      return () => {};
    },
  },
  slots: {
    inject(slot, register) { assert.ok(['plugins.bundle.config', 'shell.overlay'].includes(slot)); return register(); },
    register(options, component) { slotRegistrations.push({ options, component }); return () => { serviceState.slotDisposed = true; }; },
  },
  locale: {
    register(namespace, dictionaries) { localeRegistrations.push({ namespace, dictionaries }); return () => { serviceState.localeDisposed = true; }; },
  },
  theme,
};
const cleanups = [];
const ctx = new Proxy({
  effect(callback, label) { assert.equal(typeof label, 'string'); const cleanup = callback(); if (typeof cleanup === 'function') cleanups.push(cleanup); return () => { cleanup?.(); }; },
  inject(deps, setup) { assert.ok(Array.isArray(deps)); assert.equal(typeof setup, 'function'); return { dispose() {} }; },
  on(event, listener) { assert.equal(event, 'theme/change'); themeListeners.add(listener); return () => { themeListeners.delete(listener); }; },
}, {
  get(target, property) {
    if (typeof property === 'symbol' || property === 'then') return undefined;
    if (property in target) return target[property];
    if (property in services) return services[property];
    throw new Error(`cannot get property "${String(property)}" without inject`);
  },
});
assert.throws(() => ctx.unrelatedService, /without inject/);

exported.apply(ctx);
assert.equal(document.documentElement.hasAttribute('data-dsh-theme'), true);
assert.equal(document.getElementById('dsh-theme-sheet'), null, 'no dynamically rebuilt stylesheet');
const cssOf = (name) => document.head.querySelector(`style[data-plugin-css="@lynn123411/dsh-theme/${name}"]`)?.textContent ?? '';
const faces = cssOf('font-faces.css');
assert.equal((faces.match(/@font-face/g) ?? []).length, 8);
assert.equal((faces.match(/unicode-range:/g) ?? []).length, 5);
assert.ok(cssOf('font-application.css').includes("html[data-dsh-theme][data-dsh-fonts='on'] body"));
assert.ok(cssOf('enhancement.css').includes("data-native-plus='on'"));
const preloads = () => [...document.querySelectorAll('link[rel="preload"][as="font"]')];
const preloadNames = () => preloads().map((link) => link.getAttribute('data-dsh-theme-preload'));
assert.equal(document.documentElement.getAttribute('data-dsh-fonts'), 'on');
assert.deepEqual(preloadNames(), ['AnthropicSerifWebText.ttf', 'AnthropicSansWebText.ttf', 'AnthropicMonoWeb.ttf']);
const fontUrls = preloads().map((link) => link.getAttribute('href'));
assert.ok(fontUrls.every((href) => /^dsh-theme\/fonts\/[^?]+\?v=[A-Za-z0-9_-]+$/.test(href)), 'preload URLs carry content hashes');
assert.ok(faces.includes(`url('${fontUrls[0]}')`), 'font-face uses the same versioned URL');
assert.equal((faces.match(/\?v=[A-Za-z0-9_-]+'/g) ?? []).length, 8);
assert.deepEqual([...themeLayers.keys()].sort(), ['@lynn123411/dsh-theme:fonts', '@lynn123411/dsh-theme:warm']);
assert.equal(themeLayers.get('@lynn123411/dsh-theme:warm')['--dsw-alias-bg-base'].light, '#faf9f6');
assert.equal(themeLayers.get('@lynn123411/dsh-theme:fonts')['--dsh-claude-font-prose'].light,
  "'Anthropic Serif Web Text', 'Noto Serif SC', var(--dsh-font-family-text-default, serif)");
assert.equal(themeLayers.get('@lynn123411/dsh-theme:fonts')['--dsh-claude-font-ui'].dark,
  themeLayers.get('@lynn123411/dsh-theme:fonts')['--dsh-claude-font-ui'].light);

assert.equal(localeRegistrations.length, 1);
assert.equal(localeRegistrations[0].namespace, 'dshTheme');
assert.equal(localeRegistrations[0].dictionaries.zh['fonts.title'], '字体');
assert.equal(localeRegistrations[0].dictionaries.zh['fontPreset.native'], 'DSH 原生字体');
assert.equal(localeRegistrations[0].dictionaries.zh['fontPreset.claude'], 'Claude 字体');
assert.deepEqual(Object.keys(localeRegistrations[0].dictionaries.zh).sort(), Object.keys(localeRegistrations[0].dictionaries.en).sort());
const configSlot = slotRegistrations.find((entry) => entry.options.name === 'plugins.bundle.config');
assert.ok(configSlot);
assert.ok(slotRegistrations.some((entry) => entry.options.name === 'shell.overlay'));
const { options, component: FontCard } = configSlot;
assert.equal(options.key, pkgName);
assert.equal(options.locale, 'dshTheme');
const injected = options.inject();
assert.equal(injected.form, form);

const cardHost = document.createElement('div');
document.body.append(cardHost);
const dictionary = localeRegistrations[0].dictionaries.zh;
const t = (key) => dictionary[key] ?? key;
let cardRoot;
await act(async () => { cardRoot = createRoot(cardHost); cardRoot.render(React.createElement(FontCard, { t, form: injected.form })); });
const cardText = () => cardHost.textContent;
const switchOf = (key) => cardHost.querySelector(`[data-config-key="${key}"] [data-primitive="Switch"]`);
const groups = cardHost.querySelectorAll('.my-dsh-config-group');
assert.equal(groups.length, 8);
assert.ok(cardHost.querySelector('.my-dsh-config-form.my-dsh-config-form-wide'), 'theme settings use the wide config page');
assert.equal(cardHost.querySelectorAll('[role="tab"]').length, 0, 'no tabs for the setting groups');
const switchKeys = ['markdown', ...ENHANCEMENT_KEYS, 'workspaceActivity', 'hoverPreview'];
assert.equal(cardHost.querySelectorAll('[role="switch"]').length, switchKeys.length);
for (const key of switchKeys) assert.ok(switchOf(key), key);
assert.equal(switchOf('inlineCode'), null);
assert.equal(switchOf('inlineStroke'), null);
assert.equal(switchOf('selectedState'), null);
assert.equal(switchOf('selection'), null);
assert.equal(switchOf('focusRing'), null);
assert.equal(document.documentElement.hasAttribute('data-np-selected-state'), false);
assert.equal(document.documentElement.hasAttribute('data-np-selection'), false);
assert.equal(document.documentElement.hasAttribute('data-np-focus-ring'), false);
assert.ok([...document.querySelectorAll('style[data-plugin-css]')].some((style) => style.getAttribute('data-plugin-css')?.endsWith('/theme-colors.css')));
assert.equal(groups[2].querySelector('.my-dsh-config-title').textContent, t('conv.markdownTitle'));
assert.equal(groups[3].querySelector('.my-dsh-config-title').textContent, t('conv.chatTitle'));
assert.equal(groups[4].querySelector('.my-dsh-config-title').textContent, t('conv.topTitle'));
assert.equal(groups[5].querySelector('.my-dsh-config-title').textContent, t('conv.globalTitle'));
assert.equal(groups[2].querySelectorAll('[role="switch"]').length, 1, 'the master switch sits alone in its group');
assert.equal(groups[3].querySelectorAll('[role="switch"]').length, CHAT_ENHANCEMENT_KEYS.length);
assert.equal(groups[4].querySelectorAll('[role="switch"]').length, TOP_ENHANCEMENT_KEYS.length);
assert.equal(groups[5].querySelectorAll('[role="switch"]').length, GLOBAL_ENHANCEMENT_KEYS.length);
const gridKeys = (group) => [...cardHost.querySelectorAll(`[data-enhance-group="${group}"] .my-dsh-config-row`)].map((row) => row.querySelector('[data-config-key]')?.getAttribute('data-config-key'));
assert.deepEqual(gridKeys('chat'), [...CHAT_ENHANCEMENT_KEYS]);
assert.deepEqual(gridKeys('top'), [...TOP_ENHANCEMENT_KEYS]);
assert.deepEqual(gridKeys('global'), [...GLOBAL_ENHANCEMENT_KEYS]);
assert.equal(cardHost.querySelectorAll('.dsh-cf-enhance-grid').length, 3);
assert.equal(document.documentElement.hasAttribute('data-np-markdown'), false);
assert.equal(cardHost.querySelectorAll('.dsh-cf-sample-line').length, 3);
assert.ok(cardHost.querySelector('.dsh-np-preview').hasAttribute('data-native-plus'));
assert.ok(cardHost.querySelectorAll('.dsh-np-preview [data-changed-files]').length === 1);
assert.equal(cardHost.querySelectorAll('.dsh-sbp-delay-input').length, 0);
const palette = () => cardHost.querySelector('[data-config-key="palette"] [data-primitive="Button"]');
assert.equal(palette().getAttribute('aria-label'), `${t('field.palette')} · ${t('palette.warm')}`);
assert.equal(fontButton().getAttribute('aria-label'), `${t('field.fontPreset')} · ${t('fontPreset.claude')}`);

async function clickSwitch(key) {
  await act(async () => { switchOf(key).dispatchEvent(new window.MouseEvent('click', { bubbles: true })); await flush(); });
}
async function choosePalette(value) {
  await act(async () => { palette().dispatchEvent(new window.MouseEvent('click', { bubbles: true })); await flush(); });
  await act(async () => { cardHost.querySelector(`[data-menu-id="${value}"]`).dispatchEvent(new window.MouseEvent('click', { bubbles: true })); await flush(); });
}
function fontButton() { return cardHost.querySelector('[data-config-key="fontPreset"] [data-primitive="Button"]'); }
async function chooseFont(value) {
  await act(async () => { fontButton().dispatchEvent(new window.MouseEvent('click', { bubbles: true })); await flush(); });
  const item = [...cardHost.querySelectorAll(`[data-menu-id="${value}"]`)].find((el) => el.textContent.trim() === t(`fontPreset.${value}`));
  if (!item) throw new Error(`font option not found: ${value}`);
  await act(async () => { item.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); await flush(); });
}

await chooseFont('native');
assert.equal(form.getSnapshot().value.fontPreset, 'native');
assert.equal(document.documentElement.hasAttribute('data-dsh-fonts'), false);
assert.equal(themeLayers.has('@lynn123411/dsh-theme:fonts'), false);
assert.deepEqual(preloadNames(), []);
assert.ok((cssOf('font-faces.css').match(/@font-face/g) ?? []).length === 8, 'static faces remain inert');
await chooseFont('claude');
assert.equal(form.getSnapshot().value.fontPreset, 'claude');
assert.equal(themeLayers.has('@lynn123411/dsh-theme:fonts'), true);
assert.equal(preloadNames().length, 3);

await clickSwitch('markdown');
assert.equal(form.getSnapshot().value.markdown, false);
assert.equal(document.documentElement.hasAttribute('data-native-plus'), false);
assert.equal(cardHost.querySelector('.dsh-np-preview').hasAttribute('data-native-plus'), false);
assert.equal(switchOf('headings').disabled, true, 'the master switch locks its sub-switches');
assert.equal(switchOf('headerTabs').disabled, false, 'the top header switch is independent of the master switch');
assert.equal(document.documentElement.getAttribute('data-np-header-tabs'), 'on');
await clickSwitch('markdown');
assert.equal(document.documentElement.getAttribute('data-native-plus'), 'on');
assert.equal(cardHost.querySelector('.dsh-np-preview').getAttribute('data-np-headings'), 'on');
assert.equal(switchOf('headings').disabled, false);

await clickSwitch('headings');
assert.equal(form.getSnapshot().value.headings, false);
assert.equal(document.documentElement.hasAttribute('data-np-headings'), false);
assert.equal(cardHost.querySelector('.dsh-np-preview').hasAttribute('data-np-headings'), false);
await clickSwitch('headings');
assert.equal(document.documentElement.getAttribute('data-np-headings'), 'on');
assert.equal(cardHost.querySelector('.dsh-np-preview').getAttribute('data-np-headings'), 'on');

await clickSwitch('bubbles');
assert.equal(form.getSnapshot().value.bubbles, false);
assert.equal(document.documentElement.hasAttribute('data-np-bubbles'), false);
assert.equal(cardHost.querySelector('.dsh-np-preview').hasAttribute('data-np-bubbles'), false);
await clickSwitch('bubbles');
assert.equal(document.documentElement.getAttribute('data-np-bubbles'), 'on');

await choosePalette('native');
assert.equal(themeLayers.has('@lynn123411/dsh-theme:warm'), false);
await choosePalette('warm');
assert.equal(themeLayers.has('@lynn123411/dsh-theme:warm'), true);

await act(async () => { themeSnapshot = { ...themeSnapshot, active: { colorScheme: 'dark' } }; emitTheme(); await flush(); });
assert.equal(themeLayers.has('@lynn123411/dsh-theme:warm'), false, 'dark scheme keeps the native palette');
await act(async () => { themeSnapshot = { ...themeSnapshot, active: { colorScheme: 'light' } }; emitTheme(); await flush(); });
assert.equal(themeLayers.has('@lynn123411/dsh-theme:warm'), true);
await act(async () => { themeSnapshot = { ...themeSnapshot, fontFamilies: { text: '"Inter", sans-serif', code: '"Fira Code", monospace' } }; emitTheme(); await flush(); });
await act(async () => { themeSnapshot = { ...themeSnapshot, active: { colorScheme: 'light' } }; emitTheme(); await flush(); });
assert.equal(themeLayers.has('@lynn123411/dsh-theme:warm'), true);

await choosePalette('green');
assert.equal(themeLayers.has('@lynn123411/dsh-theme:warm'), false);
assert.equal(themeLayers.has('@lynn123411/dsh-theme:green'), true);
assert.equal(themeLayers.get('@lynn123411/dsh-theme:green')['--dsw-alias-bg-base'].light, '#e7ece7');
assert.equal(themeLayers.get('@lynn123411/dsh-theme:green')['--np-panel-fill'].light, '#dce7db');
assert.equal(themeLayers.get('@lynn123411/dsh-theme:green')['--dsw-alias-markdown-inline-code'].light, '#dfe3df');
await act(async () => { themeSnapshot = { ...themeSnapshot, active: { colorScheme: 'dark' } }; emitTheme(); await flush(); });
assert.equal(themeLayers.has('@lynn123411/dsh-theme:green'), false, 'dark scheme keeps the native palette');
await act(async () => { themeSnapshot = { ...themeSnapshot, active: { colorScheme: 'light' } }; emitTheme(); await flush(); });
assert.equal(themeLayers.has('@lynn123411/dsh-theme:green'), true);
await choosePalette('warm');
assert.equal(themeLayers.has('@lynn123411/dsh-theme:green'), false);
assert.equal(themeLayers.has('@lynn123411/dsh-theme:warm'), true);

await act(async () => { themeSnapshot = { ...themeSnapshot, fontFamilies: { text: '"Inter", sans-serif', code: '"Fira Code", monospace' } }; emitTheme(); await flush(); });
assert.equal(themeLayers.get('@lynn123411/dsh-theme:fonts')['--dsh-claude-font-prose'].light,
  "'Inter', 'Anthropic Serif Web Text', 'Noto Serif SC', sans-serif");
assert.equal(themeLayers.get('@lynn123411/dsh-theme:fonts')['--dsh-claude-font-code'].light,
  "'Fira Code', 'Anthropic Mono Web', 'Noto Sans SC', monospace");
await act(async () => { themeSnapshot = { ...themeSnapshot, fontFamilies: { text: '', code: '' } }; emitTheme(); await flush(); });

failNext = true;
await chooseFont('native');
assert.equal(form.getSnapshot().value.fontPreset, 'claude');
assert.ok(cardText().includes('没有保存成功'));
await act(async () => { cardHost.querySelector('.my-dsh-config-alert [data-primitive="Button"]').click(); await flush(); });
assert.equal(form.getSnapshot().value.fontPreset, 'native');
assert.ok(!cardText().includes('没有保存成功'));
await chooseFont('claude');
assert.equal(form.getSnapshot().value.fontPreset, 'claude');
await act(async () => {
  snapshot = { ...snapshot, value: { ...snapshot.value, fontPreset: 'obsidian' } };
  notify();
  await flush();
});
assert.equal(fontButton().getAttribute('aria-label'), `${t('field.fontPreset')} · ${t('fontPreset.native')}`);
assert.equal(document.documentElement.hasAttribute('data-dsh-fonts'), false);
assert.equal(themeLayers.has('@lynn123411/dsh-theme:fonts'), false);
assert.deepEqual(preloadNames(), []);
await clickSwitch('workspaceActivity');
assert.equal(form.getSnapshot().value.workspaceActivity, false);
await clickSwitch('workspaceActivity');
await clickSwitch('hoverPreview');
assert.equal(form.getSnapshot().value.hoverPreview, false);
await clickSwitch('hoverPreview');

await act(async () => { cardRoot.unmount(); });
assert.equal(form.listenerCount(), 2);
assert.equal(themeListeners.size, 1);
assert.ok(cleanups.length > 0);
for (const cleanup of cleanups.splice(0)) cleanup();
assert.equal(form.listenerCount(), 0);
assert.equal(themeListeners.size, 0);
assert.equal(themeLayers.size, 0);
assert.equal(document.documentElement.hasAttribute('data-dsh-theme'), false);
assert.equal(document.documentElement.hasAttribute('data-native-plus'), false);
assert.equal(document.documentElement.hasAttribute('data-dsh-fonts'), false);
assert.equal(document.getElementById('dsh-theme-card'), null);
assert.equal(document.head.querySelector('style[data-plugin-css="@lynn123411/dsh-theme/config-controls.css"]'), null);
assert.equal(preloads().length, 0);
assert.equal(serviceState.whileServedDisposed, true);
assert.equal(serviceState.slotDisposed, true);
assert.equal(serviceState.localeDisposed, true);
assert.equal(cardHost.children.length, 0);

console.log('smoke-client: PASS');
