import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { Context } from '@deepseek-ai/cordis';
import { JSDOM } from 'jsdom';
import { act, createElement, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';

const require = createRequire(import.meta.url);
const packageName = '@lynn123411/dsh-sidebar-plus';
const settingsNamespace = 'dsh-sidebar-plus';
const settingsSlot = 'plugins.bundle.config';
const overlaySlot = 'shell.overlay';
const badgeSlot = 'sidebar.toggle.badge';
const hintId = `${packageName}.pin-hint`;
const sidebarStorageKey = `${packageName}:sidebar-collapsed`;
const dom = new JSDOM(`
  <aside><div data-sidebar-list-area><div data-row-key="workspace:project"></div></div></aside>
  <div data-sidebar-collapsed data-sidebar-drawer>
    <aside><div><button data-sidebar-toggle aria-label="Open sidebar" aria-describedby="native-description"></button></div></aside>
    <button data-sidebar-opener></button>
    <div data-shell-overlay></div>
  </div>`, {
  url: 'https://dsh.test',
  pretendToBeVisual: true,
  runScripts: 'outside-only',
});
const { window } = dom;
const { document } = window;
const ctx = new Context();
const frame = document.querySelector('[data-shell-overlay]').parentElement;
const setFrameWidth = width => { frame.getBoundingClientRect = () => ({ width }); };

function source(snapshot) {
  const listeners = new Set();
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    set(value) {
      snapshot = value;
      for (const listener of listeners) listener();
    },
    get subscriptions() { return listeners.size; },
  };
}

const current = source({ status: 'ready', value: {}, revision: 1, writable: true });
const writes = [];
current.mutate = async (changes, revision) => {
  const baseRevision = revision ?? current.getSnapshot().revision;
  writes.push({ changes: structuredClone(changes), revision: baseRevision });
  const value = { ...current.getSnapshot().value };
  for (const change of changes) value[change.path[0]] = change.value;
  current.set({ ...current.getSnapshot(), value, revision: baseRevision + 1 });
  return true;
};
const legacy = source({ status: 'ready', value: {}, revision: 1, writable: true });
const workspaces = source({ items: [{ workspaceId: 'project', sessionIds: ['running'] }] });
const sessions = source({ ids: ['running'], byId: { running: { running: true } }, projectionsBySession: {} });
const statuses = source(new Map());
const locales = new Map();
const localeUpdates = source('en');
const contributions = new Map();
const sidebarEntries = [];
const sidebarListeners = new Set();
let sidebarRegistrations = 0;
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
  entries: slot => (slot === 'sidebar' ? sidebarEntries : []),
  subscribe: (slot, fn) => {
    if (slot !== 'sidebar') return () => {};
    sidebarListeners.add(fn);
    return () => sidebarListeners.delete(fn);
  },
  register(options, component) {
    if (options.name === 'sidebar') {
      sidebarRegistrations += 1;
      const entry = { options, component };
      sidebarEntries.push(entry);
      for (const fn of [...sidebarListeners]) fn();
      return () => {
        const index = sidebarEntries.indexOf(entry);
        if (index !== -1) sidebarEntries.splice(index, 1);
        for (const fn of [...sidebarListeners]) fn();
      };
    }
    assert.equal(options.name, declaredSlots.at(-1));
    const key = options.name === badgeSlot ? badgeSlot : options.name === overlaySlot ? options.id : options.key;
    assert.equal(typeof key, 'string');
    assert.equal(contributions.has(key), false);
    contributions.set(key, { options, component });
    return () => contributions.delete(key);
  },
};
const locale = {
  register(namespace, dictionaries) {
    locales.set(namespace, dictionaries);
    return () => locales.delete(namespace);
  },
  bind: namespace => key => locales.get(namespace)?.[localeUpdates.getSnapshot()][key],
  subscribe: localeUpdates.subscribe,
};

async function verifyPinHint() {
  const overlay = document.querySelector('[data-shell-overlay]');
  const opener = document.querySelector('[data-sidebar-opener]');
  const frame = opener.parentElement;
  const { options, component } = contributions.get(hintId);
  assert.equal(options.name, overlaySlot);
  assert.equal(options.id, hintId);

  window.matchMedia = () => ({ matches: true });
  window.ResizeObserver = class { observe() {} disconnect() {} };
  Object.defineProperties(document.documentElement, {
    clientWidth: { value: 240 },
    clientHeight: { value: 200 },
  });
  const pointer = (type, bubbles = false) => Object.assign(new window.MouseEvent(type, { bubbles }), { pointerType: 'mouse' });
  const nativeMatches = opener.matches;
  opener.matches = selector => selector === ':hover' || nativeMatches.call(opener, selector);
  let hostTooltipOpen = false;
  let hostTooltipTimer;
  const armHostTooltip = event => {
    if (event.pointerType !== 'mouse') return;
    hostTooltipTimer = window.setTimeout(() => { hostTooltipOpen = true; }, 500);
  };
  const closeHostTooltip = () => {
    window.clearTimeout(hostTooltipTimer);
    hostTooltipOpen = false;
  };
  opener.addEventListener('pointerover', armHostTooltip);
  opener.addEventListener('pointerout', closeHostTooltip);

  globalThis.window = window;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot(overlay);
  const nativeRect = window.HTMLElement.prototype.getBoundingClientRect;
  const label = language => locales.get('sidebarPlus')[language].pin;
  window.HTMLElement.prototype.getBoundingClientRect = function () {
    if (this.hasAttribute('data-sbp-pin-hint')) {
      const current = this.textContent === label('en');
      return new window.DOMRect(0, 0, current ? 64 : 104, current ? 20 : 40);
    }
    return nativeRect.call(this);
  };

  try {
    await act(() => root.render(createElement(component)));
    opener.dispatchEvent(Object.assign(new window.MouseEvent('pointerover', { bubbles: true }), { pointerType: 'touch' }));
    await new Promise(resolve => window.setTimeout(resolve, 100));
    assert.equal(frame.hasAttribute('data-sbp-preview'), false, 'touch does not trigger hover preview');
    opener.dispatchEvent(pointer('pointerover', true));
    await new Promise(resolve => window.setTimeout(resolve, 100));
    const pin = frame.querySelector('[data-sbp-pin]');
    assert.ok(pin, 'preview creates the pin before showing its tooltip');
    await new Promise(resolve => window.setTimeout(resolve, 500));
    assert.equal(hostTooltipOpen, false, 'opening preview ends the host tooltip hover before its delayed show');
    let bounds = new window.DOMRect(2, 16, 20, 20);
    pin.getBoundingClientRect = () => bounds;
    await act(() => pin.dispatchEvent(pointer('pointerenter')));
    const hint = overlay.querySelector('[data-sbp-pin-hint]');
    assert.equal(hint?.getAttribute('role'), 'tooltip', 'the overlay owns the visible tooltip');
    assert.equal(hint.textContent, label('en'));
    assert.equal(hint.style.left, '8px');
    assert.equal(hint.style.top, '44px');

    bounds = new window.DOMRect(224, 170, 20, 20);
    pin.parentElement.dispatchEvent(new window.Event('animationend', { bubbles: true }));
    assert.equal(hint.style.left, '168px', 'moving the anchor clamps against the right edge');
    assert.equal(hint.style.top, '142px', 'the hint flips above an anchor near the bottom');

    await act(() => localeUpdates.set('zh'));
    assert.equal(hint.textContent, label('zh'));
    assert.equal(hint.style.left, '128px');
    assert.equal(hint.style.top, '122px', 'the translated hint is measured again');

    bounds = new window.DOMRect(2, 0, 20, 190);
    pin.parentElement.dispatchEvent(new window.Event('transitionend', { bubbles: true }));
    assert.equal(hint.style.top, '8px', 'the hint clamps against the top if neither side fits');
    await act(() => pin.dispatchEvent(pointer('pointerleave')));
    assert.equal(overlay.querySelector('[data-sbp-pin-hint]'), null);
    const nativeTooltip = document.createElement('span');
    nativeTooltip.setAttribute('role', 'tooltip');
    opener.after(nativeTooltip);
    await act(async () => {
      document.body.dispatchEvent(pointer('pointermove', true));
      await new Promise(resolve => window.setTimeout(resolve, 250));
    });
    assert.equal(frame.hasAttribute('data-sbp-preview'), false);
    assert.equal(pin.isConnected, false);
    assert.equal(window.getComputedStyle(nativeTooltip).display, 'none', 'collapse keeps the stale native tooltip hidden');
    nativeTooltip.remove();
    opener.dispatchEvent(pointer('pointerover', true));
    await new Promise(resolve => window.setTimeout(resolve, 100));
    assert.equal(frame.getAttribute('data-sbp-preview'), 'drawer');
    const dragGuard = document.querySelector('[data-sbp-drag-guard]');
    assert.ok(dragGuard, 'preview mounts a no-drag guard after the app drag bands');
    assert.equal(dragGuard.style.pointerEvents, 'none', 'the drag guard does not intercept pointer input');
    assert.match(
      document.querySelector('[data-plugin-css$="/preview.css"]').textContent,
      /\[data-sbp-drag-guard\][^}]*app-region: no-drag/,
      'the drag guard is a native no-drag region',
    );
    assert.equal(
      document.body.lastElementChild,
      dragGuard,
      'the drag guard follows every app drag band in document order',
    );
    await act(() => current.set({ ...current.getSnapshot(), value: { hoverPreview: false } }));
    assert.equal(frame.hasAttribute('data-sbp-preview'), false, 'disabling hover closes an open preview');
    assert.equal(document.querySelector('[data-sbp-drag-guard]'), null, 'closing preview removes the drag guard');
    assert.equal(document.querySelector('[data-plugin-css$="/preview.css"]'), null);
    opener.dispatchEvent(pointer('pointerover', true));
    await new Promise(resolve => window.setTimeout(resolve, 100));
    assert.equal(frame.hasAttribute('data-sbp-preview'), false, 'disabled preview ignores hover');
    current.set({ ...current.getSnapshot(), value: { hoverPreview: true } });
    assert.ok(document.querySelector('[data-plugin-css$="/preview.css"]'));
    localeUpdates.set('en');
  } finally {
    await act(() => root.unmount());
    opener.removeEventListener('pointerover', armHostTooltip);
    opener.removeEventListener('pointerout', closeHostTooltip);
    window.HTMLElement.prototype.getBoundingClientRect = nativeRect;
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    delete globalThis.window;
  }
}

async function verifyActivity(row) {
  const button = document.querySelector('[data-sidebar-toggle]');
  assert.equal(button.getAttribute('aria-label'), 'Open sidebar');
  assert.equal(button.getAttribute('aria-describedby'), 'native-description');
  assert.equal(declaredSlots.includes(badgeSlot), false, 'a running workspace leaves the native badge seat available');
  const nextPaint = () => new Promise(resolve => window.requestAnimationFrame(resolve));
  statuses.set(new Map([['running', { running: false }]]));
  await nextPaint();
  assert.equal(row.hasAttribute('data-sbp-running'), false);
  statuses.set(new Map());
  await nextPaint();
  assert.equal(row.hasAttribute('data-sbp-running'), true);
  current.set({ ...current.getSnapshot(), value: { workspaceActivity: false } });
  await nextPaint();
  assert.equal(row.hasAttribute('data-sbp-running'), false);
  current.set({ ...current.getSnapshot(), value: {} });
  await nextPaint();
  assert.equal(row.hasAttribute('data-sbp-running'), true);
  assert.equal(declaredSlots.includes(badgeSlot), false);
}

async function verifySettingsSave() {
  const { options, component } = contributions.get(packageName);
  const container = document.createElement('section');
  document.body.append(container);
  globalThis.window = window;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const root = createRoot(container);
  try {
    const t = locale.bind('sidebarPlus');
    await act(() => root.render(createElement(component, { ...options.inject(), t, view: 'page' })));
    const switches = [...container.querySelectorAll('button[role="switch"]')];
    const states = () => switches.map(input => input.getAttribute('aria-checked'));
    assert.deepEqual(states(), ['true', 'true']);
    assert.equal(container.querySelector('form, button:not([role="switch"])'), null, 'no separate save control');
    for (const [index, field] of ['workspaceActivity', 'hoverPreview'].entries()) {
      const input = switches[index];
      const label = input.closest('.dsh-sbp-setting-row').querySelector('.dsh-sbp-setting-label');
      const hint = document.getElementById(input.getAttribute('aria-describedby'));
      assert.equal(label.textContent, input.getAttribute('aria-label'));
      assert.equal(window.getComputedStyle(label).fontSize, '13px');
      assert.equal(window.getComputedStyle(hint).fontSize, '12px');
      assert.equal(input.getAttribute('aria-label'), t(`${field}.label`));
      assert.equal(hint?.textContent, t(`${field}.hint`));
    }
    await act(() => legacy.set({ ...legacy.getSnapshot(), value: { workspaceActivity: false } }));
    assert.deepEqual(states(), ['false', 'true']);
    await act(() => current.set({ ...current.getSnapshot(), writable: false, value: { workspaceActivity: true } }));
    assert.deepEqual(states(), ['true', 'true'], 'explicit preference overrides the legacy value');
    assert.ok(switches.every(input => input.disabled));
    await act(() => legacy.set({ ...legacy.getSnapshot(), value: {} }));
    await act(() => current.set({ ...current.getSnapshot(), writable: true, value: {} }));
    const save = current.mutate;
    let rejectSave;
    current.mutate = () => new Promise(resolve => { rejectSave = () => resolve(false); });
    await act(() => switches[0].click());
    assert.deepEqual(states(), ['false', 'true']);
    assert.ok(switches[0].disabled, 'prevent duplicate edits during save');
    await act(async () => { rejectSave(); });
    current.mutate = save;
    assert.deepEqual(states(), ['true', 'true'], 'failed save restores the prior state');
    assert.equal(container.querySelector('[role=status]')?.textContent, t('settings.failed'));
    await act(async () => { switches[1].click(); });
    assert.equal(container.querySelector('[role=status]'), null);
    assert.deepEqual(
      writes,
      [{ changes: [{ op: 'set', path: ['hoverPreview'], value: false }], revision: 1 }],
      'toggling a preference saves it immediately',
    );
    assert.equal(document.querySelector('[data-plugin-css$="/preview.css"]'), null);
    await act(() => current.set({ ...current.getSnapshot(), value: {} }));
  } finally {
    await act(() => root.unmount());
    container.remove();
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    delete globalThis.window;
  }
}

let services;
let toggleCount = 0;
const provider = ctx.plugin({
  apply(scope) {
    services = scope;
    scope.provide('configForms', configForms);
    scope.provide('slots', slots);
    scope.provide('locale', locale);
    scope.provide('layout', {
      toggleSidebar: () => {
        toggleCount += 1;
        const collapsed = frame.toggleAttribute('data-sidebar-collapsed');
        if (!frame.hasAttribute('data-sidebar-drawer') && frame.style.gridTemplateColumns) {
          frame.style.gridTemplateColumns = `${collapsed ? '0px' : '280px'} minmax(0px, 1fr) minmax(0px, 0px)`;
        }
      },
    });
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

  frame.removeAttribute('data-sidebar-drawer');
  frame.removeAttribute('data-sidebar-collapsed');
  setFrameWidth(1200);
  window.localStorage.setItem(sidebarStorageKey, 'true');
  fiber = ctx.plugin({ name: client.name, inject: [...client.inject], apply: client.apply });
  await fiber;
  assert.equal(frame.hasAttribute('data-sidebar-collapsed'), true, 'reload restores the saved collapse');
  frame.setAttribute('data-sbp-preview', 'rail');
  frame.removeAttribute('data-sidebar-collapsed');
  await Promise.resolve();
  assert.equal(window.localStorage.getItem(sidebarStorageKey), 'true', 'temporary preview does not save an expansion');
  frame.setAttribute('data-sidebar-collapsed', '');
  frame.removeAttribute('data-sbp-preview');
  await Promise.resolve();
  frame.removeAttribute('data-sidebar-collapsed');
  await Promise.resolve();
  assert.equal(window.localStorage.getItem(sidebarStorageKey), 'false', 'explicit expansion is saved');
  frame.setAttribute('data-sidebar-collapsed', '');
  await Promise.resolve();
  assert.equal(window.localStorage.getItem(sidebarStorageKey), 'true', 'explicit collapse is saved');
  setFrameWidth(700);
  frame.setAttribute('data-sidebar-drawer', '');
  frame.removeAttribute('data-sidebar-collapsed');
  await Promise.resolve();
  assert.equal(window.localStorage.getItem(sidebarStorageKey), 'true', 'drawer use preserves the wide preference');
  frame.setAttribute('data-sidebar-collapsed', '');
  assert.deepEqual(formLookups, [settingsNamespace, 'dsh-native-plus']);
  assert.deepEqual(watchedNamespaces, [settingsNamespace]);
  assert.deepEqual([...contributions.keys()], [hintId], 'the settings row waits for the Host form');
  serveForm();
  assert.deepEqual(declaredSlots, [overlaySlot, settingsSlot]);
  assert.equal(contributions.size, 2);
  const { options, component } = contributions.get(packageName);
  assert.equal(options.name, settingsSlot);
  assert.equal(options.locale, 'sidebarPlus');
  assert.equal(typeof component, 'function');
  const props = options.inject();
  assert.equal(props.settingsForm, current, 'the row receives the actual settings form');
  assert.equal(props.activity.getSnapshot(), true);
  assert.equal(locales.get('sidebarPlus').en['activity.running'], 'A session is running');
  await verifySettingsSave();

  const row = document.querySelector('[data-row-key]');
  const styleNodes = () => [...document.querySelectorAll('style[data-plugin]')];
  assert.ok(styleNodes().length > 0);
  assert.ok(styleNodes().every(style => style.dataset.plugin === packageName));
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

  await verifyActivity(row);
  await verifyPinHint();

  frame.removeAttribute('data-sidebar-drawer');
  const openerWithoutOwner = frame.querySelector('[data-sidebar-opener]');
  const matches = openerWithoutOwner.matches;
  openerWithoutOwner.matches = selector => selector === ':hover' || matches.call(openerWithoutOwner, selector);
  const pointerOver = target => target.dispatchEvent(Object.assign(new window.MouseEvent('pointerover', { bubbles: true }), { pointerType: 'mouse' }));
  const sidebarToggle = frame.querySelector('[data-sidebar-toggle]');
  const expectedComponent = () => null;
  const entryWithoutButton = { component: expectedComponent };
  sidebarEntries.push(entryWithoutButton);
  sidebarToggle.removeAttribute('data-sidebar-toggle');
  for (const notify of sidebarListeners) notify();
  assert.equal(sidebarRegistrations, 0, 'the slot is untouched if the expected button is missing');
  assert.equal(entryWithoutButton.component, expectedComponent, 'the owner is untouched if its button is missing');
  pointerOver(openerWithoutOwner);
  await new Promise(resolve => window.setTimeout(resolve, 100));
  assert.equal(frame.hasAttribute('data-sbp-preview'), false);
  sidebarEntries.length = 0;
  for (const notify of sidebarListeners) notify();
  sidebarToggle.setAttribute('data-sidebar-toggle', '');
  pointerOver(document.body);
  pointerOver(openerWithoutOwner);
  await new Promise(resolve => window.setTimeout(resolve, 100));
  assert.equal(frame.hasAttribute('data-sbp-preview'), false, 'rail hover falls back when there is no sidebar owner');
  assert.equal(openerWithoutOwner.hasAttribute('data-sbp-hover-opener'), false);
  assert.equal(document.querySelector('[data-sbp-drag-guard]'), null);
  assert.equal(sidebarRegistrations, 0);
  let nativeClicks = 0;
  openerWithoutOwner.addEventListener('click', () => { nativeClicks += 1; });
  openerWithoutOwner.focus();
  openerWithoutOwner.click();
  assert.equal(document.activeElement, openerWithoutOwner);
  assert.equal(nativeClicks, 1, 'keyboard click reaches the native opener when preview is unavailable');
  delete openerWithoutOwner.matches;

  await fiber.dispose();
  fiber = undefined;
  assert.equal(contributions.size, 0);
  assert.equal(serveForm, undefined);
  assert.equal(locales.size, 0);
  assert.equal(styleNodes().length, 0);
  assert.equal(row.hasAttribute('data-sbp-running'), false);
  assert.equal(row.hasAttribute('aria-describedby'), false);
  for (const store of [current, legacy, workspaces, sessions, statuses, localeUpdates]) {
    assert.equal(store.subscriptions, 0);
  }

  setFrameWidth(1200);
  frame.removeAttribute('data-sidebar-drawer');
  frame.removeAttribute('data-sidebar-collapsed');
  const opener = document.querySelector('[data-sidebar-opener]');
  const column = document.querySelector('[data-sidebar-toggle]').closest('aside');
  const center = document.createElement('div');
  column.after(center);
  const hostStyle = document.createElement('style');
  hostStyle.textContent = `
    [data-platform='darwin'] [data-sidebar-collapsed] { --dsh-frame-leading-clearance: 160px; }
    [data-platform='darwin'] aside + div { border-left: 0.5px solid rgb(0, 0, 0); }
    [data-platform='darwin'] [data-sidebar-collapsed] > aside + div { border-left: none; }
  `;
  document.head.append(hostStyle);
  document.documentElement.dataset.platform = 'darwin';
  const SidebarMock = ({ collapsed, width }) => createElement(
    'div',
    { 'data-sidebar-root': '', 'data-collapsed': String(collapsed), 'data-width': String(width) },
    createElement('button', { 'data-sidebar-toggle': '', 'aria-label': 'Open sidebar' }),
  );
  let sidebarVersion = 0;
  const sidebarEntry = { options: { name: 'sidebar' }, component: SidebarMock };
  sidebarEntries.push(sidebarEntry);
  const bumpSidebarVersion = () => { sidebarVersion += 1; };
  sidebarListeners.add(bumpSidebarVersion);
  const SidebarOutlet = () => {
    useSyncExternalStore(
      listener => slots.subscribe('sidebar', listener),
      () => sidebarVersion,
    );
    return createElement(sidebarEntry.component, { collapsed: true, width: 0, animating: false });
  };
  const sidebarRoot = createRoot(column);
  globalThis.window = window;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  await act(() => sidebarRoot.render(createElement(SidebarOutlet)));
  await act(async () => {
    fiber = ctx.plugin({ name: client.name, inject: [...client.inject], apply: client.apply });
    await fiber;
  });
  assert.equal(frame.hasAttribute('data-sidebar-collapsed'), true, 'a new client restores the collapse saved by the previous client');
  await new Promise(resolve => window.requestAnimationFrame(resolve));
  assert.equal(row.hasAttribute('data-sbp-running'), true, 'the rail layout keeps the workspace marker');
  assert.equal(contributions.has(badgeSlot), false, 'the rail layout preserves the host update notification');

  frame.style.gridTemplateColumns = '0px minmax(0px, 1fr) minmax(0px, 0px)';
  const nativeMatches = opener.matches;
  opener.matches = selector => selector === ':hover' || nativeMatches.call(opener, selector);
  const pointer = (type, bubbles = false) => Object.assign(new window.MouseEvent(type, { bubbles }), { pointerType: 'mouse' });
  try {
    const togglesBefore = toggleCount;
    opener.dispatchEvent(pointer('pointerover', true));
    await act(() => new Promise(resolve => window.setTimeout(resolve, 100)));
    assert.equal(toggleCount, togglesBefore, 'rail preview does not toggle host collapsed state');
    assert.equal(frame.getAttribute('data-sbp-preview'), 'rail');
    assert.equal(frame.hasAttribute('data-sidebar-collapsed'), true);
    assert.equal(column.querySelector('[data-sidebar-root]')?.getAttribute('data-collapsed'), 'false');
    assert.equal(column.querySelector('[data-sidebar-root]')?.getAttribute('data-width'), '280');
    assert.equal(window.getComputedStyle(frame).getPropertyValue('--dsh-frame-leading-clearance').trim(), '160px');
    assert.equal(window.getComputedStyle(column).position, 'absolute');
    assert.equal(window.getComputedStyle(column).left, '0px');
    assert.equal(column.style.getPropertyValue('--sbp-preview-width'), '280px');
    assert.notEqual(window.getComputedStyle(center).borderLeftStyle, 'solid');

    const focusedPin = column.querySelector('[data-sbp-pin]');
    assert.ok(focusedPin);
    focusedPin.focus();
    await act(() => focusedPin.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    assert.equal(frame.hasAttribute('data-sbp-preview'), false, 'Escape dismisses the rail preview');
    assert.equal(document.activeElement, opener, 'Escape restores the opener focus');

    opener.dispatchEvent(pointer('pointerover', true));
    await act(() => new Promise(resolve => window.setTimeout(resolve, 100)));
    assert.equal(frame.getAttribute('data-sbp-preview'), 'rail');
    document.body.dispatchEvent(pointer('pointermove', true));
    await act(() => new Promise(resolve => window.setTimeout(resolve, 250)));
    assert.equal(toggleCount, togglesBefore, 'closing rail preview does not toggle host collapsed state');
    assert.equal(frame.hasAttribute('data-sbp-preview'), false);
    assert.equal(frame.hasAttribute('data-sidebar-collapsed'), true);
    assert.equal(column.querySelector('[data-sidebar-root]')?.getAttribute('data-collapsed'), 'true');
    assert.equal(column.style.getPropertyValue('--sbp-preview-width'), '');

    opener.dispatchEvent(pointer('pointerover', true));
    await act(() => new Promise(resolve => window.setTimeout(resolve, 100)));
    const pin = column.querySelector('[data-sbp-pin]');
    assert.ok(pin);
    await act(() => { pin.click(); });
    assert.equal(toggleCount, togglesBefore + 1, 'pinning commits real expansion');
    assert.equal(frame.hasAttribute('data-sbp-preview'), false);
    assert.equal(frame.hasAttribute('data-sidebar-collapsed'), false);
    assert.equal(window.localStorage.getItem(sidebarStorageKey), 'false');
  } finally {
    sidebarListeners.delete(bumpSidebarVersion);
    await act(() => sidebarRoot.unmount());
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    delete globalThis.window;
    sidebarEntries.length = 0;
    opener.matches = nativeMatches;
    delete document.documentElement.dataset.platform;
    frame.style.removeProperty('grid-template-columns');
    hostStyle.remove();
    center.remove();
  }
} finally {
  try {
    await act(async () => {
    await fiber?.dispose();
    fiber = undefined;
  });
  } finally {
    try {
      await provider.dispose();
    } finally {
      window.close();
    }
  }
}

console.log('sidebar-plus: guarded client wiring and disposal passed');
