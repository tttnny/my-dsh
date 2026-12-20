import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { JSDOM } from 'jsdom';
import * as React from 'react';
import * as jsxRuntime from 'react/jsx-runtime';
import * as ReactDOM from 'react-dom';
import * as zod from 'zod';

const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
const { name: pkgName } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));

const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { url: 'http://localhost/', pretendToBeVisual: true });
const { window } = dom;
const setGlobal = (key, value) => { try { Object.defineProperty(globalThis, key, { value, configurable: true, writable: true }); } catch { globalThis[key] = value; } };
for (const key of ['window', 'document', 'MutationObserver', 'HTMLElement', 'Element', 'Node', 'Event', 'MouseEvent']) setGlobal(key, key === 'window' ? window : window[key]);
setGlobal('getComputedStyle', window.getComputedStyle.bind(window));
setGlobal('navigator', window.navigator);
setGlobal('IS_REACT_ACT_ENVIRONMENT', true);

const act = React.act;
const flush = (ms = 0) => new Promise((resolveFlush) => setTimeout(resolveFlush, ms));

const primitivesId = '@deepseek-ai/dsh-client-ui-primitives';
const primitives = {
  Switch({ checked, onChange, label, describedBy, disabled }) {
    return React.createElement('button', { 'data-primitive': 'Switch', role: 'switch', disabled, 'aria-checked': checked, 'aria-label': label, 'aria-describedby': describedBy, onClick: () => onChange(!checked) });
  },
  Button({ size, variant, ...props }) { return React.createElement('button', { ...props, 'data-primitive': 'Button' }); },
};
let exported;
const loaded = [];
window.__ModuleLoader__ = {
  load({ id, factory }) {
    loaded.push(id);
    exported = factory((spec) => {
      if (spec === 'react') return React;
      if (spec === 'react/jsx-runtime') return jsxRuntime;
      if (spec === 'react-dom') return ReactDOM;
      if (spec === 'zod') return zod;
      if (spec === primitivesId || spec === primitivesId + '/client') return primitives;
      if (spec === '@deepseek-ai/dsh-client-store') return { useSnapshot: () => ({}) };
      throw new Error('unexpected require: ' + spec);
    });
  },
};
await import(pathToFileURL(join(root, 'lib/client.js')).href + '?smoke=' + Date.now());

assert.equal(loaded[0], pkgName);
assert.equal(exported.name, pkgName);
assert.deepEqual(exported.inject, ['configForms', 'slots', 'locale']);

let snapshot = { status: 'ready', value: { thirdPartyTranslation: true }, writable: true, revision: 1 };
const listeners = new Set();
const form = {
  getSnapshot: () => snapshot,
  subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
  async set(field, value) { snapshot = { ...snapshot, value: { ...snapshot.value, [field]: value }, revision: snapshot.revision + 1 }; for (const l of [...listeners]) l(); return true; },
  update(next) { snapshot = next; for (const l of [...listeners]) l(); },
  listenerCount: () => listeners.size,
};

const slotRegistrations = [];
const localeRegistrations = [];
const injections = [];
const cleanups = [];
const services = {
  configForms: {
    get(namespace) { assert.equal(namespace, 'dsh-cot-translation'); return form; },
    whileServed(namespaces, register) { const dispose = register(new Set(namespaces)); return () => { dispose?.(); }; },
  },
  slots: {
    inject(slot, register) { assert.equal(slot, 'plugins.bundle.config'); return register(); },
    register(options, component) { slotRegistrations.push({ options, component }); return () => {}; },
  },
  locale: { register(namespace, dictionaries) { localeRegistrations.push({ namespace, dictionaries }); return () => {}; } },
};
const openedBundles = [];
const ctx = new Proxy({
  effect(callback, label) { assert.equal(typeof label, 'string'); const cleanup = callback(); if (typeof cleanup === 'function') cleanups.push(cleanup); return () => cleanup?.(); },
  inject(deps, setup) { injections.push(deps); return { dispose() {} }; },
  get(service) { return service === 'pluginNavigation' ? { openBundle(bundle) { openedBundles.push(bundle); } } : undefined; },
}, {
  get(target, property) {
    if (typeof property === 'symbol' || property === 'then') return undefined;
    if (property in target) return target[property];
    if (property in services) return services[property];
    throw new Error('cannot get property "' + String(property) + '" without inject');
  },
});

exported.apply(ctx);

assert.equal(localeRegistrations.length, 1);
assert.equal(localeRegistrations[0].namespace, 'dshCotTranslation');
assert.equal(localeRegistrations[0].dictionaries.zh['conv.translationTitle'], '思考过程翻译');
assert.deepEqual(Object.keys(localeRegistrations[0].dictionaries.zh).sort(), Object.keys(localeRegistrations[0].dictionaries.en).sort());
const slot = slotRegistrations.find((entry) => entry.options.name === 'plugins.bundle.config');
assert.ok(slot, 'bundle config slot registered');
assert.equal(slot.options.key, pkgName);
assert.equal(slot.options.locale, 'dshCotTranslation');
const injected = slot.options.inject();
assert.equal(injected.form, form);
assert.equal(typeof injected.openTranslationSettings, 'function');
injected.openTranslationSettings();
assert.deepEqual(openedBundles, ['@deepseek-ai/dsh-experimental-cot-translation-bundle']);
assert.equal(document.getElementById('dsh-cot-translation-card') !== null, true);
assert.ok(injections.length >= 1, 'translation extension mounted through inject');
assert.equal(cleanups.length > 0, true);

const cardRoot = document.createElement('div');
document.body.append(cardRoot);
const { createRoot } = await import('react-dom/client');
const dictionary = localeRegistrations[0].dictionaries.zh;
const t = (key) => dictionary[key] ?? key;
let rootHandle;
await act(async () => { rootHandle = createRoot(cardRoot); rootHandle.render(React.createElement(slot.component, { t, form, ...injected })); });
assert.ok(cardRoot.textContent.includes('思考过程翻译'));
const switches = cardRoot.querySelectorAll('[role="switch"]');
assert.equal(switches.length, 1);
assert.equal(switches[0].getAttribute('aria-checked'), 'true');
await act(async () => { switches[0].dispatchEvent(new window.MouseEvent('click', { bubbles: true })); await flush(); });
assert.equal(form.getSnapshot().value.thirdPartyTranslation, false);

for (const cleanup of cleanups.splice(0)) cleanup?.();
await act(async () => rootHandle.unmount());
assert.equal(form.listenerCount(), 0);
console.log('smoke-client: PASS');
