import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { Context } from '@deepseek-ai/cordis';
import { JSDOM } from 'jsdom';

const require = createRequire(import.meta.url);
const packageName = '@lynn123411/dsh-sidebar-plus';
const settingsNamespace = 'dsh-sidebar-plus';
const settingsSlot = 'plugins.bundle.config';
const dom = new JSDOM('<aside><div data-sidebar-list-area><div data-row-key="workspace:project"></div></div></aside>', {
  pretendToBeVisual: true,
  runScripts: 'outside-only',
});
const { window } = dom;
const { document } = window;
const ctx = new Context();

function source(snapshot) {
  const listeners = new Set();
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    get subscriptions() { return listeners.size; },
  };
}

const current = source({ status: 'ready', value: {}, revision: 1, writable: true });
const legacy = source({ status: 'ready', value: {}, revision: 1, writable: true });
const workspaces = source({ items: [{ workspaceId: 'project', sessionIds: ['running'] }] });
const sessions = source({ ids: ['running'], byId: { running: { running: true } }, projectionsBySession: {} });
const statuses = source(new Map());
const locales = new Map();
const localeUpdates = source(null);
const contributions = new Map();
const declaredSlots = [];
const formLookups = [];
const watchedNamespaces = [];
let serveForm;
let stopRegistration;

const configForms = {
  get(namespace) {
    formLookups.push(namespace);
    assert.ok([settingsNamespace, 'dsh-native-plus'].includes(namespace));
    return namespace === settingsNamespace ? current : legacy;
  },
  whileServed(namespaces, register) {
    watchedNamespaces.push(...namespaces);
    serveForm = () => { stopRegistration = register(new Set(namespaces)); };
    return () => { stopRegistration?.(); serveForm = undefined; };
  },
};
const slots = {
  inject(slot, register) {
    declaredSlots.push(slot);
    return register();
  },
  register(options, component) {
    assert.equal(options.name, declaredSlots.at(-1));
    assert.equal(contributions.has(options.key), false);
    contributions.set(options.key, { options, component });
    return () => contributions.delete(options.key);
  },
};
const locale = {
  register(namespace, dictionaries) {
    locales.set(namespace, dictionaries);
    return () => locales.delete(namespace);
  },
  bind: namespace => key => locales.get(namespace)?.en[key],
  subscribe: localeUpdates.subscribe,
};

let services;
const provider = ctx.plugin({
  apply(scope) {
    services = scope;
    scope.provide('configForms', configForms);
    scope.provide('slots', slots);
    scope.provide('locale', locale);
    scope.provide('layout', { toggleSidebar() {} });
  },
});

let client;
let fiber;
try {
  await provider;
  window.__ModuleLoader__ = {
    load({ id, factory }) {
      assert.equal(id, packageName);
      assert.equal(client, undefined);
      client = factory(spec => {
        if (['react', 'react/jsx-runtime', 'react-dom'].includes(spec)) return require(spec);
        if (spec === '@deepseek-ai/dsh-client-ui-primitives') return {};
        throw new Error(`module table miss: ${spec}`);
      });
    },
  };
  window.eval(readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8'));
  assert.equal(client.name, packageName);
  assert.deepEqual([...client.inject].sort(), ['configForms', 'layout', 'locale', 'slots']);

  const undeclaredAccess = ctx.plugin({ inject: ['locale'], apply: scope => { void scope.layout; } });
  try {
    await assert.rejects(async () => { await undeclaredAccess; }, /cannot get property "layout" without inject/);
  } finally {
    await undeclaredAccess.dispose();
  }

  fiber = ctx.plugin({ name: client.name, inject: [...client.inject], apply: client.apply });
  await fiber;
  assert.deepEqual(formLookups, [settingsNamespace, 'dsh-native-plus']);
  assert.deepEqual(watchedNamespaces, [settingsNamespace]);
  assert.equal(contributions.size, 0, 'the settings row waits for the Host form');
  serveForm();
  assert.deepEqual(declaredSlots, [settingsSlot]);
  assert.equal(contributions.size, 1);
  const { options, component } = contributions.get(packageName);
  assert.equal(options.name, settingsSlot);
  assert.equal(options.locale, 'sidebarPlus');
  assert.equal(typeof component, 'function');
  const props = options.inject();
  assert.equal(props.settingsForm, current, 'the row receives the actual settings form');
  assert.equal(props.activity.getSnapshot(), true);
  assert.equal(locales.get('sidebarPlus').en['activity.running'], 'A session is running');

  const root = document.documentElement;
  const row = document.querySelector('[data-row-key]');
  const styleNodes = () => [...document.querySelectorAll('style[data-plugin]')];
  assert.ok(styleNodes().length > 0);
  assert.ok(styleNodes().every(style => style.dataset.plugin === packageName));
  assert.equal(root.getAttribute('data-sbp-activity'), 'on');
  assert.equal(row.hasAttribute('data-sbp-running'), false);

  services.provide('workspaces', { list: workspaces });
  services.provide('sessions', { list: sessions });
  services.provide('uiSession', { sessionStatus: statuses });
  await new Promise(resolve => window.requestAnimationFrame(resolve));
  assert.equal(row.hasAttribute('data-sbp-running'), false, 'activity waits for the session-status service');
  services.provide('uiSession.sessionStatus', statuses);
  await new Promise(resolve => window.requestAnimationFrame(resolve));
  assert.equal(row.hasAttribute('data-sbp-running'), true, 'optional services activate workspace activity');
  for (const store of [workspaces, sessions, statuses]) assert.equal(store.subscriptions, 1);

  await fiber.dispose();
  fiber = undefined;
  assert.equal(contributions.size, 0);
  assert.equal(serveForm, undefined);
  assert.equal(locales.size, 0);
  assert.equal(styleNodes().length, 0);
  assert.equal(root.hasAttribute('data-sbp-activity'), false);
  assert.equal(row.hasAttribute('data-sbp-running'), false);
  assert.equal(row.hasAttribute('aria-describedby'), false);
  for (const store of [current, legacy, workspaces, sessions, statuses, localeUpdates]) {
    assert.equal(store.subscriptions, 0);
  }
} finally {
  try {
    await fiber?.dispose();
  } finally {
    try {
      await provider.dispose();
    } finally {
      window.close();
    }
  }
}

console.log('sidebar-plus: guarded client wiring and disposal passed');
