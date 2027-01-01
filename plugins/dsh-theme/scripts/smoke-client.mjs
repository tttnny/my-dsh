import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { JSDOM, VirtualConsole } from 'jsdom';
import * as React from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import * as ReactDOM from 'react-dom';
import * as zod from 'zod';

import { FONT_SPECS } from '../src/shared/fonts.ts';
import { BEHAVIOR_ENHANCEMENT_KEYS, CHAT_ENHANCEMENT_KEYS, DEFAULT_THEME_CONFIG, FONT_PRESETS, normalizeThemeConfig } from '../src/shared/config.ts';

assert.deepEqual(FONT_PRESETS, ['native', 'claude']);
assert.equal(DEFAULT_THEME_CONFIG.blocks, true);

const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
const { name: pkgName, dsh } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const primitivesId = '@deepseek-ai/dsh-client-ui-primitives';
assert.ok(dsh.client.inject.includes(primitivesId));

const jsdomErrors = [];
const virtualConsole = new VirtualConsole();
virtualConsole.on('jsdomError', (error) => jsdomErrors.push(String(error?.message ?? error)));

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
        <blockquote id="assistant-quote">Quote</blockquote>
        <div class="tableScroll"><table><thead><tr><th id="assistant-th">Head</th></tr></thead></table></div>
        <div class="md-code-block"><div data-code-block-banner>Bash</div><pre><code>const answer = 42;</code></pre></div>
      </div>
    </div>
    <div id="composer-input" contenteditable="true" role="textbox" aria-multiline="true" data-composer-input></div>
  </body>
</html>`, { url: 'http://localhost/', pretendToBeVisual: true, virtualConsole });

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
  Menu({ anchor, items = [], selectedId, onSelect }) {
    return React.createElement('div', { 'data-primitive': 'Menu' },
      anchor,
      React.createElement('div', { role: 'menu' }, items.map((item) => React.createElement('button', {
        key: item.id, 'data-menu-id': item.id, 'aria-selected': item.id === selectedId,
        onClick: () => onSelect(item.id),
      }, item.label))),
    );
  },
  MarkdownText({ text }) {
    return React.createElement('div', { className: 'mock_markdown', 'data-primitive': 'MarkdownText' }, text);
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
assert.equal(document.documentElement.hasAttribute('data-dsh-theme'), false);

let snapshot = {
  status: 'ready',
  value: { fontPreset: 'claude', palette: 'warm', blocks: false },
  writable: true,
  revision: 1,
};
let failNext = false;
let rejectNext = false;
const formListeners = new Set();
const notify = () => { for (const listener of [...formListeners]) listener(); };
const mutateCalls = [];
const form = {
  getSnapshot: () => snapshot,
  subscribe(listener) { formListeners.add(listener); return () => { formListeners.delete(listener); }; },
  async set(field, value) {
    if (failNext) { failNext = false; return false; }
    snapshot = { ...snapshot, value: { ...snapshot.value, [field]: value }, revision: snapshot.revision + 1 };
    notify();
    return true;
  },
  async mutate(ops) {
    mutateCalls.push(ops);
    if (rejectNext) { rejectNext = false; throw new Error('simulated transport failure'); }
    if (failNext) { failNext = false; return false; }
    const value = { ...snapshot.value };
    for (const op of ops) {
      assert.equal(op.op, 'set');
      assert.equal(op.path.length, 1);
      value[op.path[0]] = op.value;
    }
    snapshot = { ...snapshot, value, revision: snapshot.revision + 1 };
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
    inject(slot, register) { assert.ok(['plugins.bundle.config', 'shell.overlay', 'sidebar.toggle.badge'].includes(slot)); return register(); },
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

exported.apply(ctx);
assert.equal(document.documentElement.hasAttribute('data-dsh-theme'), true);
const pluginStyles = () => [...document.head.querySelectorAll(`style[data-plugin="${pkgName}"]`)];
assert.equal(pluginStyles().length, 3, 'permanent plugin styles consolidate into exactly 3 style tags');
assert.deepEqual(pluginStyles().map((tag) => tag.getAttribute('data-plugin-css')), [
  `${pkgName}/base.css`, `${pkgName}/conversation.css`, `${pkgName}/sidebar.css`,
]);
assert.equal(document.getElementById('dsh-theme-sheet'), null, 'no dynamically rebuilt stylesheet');
for (const tag of pluginStyles()) {
  assert.ok(tag.sheet && tag.sheet.cssRules.length > 0, `${tag.getAttribute('data-plugin-css')} parsed into CSSOM rules`);
}
const cssOf = (name) => document.head.querySelector(`style[data-plugin-css="${pkgName}/${name}"]`)?.textContent ?? '';
assert.ok(cssOf('base.css').includes('--dsw-alias-markdown-quote-bar: var(--np-quote-bar)'));
assert.equal((cssOf('base.css').match(/@font-face/g) ?? []).length, FONT_SPECS.length);
assert.equal((cssOf('base.css').match(/unicode-range:/g) ?? []).length, 5);
assert.ok(cssOf('conversation.css').includes("data-native-plus='on'") && cssOf('conversation.css').includes('data-np-bubbles'));
assert.ok(!cssOf('conversation.css').includes('body:not('));
assert.ok(cssOf('conversation.css').includes('content: none;'));
assert.ok(cssOf('sidebar.css').includes('[data-sbp-running]') && cssOf('sidebar.css').includes('[data-sbp-preview'));
assert.ok(cssOf('sidebar.css').includes('[data-sbp-toggle-badge]'));

const preloads = () => [...document.querySelectorAll('link[rel="preload"][as="font"]')];
const preloadNames = () => preloads().map((link) => link.getAttribute('data-dsh-theme-preload'));
assert.equal(document.documentElement.getAttribute('data-dsh-fonts'), 'on');
assert.deepEqual(preloadNames(), ['AnthropicSerifWebText.ttf', 'AnthropicSansWebText.ttf', 'AnthropicMonoWeb.ttf']);
const fontUrls = preloads().map((link) => link.getAttribute('href'));
assert.ok(fontUrls.every((href) => /^dsh-theme\/fonts\/[^?]+\?v=[A-Za-z0-9_-]+$/.test(href)));
assert.ok(cssOf('base.css').includes(`url('${fontUrls[0]}')`));
assert.deepEqual([...themeLayers.keys()].sort(), ['@lynn123411/dsh-theme:fonts', '@lynn123411/dsh-theme:warm']);
assert.equal(themeLayers.get('@lynn123411/dsh-theme:fonts')['--dsh-claude-font-prose'].light,
  "'Anthropic Serif Web Text', 'Noto Serif SC', var(--dsh-font-family-text-default, serif)");
assert.ok(!themeLayers.get('@lynn123411/dsh-theme:fonts')['--dsh-claude-font-ui'].light.includes('Noto Sans SC'));

assert.equal(localeRegistrations.length, 1);
const dictionary = localeRegistrations[0].dictionaries.zh;
assert.deepEqual(Object.keys(dictionary).sort(), Object.keys(localeRegistrations[0].dictionaries.en).sort());
const configSlot = slotRegistrations.find((entry) => entry.options.name === 'plugins.bundle.config');
assert.ok(configSlot);
assert.equal(configSlot.options.key, pkgName);
assert.equal(configSlot.options.locale, 'dshTheme');
const injected = configSlot.options.inject();
assert.equal(injected.form, form);
const badgeSlot = slotRegistrations.find((entry) => entry.options.name === 'sidebar.toggle.badge');
assert.ok(badgeSlot, 'activity badge registers into the official collapsed-sidebar badge slot');
assert.equal(typeof badgeSlot.component, 'function');

const cardHost = document.createElement('div');
document.body.append(cardHost);
const t = (key) => dictionary[key] ?? key;
let cardRoot;
await act(async () => { cardRoot = createRoot(cardHost); cardRoot.render(React.createElement(configSlot.component, { t, form: injected.form })); });
const cardText = () => cardHost.textContent;
const switchOf = (key) => cardHost.querySelector(`[data-config-key="${key}"] [data-primitive="Switch"]`);
const groups = cardHost.querySelectorAll('.my-dsh-config-group');
assert.equal(groups.length, 4, 'four groups: appearance, chat & files, behavior, preview');
assert.deepEqual([...groups].map((g) => g.querySelector('.my-dsh-config-title').textContent), [
  t('appearance.title'), t('conv.chatTitle'), t('conv.behaviorTitle'), t('conv.previewTitle'),
]);
assert.ok(cardHost.querySelector('.my-dsh-config-form.my-dsh-config-form-wide'));
const switchKeys = [...CHAT_ENHANCEMENT_KEYS, ...BEHAVIOR_ENHANCEMENT_KEYS];
assert.equal(switchKeys.length, 7);
assert.equal(cardHost.querySelectorAll('[role="switch"]').length, 7);
for (const key of switchKeys) assert.ok(switchOf(key), key);
for (const removed of ['markdown', 'typography', 'headings', 'quotes', 'tables', 'rules', 'images', 'presentedFiles', 'questionReply', 'processActivity', 'settingsNav']) {
  assert.equal(switchOf(removed), null, `removed switch ${removed} not rendered`);
}
assert.equal(groups[0].querySelectorAll('[role="switch"]').length, 0);
assert.equal(groups[1].querySelectorAll('[role="switch"]').length, CHAT_ENHANCEMENT_KEYS.length);
assert.equal(groups[2].querySelectorAll('[role="switch"]').length, BEHAVIOR_ENHANCEMENT_KEYS.length);
assert.equal(groups[3].querySelectorAll('[role="switch"]').length, 0);
assert.equal(cardHost.querySelectorAll('.dsh-cf-enhance-grid').length, 1);
assert.equal(cardHost.querySelectorAll('.dsh-cf-sample-line').length, 1, 'font sample consolidated to one line');
const paletteRow = cardHost.querySelector('[data-config-key="palette"]').closest('.my-dsh-config-row');
const paletteHint = paletteRow.querySelector('.my-dsh-config-row-hint');
assert.equal(paletteHint.textContent, t('hint.palette'), 'palette row explains light-only scope');
assert.equal(cardHost.querySelector('[data-config-key="palette"] [data-primitive="Button"]').getAttribute('aria-describedby'), paletteHint.id);
assert.equal(switchOf('blocks').getAttribute('aria-checked'), 'false', 'legacy blocks:false reflected');
assert.ok(document.documentElement.hasAttribute('data-native-plus'));
assert.equal(document.documentElement.hasAttribute('data-np-blocks'), false, 'root projection follows normalized blocks=false');
assert.equal(document.documentElement.getAttribute('data-np-header-tabs'), 'on');

const preview = cardHost.querySelector('.dsh-np-preview');
assert.ok(preview && preview.hasAttribute('data-native-plus'));
const cfCard = preview.querySelector('[data-changed-files]');
assert.ok(cfCard, 'preview includes a data-changed-files card');
assert.equal(cardHost.querySelectorAll('.dsh-np-preview-file, .dsh-np-preview-tile, .dsh-np-preview-name').length, 0, 'no preview-only fake DOM classes');
const cfHeader = cfCard.firstElementChild;
assert.ok(cfHeader && cfHeader.tagName === 'DIV');
assert.equal(cfHeader.children.length, 2);
const cfTile = cfHeader.children[0];
assert.ok(cfTile.querySelector('svg'));
const cfTitles = cfHeader.children[1];
assert.equal(cfTitles.children.length, 2);
const convCss = cssOf('conversation.css');
assert.ok(convCss.includes('height: 60px;') && convCss.includes('padding: 8px 10px;'), 'shared header geometry rule present');
assert.ok(convCss.includes('width: 40px; height: 40px;') && convCss.includes('border-radius: var(--dsw-radius-sm);'));
assert.ok(convCss.includes('font-size: 13px; font-weight: 500; line-height: 20px;'));
assert.ok(convCss.includes('color: var(--dsw-alias-state-success-primary);') && convCss.includes('color: var(--dsw-alias-state-error-primary);'));
assert.ok(!/[0-9a-f]{6,}_[a-z]+/.test(convCss), 'plugin CSS never hardcodes official build hash prefixes');

const resetButton = () => cardHost.querySelector('.dsh-cf-toolbar [data-primitive="Button"]');
assert.ok(resetButton() && resetButton().textContent === t('action.resetDefault'));
assert.equal(resetButton().disabled, false);
await act(async () => { resetButton().dispatchEvent(new window.MouseEvent('click', { bubbles: true })); await flush(); });
assert.equal(mutateCalls.length, 1, 'reset calls form.mutate exactly once');
const resetOps = mutateCalls[0];
for (const [key, value] of Object.entries(DEFAULT_THEME_CONFIG)) {
  assert.ok(resetOps.some((op) => op.path.length === 1 && op.path[0] === key && op.value === value), `reset writes default field ${key}`);
}
const afterReset = normalizeThemeConfig(form.getSnapshot().value);
assert.deepEqual(afterReset, DEFAULT_THEME_CONFIG, 'reset writes every default field immediately');
assert.equal(resetButton().disabled, true, 'reset button disabled when config matches defaults');

async function clickSwitch(key) {
  await act(async () => { switchOf(key).dispatchEvent(new window.MouseEvent('click', { bubbles: true })); await flush(); });
}

await clickSwitch('blocks');
assert.equal(form.getSnapshot().value.blocks, false);
assert.equal(form.getSnapshot().value.tables, false);
assert.equal(form.getSnapshot().value.images, false);
assert.equal(resetButton().disabled, false);

failNext = true;
const beforeFailedReset = form.getSnapshot().value;
await act(async () => { resetButton().dispatchEvent(new window.MouseEvent('click', { bubbles: true })); await flush(); });
assert.equal(form.getSnapshot().value, beforeFailedReset, 'failed reset never fakes local state');
assert.ok(cardHost.querySelector('.my-dsh-config-alert'), 'failed reset shows .my-dsh-config-alert error');
await act(async () => { cardHost.querySelector('.my-dsh-config-alert [data-primitive="Button"]').click(); await flush(); });
assert.deepEqual(normalizeThemeConfig(form.getSnapshot().value), DEFAULT_THEME_CONFIG);
assert.equal(cardHost.querySelector('.my-dsh-config-alert'), null);
assert.equal(resetButton().disabled, true);

rejectNext = true;
const beforeRejectedSwitch = form.getSnapshot().value;
await clickSwitch('codeBlocks');
assert.equal(form.getSnapshot().value, beforeRejectedSwitch, 'rejected mutate promise never fakes local state');
const rejectedAlert = cardHost.querySelector('.my-dsh-config-alert');
assert.ok(rejectedAlert, 'rejected mutate promise shows ConfigError');
await act(async () => { rejectedAlert.querySelector('[data-primitive="Button"]').click(); await flush(); });
assert.equal(form.getSnapshot().value.codeBlocks, false);
assert.equal(cardHost.querySelector('.my-dsh-config-alert'), null, 'retry after rejected mutate clears error');

await clickSwitch('headerTabs');
assert.equal(document.documentElement.hasAttribute('data-np-header-tabs'), false);
assert.equal(document.documentElement.getAttribute('data-np-blocks'), 'on');
await clickSwitch('headerTabs');

await clickSwitch('bubbles');
assert.equal(form.getSnapshot().value.bubbles, false);
assert.equal(form.getSnapshot().value.questionReply, false, 'merged bubbles switch writes questionReply together');
assert.equal(document.documentElement.hasAttribute('data-np-bubbles'), false);
assert.equal(preview.hasAttribute('data-np-bubbles'), false);

await act(async () => {
  form.update({ status: 'ready', writable: true, revision: 50, value: { questionReply: false, presentedFiles: false, tables: false } });
  await flush();
});
assert.equal(switchOf('bubbles').getAttribute('aria-checked'), 'false');
assert.equal(switchOf('changedFiles').getAttribute('aria-checked'), 'false');
assert.equal(switchOf('blocks').getAttribute('aria-checked'), 'false');
await clickSwitch('bubbles');
assert.equal(switchOf('bubbles').getAttribute('aria-checked'), 'true', 're-enabling merged bubbles clears legacy false too');
await clickSwitch('bubbles');

const paletteButton = () => cardHost.querySelector('[data-config-key="palette"] [data-primitive="Button"]');
async function choosePalette(value) {
  await act(async () => { paletteButton().dispatchEvent(new window.MouseEvent('click', { bubbles: true })); await flush(); });
  await act(async () => { cardHost.querySelector(`[data-menu-id="${value}"]`).dispatchEvent(new window.MouseEvent('click', { bubbles: true })); await flush(); });
}
await choosePalette('native');
assert.equal(themeLayers.has('@lynn123411/dsh-theme:warm'), false);
await choosePalette('warm');
assert.equal(themeLayers.has('@lynn123411/dsh-theme:warm'), true);
await act(async () => { themeSnapshot = { ...themeSnapshot, active: { colorScheme: 'dark' } }; emitTheme(); await flush(); });
assert.equal(themeLayers.has('@lynn123411/dsh-theme:warm'), false, 'dark scheme keeps native palette tokens');
await act(async () => { themeSnapshot = { ...themeSnapshot, active: { colorScheme: 'light' } }; emitTheme(); await flush(); });

const fontButton = () => cardHost.querySelector('[data-config-key="fontPreset"] [data-primitive="Button"]');
await act(async () => { fontButton().dispatchEvent(new window.MouseEvent('click', { bubbles: true })); await flush(); });
await act(async () => {
  [...cardHost.querySelectorAll('[data-menu-id="claude"]')].find((el) => el.textContent.trim() === t('fontPreset.claude'))
    .dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await flush();
});
await act(async () => {
  themeSnapshot = { ...themeSnapshot, fontFamilies: { text: '"Inter", sans-serif', code: '"Fira Code", monospace' } };
  emitTheme();
  await flush();
});
assert.equal(themeLayers.get('@lynn123411/dsh-theme:fonts')['--dsh-claude-font-prose'].light,
  "'Inter', 'Anthropic Serif Web Text', 'Noto Serif SC', sans-serif");
assert.equal(themeLayers.get('@lynn123411/dsh-theme:fonts')['--dsh-claude-font-ui'].light,
  "'Inter', 'Anthropic Sans Web Text', sans-serif");
assert.equal(themeLayers.get('@lynn123411/dsh-theme:fonts')['--dsh-claude-font-code'].light,
  "'Fira Code', 'Anthropic Mono Web', monospace");

assert.equal(document.getElementById('assistant-quote').matches('div[class*="_markdown"] blockquote'), true);
const badgeHost = document.createElement('div');
document.body.append(badgeHost);
const badgeCount = exported.createActivityCount();
let badgeRoot;
await act(async () => { badgeRoot = createRoot(badgeHost); badgeRoot.render(React.createElement(exported.ActivityBadge, { count: badgeCount })); });
assert.equal(badgeHost.querySelector('[data-sbp-toggle-badge]'), null, 'no badge while nothing runs');
await act(async () => { badgeCount.set(1); await flush(); });
const badgeDot = badgeHost.querySelector('[data-sbp-toggle-badge]');
assert.ok(badgeDot, 'running count renders a badge');
assert.equal(badgeDot.getAttribute('aria-hidden'), 'true');
assert.equal(badgeDot.textContent, '');
assert.equal(badgeDot.getAttribute('data-sbp-toggle-count'), '1');
await act(async () => { badgeCount.set(3); await flush(); });
assert.equal(badgeHost.querySelector('[data-sbp-toggle-badge]').textContent, '3');
assert.equal(badgeHost.querySelector('[data-sbp-toggle-badge]').getAttribute('data-sbp-toggle-count'), '3');
await act(async () => { badgeCount.set(0); await flush(); });
assert.equal(badgeHost.querySelector('[data-sbp-toggle-badge]'), null, 'zero running hides the badge');
await act(async () => { badgeRoot.unmount(); });
badgeHost.remove();
assert.deepEqual(jsdomErrors, [], `no jsdom/CSS stylesheet parse errors: ${jsdomErrors.join('; ')}`);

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
assert.equal(document.documentElement.hasAttribute('data-np-blocks'), false);
assert.equal(document.documentElement.hasAttribute('data-dsh-fonts'), false);
assert.equal(document.getElementById('dsh-theme-card'), null);
assert.equal(pluginStyles().length, 0, 'all consolidated plugin style tags removed on dispose');
assert.equal(preloads().length, 0);
assert.equal(serviceState.whileServedDisposed, true);
assert.equal(serviceState.slotDisposed, true);
assert.equal(serviceState.localeDisposed, true);
assert.equal(cardHost.children.length, 0);

console.log('smoke-client: PASS');
