import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { Context } from '@deepseek-ai/cordis';
import { JSDOM } from 'jsdom';

const require = createRequire(import.meta.url);
const packageName = '@lynn123411/dsh-sidebar-plus';
const pluginVersion = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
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
globalThis.window = window;
globalThis.document = document;
const { act, createElement, useSyncExternalStore } = await import('react');
const { createRoot } = await import('react-dom/client');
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
    assert.equal(namespace, settingsNamespace, 'the legacy dsh-native-plus namespace is never read');
    return current;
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
    await act(async () => {
      document.body.dispatchEvent(pointer('pointermove', true));
      await new Promise(resolve => window.setTimeout(resolve, 250));
    });
    assert.equal(frame.hasAttribute('data-sbp-preview'), false);
    assert.equal(pin.isConnected, false);
    assert.equal(hostTooltipOpen, false, 'no stale host tooltip appears after the preview closes');
    assert.doesNotMatch(document.querySelector('[data-plugin-css$="/preview.css"]').textContent, /role=['"]tooltip['"]/);

    await act(() => current.set({ ...current.getSnapshot(), value: { hoverOpenDelayMs: 0, hoverCloseDelayMs: 0 } }));
    opener.dispatchEvent(pointer('pointerover', true));
    await new Promise(resolve => window.setTimeout(resolve, 20));
    assert.equal(frame.getAttribute('data-sbp-preview'), 'drawer', '0ms open delay opens immediately');
    document.body.dispatchEvent(pointer('pointermove', true));
    await new Promise(resolve => window.setTimeout(resolve, 20));
    assert.equal(frame.hasAttribute('data-sbp-preview'), false, '0ms close delay closes immediately');

    await act(() => current.set({ ...current.getSnapshot(), value: { hoverOpenDelayMs: 200, hoverCloseDelayMs: 1000 } }));
    opener.dispatchEvent(pointer('pointerover', true));
    await new Promise(resolve => window.setTimeout(resolve, 100));
    assert.equal(frame.hasAttribute('data-sbp-preview'), false, 'configured open delay is read instead of the old 80ms constant');
    await new Promise(resolve => window.setTimeout(resolve, 150));
    assert.equal(frame.getAttribute('data-sbp-preview'), 'drawer', 'configured 200ms open delay opens the preview');
    await act(() => current.set({ ...current.getSnapshot(), value: { hoverOpenDelayMs: 200, hoverCloseDelayMs: 0 } }));
    document.body.dispatchEvent(pointer('pointermove', true));
    await new Promise(resolve => window.setTimeout(resolve, 20));
    assert.equal(frame.hasAttribute('data-sbp-preview'), false, 'changing the close delay takes effect without rebinding listeners');
    await act(() => current.set({ ...current.getSnapshot(), value: {} }));

    const key = (target, init) => target.dispatchEvent(new window.KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
    opener.focus();
    const plainSpace = new window.KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true });
    opener.dispatchEvent(plainSpace);
    assert.equal(plainSpace.defaultPrevented, false, 'Space keeps its native button behavior');
    const plainEnter = new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    opener.dispatchEvent(plainEnter);
    assert.equal(plainEnter.defaultPrevented, false, 'Enter keeps its native button behavior');
    assert.equal(frame.hasAttribute('data-sbp-preview'), false);
    const altDown = new window.KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true, cancelable: true });
    opener.dispatchEvent(altDown);
    assert.equal(altDown.defaultPrevented, true);
    assert.equal(frame.getAttribute('data-sbp-preview'), 'drawer', 'Alt+ArrowDown opens a keyboard preview');
    const keyboardPin = frame.querySelector('[data-sbp-pin]');
    assert.ok(keyboardPin);
    assert.equal(document.activeElement, keyboardPin, 'keyboard preview moves focus into the sidebar');
    key(document.activeElement, { key: 'Escape' });
    assert.equal(frame.hasAttribute('data-sbp-preview'), false, 'Escape dismisses the keyboard preview');
    assert.equal(document.activeElement, opener, 'Escape returns focus to the opener');
    const ctrlAltDown = new window.KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, ctrlKey: true, bubbles: true, cancelable: true });
    opener.dispatchEvent(ctrlAltDown);
    assert.equal(ctrlAltDown.defaultPrevented, false);
    assert.equal(frame.hasAttribute('data-sbp-preview'), false, 'modified Alt+ArrowDown is left to the host');
    document.activeElement?.blur?.();
    const unfocusedDown = new window.KeyboardEvent('keydown', { key: 'ArrowDown', altKey: true, bubbles: true, cancelable: true });
    document.body.dispatchEvent(unfocusedDown);
    assert.equal(unfocusedDown.defaultPrevented, false);
    assert.equal(frame.hasAttribute('data-sbp-preview'), false, 'Alt+ArrowDown needs a focused sidebar opener');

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
    await act(async () => {
      current.set({ ...current.getSnapshot(), value: { hoverPreview: true } });
      localeUpdates.set('en');
    });
    assert.ok(document.querySelector('[data-plugin-css$="/preview.css"]'));
  } finally {
    await act(() => root.unmount());
    opener.removeEventListener('pointerover', armHostTooltip);
    opener.removeEventListener('pointerout', closeHostTooltip);
    window.HTMLElement.prototype.getBoundingClientRect = nativeRect;
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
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
  assert.equal(row.getAttribute('data-sbp-running-count'), '1');
  assert.equal(row.querySelector('[data-sbp-activity-description]')?.textContent, 'A session is running');
  current.set({ ...current.getSnapshot(), value: { workspaceActivity: false } });
  await nextPaint();
  assert.equal(row.hasAttribute('data-sbp-running'), false);
  assert.equal(row.hasAttribute('data-sbp-running-count'), false);
  current.set({ ...current.getSnapshot(), value: {} });
  await nextPaint();
  assert.equal(row.hasAttribute('data-sbp-running'), true);
  assert.equal(row.getAttribute('data-sbp-running-count'), '1');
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
    const switchFields = ['workspaceActivity', 'hoverPreview', 'rememberCollapsed'];
    assert.equal(container.querySelectorAll('.my-dsh-config-group > .my-dsh-config-card').length, 2);
    assert.equal(switches.length, 3);
    assert.deepEqual(states(), ['true', 'true', 'true']);
    assert.ok(switches.every(input => input.hasAttribute('data-host-switch')), 'settings use the host Switch primitive');
    assert.equal(container.querySelector('.dsh-sbp-switch'), null);
    assert.doesNotMatch(readFileSync(new URL('../src/client/settings.css', import.meta.url), 'utf8'), /\.dsh-sbp-switch\b/, 'the handwritten switch styles are gone');
    assert.equal(container.querySelector('form, button:not([role="switch"])'), null, 'no separate save control');
    for (const [index, field] of switchFields.entries()) {
      const input = switches[index];
      const label = input.closest('.my-dsh-config-row').querySelector('.my-dsh-config-row-title');
      const hint = document.getElementById(input.getAttribute('aria-describedby'));
      assert.equal(label.textContent, input.getAttribute('aria-label'));
      assert.equal(window.getComputedStyle(label).fontSize, '14px');
      assert.equal(window.getComputedStyle(hint).fontSize, '12px');
      assert.equal(input.getAttribute('aria-label'), t(`${field}.label`));
      assert.equal(hint?.textContent, t(`${field}.hint`));
    }
    const inputs = [...container.querySelectorAll('input[type="number"]')];
    const delayFields = ['hoverOpenDelayMs', 'hoverCloseDelayMs'];
    assert.equal(inputs.length, 2);
    assert.deepEqual(inputs.map(input => input.value), ['80', '220']);
    for (const [index, field] of delayFields.entries()) {
      const input = inputs[index];
      const row = input.closest('.my-dsh-config-row');
      const label = row.querySelector('.my-dsh-config-row-title');
      const hint = document.getElementById(input.getAttribute('aria-describedby'));
      assert.equal(label.textContent, input.getAttribute('aria-label'));
      assert.equal(input.getAttribute('aria-label'), t(`${field}.label`));
      assert.equal(hint?.textContent, t(`${field}.hint`));
      assert.equal(input.min, '0');
      assert.equal(input.max, '1000');
      assert.equal(input.step, '1');
      assert.equal(row.querySelector('.dsh-sbp-delay-unit').textContent, 'ms');
    }
    await act(() => current.set({ ...current.getSnapshot(), writable: false, value: { workspaceActivity: true } }));
    assert.deepEqual(states(), ['true', 'true', 'true']);
    assert.ok(switches.every(input => input.disabled));
    assert.ok(inputs.every(input => input.disabled));
    await act(() => current.set({ ...current.getSnapshot(), writable: true, value: {} }));
    const save = current.mutate;
    let rejectSave;
    writes.length = 0;
    current.mutate = () => new Promise(resolve => { rejectSave = () => resolve(false); });
    await act(() => switches[0].click());
    assert.deepEqual(states(), ['false', 'true', 'true']);
    assert.ok(switches[0].disabled, 'prevent duplicate edits during save');
    await act(async () => { rejectSave(); });
    current.mutate = save;
    assert.deepEqual(states(), ['true', 'true', 'true'], 'failed save restores the prior state');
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
    assert.ok(document.querySelector('[data-plugin-css$="/preview.css"]'), 're-enabling preview restores its stylesheet');

    writes.length = 0;
    const setInput = async (input, value) => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      await act(async () => {
        setter.call(input, value);
        input.dispatchEvent(new window.Event('input', { bubbles: true }));
      });
    };
    const blurInput = async (input) => {
      await act(async () => {
        input.focus();
        input.blur();
        await Promise.resolve();
      });
    };
    await setInput(inputs[0], '1001');
    await blurInput(inputs[0]);
    assert.equal(container.querySelector('[role=status]')?.textContent, t('delay.invalid'));
    assert.deepEqual(writes, [], 'an out-of-range delay is not saved');
    await setInput(inputs[0], '-1');
    await blurInput(inputs[0]);
    assert.equal(container.querySelector('[role=status]')?.textContent, t('delay.invalid'));
    await setInput(inputs[0], '1.5');
    await blurInput(inputs[0]);
    assert.equal(container.querySelector('[role=status]')?.textContent, t('delay.invalid'));
    await setInput(inputs[0], '');
    await blurInput(inputs[0]);
    assert.equal(container.querySelector('[role=status]')?.textContent, t('delay.invalid'));
    assert.deepEqual(writes, []);

    await setInput(inputs[0], '0');
    await blurInput(inputs[0]);
    assert.equal(container.querySelector('[role=status]'), null);
    assert.equal(inputs[0].value, '0');
    assert.deepEqual(writes.at(-1).changes, [{ op: 'set', path: ['hoverOpenDelayMs'], value: 0 }]);
    await setInput(inputs[0], '1000');
    await blurInput(inputs[0]);
    assert.deepEqual(writes.at(-1).changes, [{ op: 'set', path: ['hoverOpenDelayMs'], value: 1000 }]);
    await setInput(inputs[1], '0');
    await blurInput(inputs[1]);
    assert.deepEqual(writes.at(-1).changes, [{ op: 'set', path: ['hoverCloseDelayMs'], value: 0 }]);
    await setInput(inputs[1], '1000');
    await act(async () => {
      inputs[1].focus();
      inputs[1].dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      await Promise.resolve();
    });
    assert.deepEqual(writes.at(-1).changes, [{ op: 'set', path: ['hoverCloseDelayMs'], value: 1000 }], 'Enter commits the delay');

    await act(async () => { switches[2].click(); });
    assert.deepEqual(writes.at(-1).changes, [{ op: 'set', path: ['rememberCollapsed'], value: false }]);
    assert.equal(switches[2].getAttribute('aria-checked'), 'false');
    await act(() => current.set({ ...current.getSnapshot(), value: {} }));
    writes.length = 0;
  } finally {
    await act(() => root.unmount());
    container.remove();
    delete globalThis.IS_REACT_ACT_ENVIRONMENT;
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
        if (spec === '@deepseek-ai/dsh-client-ui-primitives') return {
          Switch({ checked, onChange, label, disabled, describedBy, className, title }) {
            return createElement('button', {
              type: 'button', role: 'switch', className, title,
              'data-host-switch': '',
              'aria-checked': checked, 'aria-label': label, 'aria-describedby': describedBy,
              disabled,
              onClick: () => { if (!disabled) onChange(!checked); },
            }, createElement('span'));
          },
          Input({ className, ...props }) {
            return createElement('span', { className }, createElement('input', props));
          },
        };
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
  assert.deepEqual(formLookups, [settingsNamespace]);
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
  assert.equal(props.preview.getSnapshot().state, 'idle', 'no degraded notice before the sidebar slot mounts');
  assert.equal(locales.get('sidebarPlus').en['activity.running'], 'A session is running');
  assert.equal(locales.get('sidebarPlus').en['activity.runningCount'], '{count} sessions or subagents are running');

  current.set({ ...current.getSnapshot(), value: { rememberCollapsed: false } });
  assert.equal(window.localStorage.getItem(sidebarStorageKey), null, 'disabling collapse memory clears the saved preference');
  frame.removeAttribute('data-sidebar-collapsed');
  await Promise.resolve();
  assert.equal(window.localStorage.getItem(sidebarStorageKey), null, 'disabled collapse memory does not save changes');
  setFrameWidth(1200);
  current.set({ ...current.getSnapshot(), value: {} });
  frame.setAttribute('data-sidebar-collapsed', '');
  await Promise.resolve();
  assert.equal(window.localStorage.getItem(sidebarStorageKey), 'true', 're-enabling collapse memory saves the wide state again');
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
  const warnings = [];
  const originalWarn = console.warn;
  console.warn = (...args) => { warnings.push(args.join(' ')); };
  for (const notify of sidebarListeners) notify();
  assert.equal(sidebarRegistrations, 0, 'the slot is untouched if the expected button is missing');
  assert.equal(entryWithoutButton.component, expectedComponent, 'the owner is untouched if its button is missing');
  pointerOver(openerWithoutOwner);
  await new Promise(resolve => window.setTimeout(resolve, 100));
  assert.equal(frame.hasAttribute('data-sbp-preview'), false);
  assert.equal(props.preview.getSnapshot().state, 'degraded', 'missing anchors surface as a degraded preview');
  assert.equal(props.preview.getSnapshot().reason, 'anchor');
  assert.ok(warnings.some(line => line.includes('dsh-sidebar-plus@' + pluginVersion) && line.includes('DSH unknown') && line.includes('anchor')),
    'degradation warns with the plugin and host versions');
  console.warn = originalWarn;
  sidebarEntries.length = 0;
  for (const notify of sidebarListeners) notify();
  assert.equal(props.preview.getSnapshot().state, 'idle', 'removing the sidebar owner clears the degraded state');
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

  {
    const degradedWarnings = [];
    const previousWarn = console.warn;
    console.warn = (...args) => { degradedWarnings.push(args.join(' ')); };
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    const degradedContainer = document.createElement('section');
    document.body.append(degradedContainer);
    const degradedRoot = createRoot(degradedContainer);
    const t = locale.bind('sidebarPlus');
    try {
      const first = { component: () => null };
      const second = { component: () => null };
      sidebarEntries.push(first, second);
      for (const notify of sidebarListeners) notify();
      assert.equal(props.preview.getSnapshot().state, 'degraded', 'multiple sidebar entries are reported instead of silently skipped');
      assert.equal(props.preview.getSnapshot().reason, 'slot-entries');
      assert.equal(typeof first.component, 'function');
      assert.equal(typeof second.component, 'function');
      assert.ok(degradedWarnings.some(line => line.includes('slot-entries') && line.includes('dsh-sidebar-plus@' + pluginVersion)));
      await act(() => degradedRoot.render(createElement(component, { ...props, t, view: 'page' })));
      assert.ok(degradedContainer.querySelector('.dsh-sbp-settings-degraded'));
      assert.ok(degradedContainer.textContent.includes(t('preview.degraded')));
      assert.ok(degradedContainer.textContent.includes(t('preview.degraded.slotEntries')));
      sidebarEntries.length = 0;
      const frozenTarget = () => null;
      const frozen = {};
      Object.defineProperty(frozen, 'component', { value: frozenTarget, writable: false, configurable: true });
      sidebarEntries.push(frozen);
      await act(async () => { for (const notify of sidebarListeners) notify(); });
      assert.equal(props.preview.getSnapshot().state, 'degraded');
      assert.equal(props.preview.getSnapshot().reason, 'slot-writable', 'a non-writable sidebar entry is reported');
      assert.equal(frozen.component, frozenTarget, 'a frozen entry is never mutated');
      assert.ok(degradedContainer.textContent.includes(t('preview.degraded.slotWritable')));
      sidebarEntries.length = 0;
      sidebarEntries.push({ component: null });
      await act(async () => { for (const notify of sidebarListeners) notify(); });
      assert.equal(props.preview.getSnapshot().reason, 'slot-entry');
      sidebarEntries.length = 0;
      await act(async () => { for (const notify of sidebarListeners) notify(); });
      assert.equal(props.preview.getSnapshot().state, 'idle');
      assert.ok(degradedWarnings.some(line => line.includes('slot-writable')));
    } finally {
      await act(() => degradedRoot.unmount());
      degradedContainer.remove();
      console.warn = previousWarn;
      delete globalThis.IS_REACT_ACT_ENVIRONMENT;
    }
  }

  await fiber.dispose();
  fiber = undefined;
  assert.equal(contributions.size, 0);
  assert.equal(serveForm, undefined);
  assert.equal(locales.size, 0);
  assert.equal(styleNodes().length, 0);
  assert.equal(row.hasAttribute('data-sbp-running'), false);
  assert.equal(row.hasAttribute('aria-describedby'), false);
  for (const store of [current, workspaces, sessions, statuses, localeUpdates]) {
    assert.equal(store.subscriptions, 0);
  }

  assert.equal(window.localStorage.getItem(sidebarStorageKey), 'true');
  setFrameWidth(700);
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
  assert.equal(frame.hasAttribute('data-sidebar-collapsed'), false, 'narrow startup waits before restoring the saved collapse');
  setFrameWidth(1200);
  window.dispatchEvent(new window.Event('resize'));
  await Promise.resolve();
  assert.equal(frame.hasAttribute('data-sidebar-collapsed'), true, 'the first wide width restores the saved collapse');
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
