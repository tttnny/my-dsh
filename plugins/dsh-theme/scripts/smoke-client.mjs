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
assert.deepEqual(exported.inject, ['configForms', 'slots', 'locale']);
assert.equal(document.documentElement.hasAttribute('data-dsh-theme'), false);


let snapshot = {
  status: 'ready',
  value: { fonts: true, warm: true, serif: true, sans: true, mono: true, preload: true },
  writable: true,
  revision: 1,
};
let failNext = false;
const formListeners = new Set();
const notify = () => { for (const listener of [...formListeners]) listener(); };
const form = {
  getSnapshot: () => snapshot,
  subscribe(listener) {
    formListeners.add(listener);
    return () => { formListeners.delete(listener); };
  },
  async set(field, value) {
    if (failNext) {
      failNext = false;
      return false;
    }
    snapshot = {
      ...snapshot,
      value: { ...snapshot.value, [field]: value },
      revision: snapshot.revision + 1,
    };
    notify();
    return true;
  },
  update(next) {
    snapshot = next;
    notify();
  },
  listenerCount: () => formListeners.size,
};

const slotRegistrations = [];
const localeRegistrations = [];
const serviceState = { slotDisposed: false, localeDisposed: false, whileServedDisposed: false };
const services = {
  configForms: {
    get(namespace) {
      assert.equal(namespace, 'dsh-theme');
      return form;
    },
    whileServed(namespaces, register) {
      if (namespaces.includes('dsh-theme')) {
        const dispose = register(new Set(namespaces));
        return () => {
          serviceState.whileServedDisposed = true;
          dispose?.();
        };
      }
      return () => {};
    },
  },
  slots: {
    inject(slot, register) {
      assert.ok(['plugins.bundle.config', 'shell.overlay'].includes(slot), `unexpected slot ${slot}`);
      return register();
    },
    register(options, component) {
      slotRegistrations.push({ options, component });
      return () => { serviceState.slotDisposed = true; };
    },
  },
  locale: {
    register(namespace, dictionaries) {
      localeRegistrations.push({ namespace, dictionaries });
      return () => { serviceState.localeDisposed = true; };
    },
  },
};

const cleanups = [];
const ctx = new Proxy({
  effect(callback, label) {
    assert.equal(typeof label, 'string');
    const cleanup = callback();
    if (typeof cleanup === 'function') cleanups.push(cleanup);
    return () => { cleanup?.(); };
  },
  inject(deps, setup) {
    assert.ok(Array.isArray(deps));
    assert.equal(typeof setup, 'function');
    return { dispose() {} };
  },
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
const sheet = document.getElementById('dsh-theme-sheet');
const cardSheet = document.getElementById('dsh-theme-card');
assert.ok(sheet, 'font stylesheet exists');
assert.ok(cardSheet, 'config card stylesheet exists');
assert.doesNotMatch(cardSheet.textContent, /dsh-cf-(switch|thumb|retry)/);

const getCss = () => document.getElementById('dsh-theme-sheet').textContent;
const preloads = () => [...document.querySelectorAll('link[rel="preload"][as="font"]')];
const preloadFiles = () => preloads().map((link) => link.getAttribute('data-dsh-theme-preload'));

let css = getCss();
assert.equal((css.match(/@font-face/g) ?? []).length, 8);
assert.equal((css.match(/unicode-range:/g) ?? []).length, 5);
assert.equal((css.match(/font-weight: 400 500;/g) ?? []).length, 1);
assert.equal((css.match(/font-weight: 500;/g) ?? []).length, 1);
assert.equal((css.match(/font-weight: 600 900;/g) ?? []).length, 2);
for (const spec of FONT_SPECS) {
  assert.ok(css.includes(`url('dsh-theme/fonts/${spec.file}') format('${spec.format}')`), spec.file);
}
assert.ok(css.includes("--dsh-claude-font-prose: 'Anthropic Serif Web Text', 'Noto Serif SC', var(--dsh-font-family-text-default, serif);"));
assert.ok(css.includes("--dsh-claude-font-ui: 'Anthropic Sans Web Text', 'Noto Sans SC', var(--dsh-font-family-text-default, sans-serif);"));
assert.ok(css.includes("--dsh-claude-font-code: 'Anthropic Mono Web', 'Noto Sans SC', var(--dsh-font-family-code-default, monospace);"));
assert.ok(css.includes('--dsw-font-family: var(--dsh-claude-font-ui);'));
assert.ok(css.includes('--ds-font-family-code: var(--dsh-claude-font-code);'));
assert.ok(css.includes('--dsw-font-mono: var(--dsh-claude-font-code);'));
assert.ok(!css.includes('--dsh-font-mono'));
assert.ok(!css.includes('-webkit-text-stroke'));
assert.ok(!css.includes('var(--dsh-font-family-text,'));
assert.ok(!css.includes('var(--dsh-font-family-code,'));


assert.deepEqual(preloadFiles(), [
  'AnthropicSerifWebText.ttf',
  'AnthropicSansWebText.ttf',
  'AnthropicMonoWeb.ttf',
]);
for (const link of preloads()) {
  assert.equal(link.getAttribute('rel'), 'preload');
  assert.equal(link.getAttribute('as'), 'font');
  assert.equal(link.getAttribute('type'), 'font/ttf');
  assert.equal(link.getAttribute('crossorigin'), 'anonymous');
  assert.ok(link.getAttribute('href').startsWith('dsh-theme/fonts/Anthropic'));
  assert.equal(link.parentElement, document.head);
}


assert.equal(localeRegistrations.length, 1);
assert.equal(localeRegistrations[0].namespace, 'dshTheme');
assert.equal(localeRegistrations[0].dictionaries.zh['tab.appearance'], '外观');
assert.equal(localeRegistrations[0].dictionaries.en['tab.appearance'], 'Appearance');
assert.deepEqual(
  Object.keys(localeRegistrations[0].dictionaries.zh).sort(),
  Object.keys(localeRegistrations[0].dictionaries.en).sort(),
);
const configSlot = slotRegistrations.find((entry) => entry.options.name === 'plugins.bundle.config');
assert.ok(configSlot, 'bundle config slot registered');
assert.ok(slotRegistrations.some((entry) => entry.options.name === 'shell.overlay'), 'sidebar pin hint registered');
const { options, component: FontCard } = configSlot;
assert.equal(options.key, pkgName);
assert.equal(options.locale, 'dshTheme');
const injected = options.inject();
assert.equal(injected.form, form);




function parseStyleRules(stylesheet) {
  const parsed = [];
  let cursor = 0;
  while (cursor < stylesheet.length) {
    const brace = stylesheet.indexOf('{', cursor);
    if (brace === -1) break;
    const end = stylesheet.indexOf('}', brace);
    assert.notEqual(end, -1);
    parsed.push({ prelude: stylesheet.slice(cursor, brace).trim(), body: stylesheet.slice(brace + 1, end) });
    cursor = end + 1;
  }
  return parsed;
}
function splitSelectorList(prelude) {
  const selectors = [];
  let current = '';
  let depth = 0;
  let quote = null;
  for (const character of prelude) {
    if (quote !== null) {
      current += character;
      if (character === quote) quote = null;
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      current += character;
      continue;
    }
    if (character === '(' || character === '[') depth += 1;
    if (character === ')' || character === ']') depth -= 1;
    if (character === ',' && depth === 0) {
      selectors.push(current.trim());
      current = '';
      continue;
    }
    current += character;
  }
  if (current.trim() !== '') selectors.push(current.trim());
  return selectors;
}

const styleRules = parseStyleRules(css).filter((rule) => !rule.prelude.startsWith('@'));
const proseRule = styleRules.find((rule) => rule.body.includes('font-family: var(--dsh-claude-font-prose);'));
assert.ok(proseRule, 'prose rule exists');
const proseSelectors = splitSelectorList(proseRule.prelude);
const proseMatched = new Set();
for (const selector of proseSelectors) {
  assert.ok(selector.startsWith('html[data-dsh-theme] body'), selector);
  for (const element of document.querySelectorAll(selector)) proseMatched.add(element.id);
}
for (const id of [
  'assistant-markdown', 'plain-markdown', 'assistant-h1', 'assistant-h2', 'assistant-th', 'assistant-td', 'hero-title',
]) {
  assert.ok(proseMatched.has(id), `prose selector hits #${id} (matched: ${[...proseMatched].join(', ')})`);
}
for (const id of ['outside-markdown', 'outside-title', 'composer-input']) {
  assert.ok(!proseMatched.has(id), `prose selector must not hit #${id}`);
}
const composerRule = styleRules.find((rule) => rule.prelude.includes('[data-composer-input]'));
assert.ok(composerRule, 'composer rule exists');
const composerMatched = splitSelectorList(composerRule.prelude)
  .flatMap((selector) => [...document.querySelectorAll(selector)].map((element) => element.id));
assert.deepEqual(composerMatched, ['composer-input']);


const cardHost = document.createElement('div');
document.body.append(cardHost);
const dictionary = localeRegistrations[0].dictionaries.zh;
const t = (key) => dictionary[key] ?? key;
let cardRoot;
await act(async () => {
  cardRoot = createRoot(cardHost);
  cardRoot.render(React.createElement(FontCard, { t, form: injected.form }));
});

const cardText = () => cardHost.textContent;
const switchOf = (key) => cardHost.querySelector(`[data-config-key="${key}"] [data-primitive="Switch"]`);
const groups = cardHost.querySelectorAll('.my-dsh-config-group');
assert.equal(groups.length, 3);
for (const group of groups) {
  assert.equal(group.querySelector('h3').id, group.getAttribute('aria-labelledby'));
  assert.ok(group.querySelector(':scope > .my-dsh-config-card'));
}
assert.equal(groups[0].querySelectorAll('.my-dsh-config-row').length, 1);
assert.equal(groups[1].querySelectorAll('.my-dsh-config-row').length, 5);
assert.equal(document.getElementById(switchOf('warm').getAttribute('aria-describedby')).textContent, t('hint.warm'));
const pageCss = cardHost.querySelector('style').textContent;
assert.ok(pageCss.includes('border-radius: var(--dsw-radius-xl)'));
assert.match(pageCss, /padding: 12px 16px/);
assert.match(pageCss, /--dsw-alias-settings-card-fill/);
assert.equal(cardHost.querySelectorAll('[role="tab"]').length, 3);
assert.ok(cardText().includes('Claude 字体'));
assert.equal(cardHost.querySelectorAll('[role="switch"]').length, 6);
for (const key of ['serif', 'sans', 'mono', 'preload']) {
  assert.ok(switchOf(key), `switch ${key} exists`);
  assert.equal(switchOf(key).getAttribute('aria-checked'), 'true');
  assert.equal(switchOf(key).getAttribute('aria-label'), t(`field.${key}`));
}
const hintId = switchOf('preload').getAttribute('aria-describedby');
assert.equal(document.getElementById(hintId)?.textContent, t('hint.preload'));
await act(() => form.update({ ...snapshot, writable: false }));
assert.ok([...cardHost.querySelectorAll('[role="switch"]')].every((control) => control.disabled));
await act(() => form.update({ ...snapshot, writable: true }));
assert.equal(cardHost.querySelectorAll('.dsh-cf-sample-line').length, 3);
assert.ok(cardText().includes('实时样张'));
assert.ok(cardText().includes('预加载首屏西文字体'));

async function click(key) {
  await act(async () => {
    switchOf(key).dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
    await flush();
  });
}


assert.match(getCss(), /body:not\(\[data-ds-dark-theme\]\)/);
assert.match(getCss(), /--dsw-alias-bg-base: #faf9f6/);
await click('fonts');
assert.doesNotMatch(getCss(), /@font-face/);
assert.deepEqual(preloadFiles(), []);
assert.match(getCss(), /#faf9f6/);
assert.ok(getCss().includes(":is([data-chat-flow-kind='user'], [data-chat-flow-kind='steering']) .ve6bba_bubble {"));
assert.ok(getCss().includes('--dsw-specific-sidebar-fill: #f2f0ea;'));
assert.ok(getCss().includes('--dsw-alias-brand-primary: #1d4bb3;'));
assert.ok(getCss().includes('--dsw-alias-state-business-primary: #1d4bb3;'));
await click('warm');
assert.equal(getCss(), '');
await click('fonts');
assert.doesNotMatch(getCss(), /#faf9f6/);
assert.doesNotMatch(getCss(), /--dsw-specific-bubble/);
assert.equal(preloadFiles().length, 3);
await click('serif');
assert.equal(form.getSnapshot().value.serif, false);
assert.equal(switchOf('serif').getAttribute('aria-checked'), 'false');
css = getCss();
assert.ok(!css.includes('Anthropic Serif Web Text'));
assert.ok(!css.includes('Noto Serif SC'));
assert.ok(!css.includes('--dsh-claude-font-prose'));
assert.ok(!css.includes("[data-phase='hero']"));
assert.equal((css.match(/@font-face/g) ?? []).length, 5);
assert.deepEqual(preloadFiles(), ['AnthropicSansWebText.ttf', 'AnthropicMonoWeb.ttf']);


await click('preload');
assert.equal(form.getSnapshot().value.preload, false);
assert.equal(switchOf('preload').getAttribute('aria-checked'), 'false');
assert.deepEqual(preloadFiles(), []);
assert.equal((css.match(/@font-face/g) ?? []).length, 5);


await click('sans');
css = getCss();
assert.ok(!css.includes('--dsh-claude-font-ui'));
assert.ok(!css.includes('--dsw-font-family:'));
assert.ok(!css.includes('[data-composer-input]'));
assert.ok(css.includes('Noto Sans SC'));


await click('mono');
css = getCss();
assert.equal(css, '');
assert.equal(sheet.textContent, '');
assert.equal(document.documentElement.hasAttribute('data-dsh-theme'), true);


await click('serif');
css = getCss();
assert.ok(css.includes('Anthropic Serif Web Text'));
assert.ok(!css.includes('Anthropic Sans Web Text'));
assert.deepEqual(preloadFiles(), []);


await click('preload');
assert.deepEqual(preloadFiles(), ['AnthropicSerifWebText.ttf']);


await act(async () => {
  form.update({
    status: 'ready',
    value: { fonts: true, warm: true, serif: true, sans: true, mono: true, preload: true },
    writable: true,
    revision: snapshot.revision + 1,
  });
  await flush();
});
assert.deepEqual(preloadFiles(), [
  'AnthropicSerifWebText.ttf',
  'AnthropicSansWebText.ttf',
  'AnthropicMonoWeb.ttf',
]);
assert.equal((getCss().match(/@font-face/g) ?? []).length, 8);
for (const key of ['serif', 'sans', 'mono', 'preload']) {
  assert.equal(switchOf(key).getAttribute('aria-checked'), 'true');
}


failNext = true;
await click('mono');
assert.equal(form.getSnapshot().value.mono, true);
assert.equal(switchOf('mono').getAttribute('aria-checked'), 'true');
assert.ok(cardText().includes('保存失败'));
await act(async () => {
  const retry = cardHost.querySelector('.my-dsh-config-alert [data-primitive="Button"]');
  assert.equal(retry.textContent, t('action.retry'));
  retry.click();
  await flush();
});
assert.equal(form.getSnapshot().value.mono, false);
assert.equal(switchOf('mono').getAttribute('aria-checked'), 'false');
assert.ok(!cardText().includes('保存失败'));
await act(async () => {
  form.update({
    ...snapshot,
    value: { ...snapshot.value, mono: true },
    revision: snapshot.revision + 1,
  });
  await flush();
});



document.body.style.setProperty('--dsh-font-family-text', '"Inter", sans-serif');
document.body.style.setProperty('--dsh-font-family-code', '"Fira Code", monospace');
await flush(5);
css = getCss();
assert.ok(css.includes("--dsh-claude-font-prose: 'Inter', 'Anthropic Serif Web Text', 'Noto Serif SC', sans-serif;"));
assert.ok(css.includes("--dsh-claude-font-ui: 'Inter', 'Anthropic Sans Web Text', 'Noto Sans SC', sans-serif;"));
assert.ok(css.includes("--dsh-claude-font-code: 'Fira Code', 'Anthropic Mono Web', 'Noto Sans SC', monospace;"));
assert.ok(!css.includes("'Anthropic Serif Web Text', 'Anthropic Serif Web Text'"));
assert.ok(!css.includes("'Anthropic Sans Web Text', 'Anthropic Sans Web Text'"));

document.body.style.removeProperty('--dsh-font-family-text');
document.body.style.removeProperty('--dsh-font-family-code');
await flush(5);
css = getCss();
assert.ok(css.includes("--dsh-claude-font-prose: 'Anthropic Serif Web Text', 'Noto Serif SC', var(--dsh-font-family-text-default, serif);"));


await act(async () => {
  cardHost.querySelector('#dsh-theme-tab-conversation').click();
  await flush();
});
assert.ok(cardHost.querySelector('#dsh-theme-panel-conversation'));
assert.ok(cardHost.querySelector('.dsh-theme-grid'));
assert.ok(cardHost.querySelector('.dsh-np-preview'));
const previewPanel = cardHost.querySelector('.dsh-np-preview');
function checkInlineFlags(markdown, inline, tint, stroke) {
  for (const target of [document.documentElement, previewPanel]) {
    for (const [attr, expected] of Object.entries({
      'data-np-markdown': markdown, 'data-np-inline-code': inline,
      'data-np-inline-tint': tint, 'data-np-inline-stroke': stroke,
    })) assert.equal(target.hasAttribute(attr), expected, attr);
  }
}
checkInlineFlags(true, true, true, false);
await click('inlineCodeStroke');
checkInlineFlags(true, true, true, true);
await click('inlineCodeTint');
for (const warm of [false, true]) {
  await act(async () => { await form.set('warm', warm); await flush(); });
  assert.equal(getCss().includes('--np-inline-tint: #c6c4bf;'), warm);
  checkInlineFlags(true, true, false, true);
}
await click('inlineCode');
checkInlineFlags(true, false, false, false);
await click('inlineCode');
checkInlineFlags(true, true, false, true);
await click('markdown');
checkInlineFlags(false, false, false, false);
await click('markdown');
checkInlineFlags(true, true, false, true);
await click('inlineCodeStroke');
checkInlineFlags(true, true, false, false);
await click('inlineCodeTint');
checkInlineFlags(true, true, true, false);
for (const [key, flag, selector] of [
  ['changedFiles', 'data-np-changed-files', '[data-changed-files]'],
  ['presentedFiles', 'data-np-presented-files', '[data-presented-file]'],
]) {
  const sample = previewPanel.querySelector(selector);
  assert.ok(sample.querySelector('svg'), `${key} preview includes its file icon`);
  assert.ok(previewPanel.hasAttribute(flag));
  await click(key);
  assert.ok(!previewPanel.hasAttribute(flag));
  assert.ok(previewPanel.contains(sample), 'disabled enhancement keeps the base card visible');
  await click(key);
  assert.ok(previewPanel.hasAttribute(flag));
}
assert.equal(document.documentElement.getAttribute('data-native-plus'), 'on');
await click('headerTabs');
assert.equal(document.documentElement.getAttribute('data-np-header-tabs'), null);
await click('headerTabs');
assert.equal(document.documentElement.getAttribute('data-np-header-tabs'), 'on');
await act(async () => {
  cardHost.querySelector('#dsh-theme-tab-sidebar').click();
  await flush();
});
assert.ok(cardHost.querySelector('#dsh-theme-panel-sidebar'));
assert.equal(cardHost.querySelectorAll('[role="switch"]').length, 3);
assert.equal(cardHost.querySelectorAll('.dsh-sbp-delay-input input').length, 2);
await act(async () => { cardRoot.unmount(); });
assert.equal(form.listenerCount(), 2, 'theme and conversation projections subscribed to config changes');
assert.ok(cleanups.length > 0);
for (const cleanup of cleanups.splice(0)) cleanup();
assert.equal(form.listenerCount(), 0);
assert.equal(document.documentElement.hasAttribute('data-dsh-theme'), false);
assert.equal(document.getElementById('dsh-theme-sheet'), null);
assert.equal(document.getElementById('dsh-theme-card'), null);
assert.equal(preloads().length, 0);
assert.equal(serviceState.whileServedDisposed, true);
assert.equal(serviceState.slotDisposed, true);
assert.equal(serviceState.localeDisposed, true);

document.body.style.setProperty('--dsh-font-family-text', '"Late", serif');
await flush(5);
assert.equal(document.getElementById('dsh-theme-sheet'), null);
assert.equal(cardHost.children.length, 0);

console.log('smoke-client: PASS');
