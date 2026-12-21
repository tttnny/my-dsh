import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const repo = resolve(process.argv[2] ?? process.cwd());
const pkgRoot = join(repo, 'plugins/dsh-theme');
const require = createRequire(join(pkgRoot, 'package.json'));
const React = require('react');
const { JSDOM } = require('jsdom');
const jsxRuntime = require('react/jsx-runtime');
const ReactDOM = require('react-dom');
const zod = require('zod');

const checks = [];
const check = (name, ok, detail = '') => {
  checks.push({ name, ok: Boolean(ok), detail });
};

const dom = new JSDOM('<!doctype html><html><body><div id="host"></div></body></html>', {
  url: 'http://localhost/', pretendToBeVisual: true,
});
const { window } = dom;
for (const [key, value] of Object.entries({
  window, document: window.document, navigator: window.navigator,
  HTMLElement: window.HTMLElement, Element: window.Element, Node: window.Node,
  Event: window.Event, MouseEvent: window.MouseEvent, MutationObserver: window.MutationObserver,
  getComputedStyle: window.getComputedStyle.bind(window), IS_REACT_ACT_ENVIRONMENT: true,
})) {
  Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
}
const { createRoot } = await import(pathToFileURL(require.resolve('react-dom/client')).href);
const act = React.act;
const flush = (ms = 0) => new Promise(resolveFlush => setTimeout(resolveFlush, ms));

const buttonProps = [];
const primitives = {
  Button(props) {
    buttonProps.push({ ...props });
    return React.createElement('button', { ...props, 'data-primitive': 'Button' });
  },
  Switch({ checked, onChange, label, describedBy, disabled }) {
    return React.createElement('button', {
      type: 'button', 'data-primitive': 'Switch', role: 'switch', disabled,
      'aria-checked': checked, 'aria-label': label, 'aria-describedby': describedBy,
      onClick: () => onChange(!checked),
    });
  },
  Menu({ anchor, items = [], selectedId, onSelect }) {
    return React.createElement('div', { 'data-primitive': 'Menu' }, anchor,
      React.createElement('div', { role: 'menu' }, items.map(item => React.createElement('button', {
        key: item.id, type: 'button', 'data-menu-id': item.id,
        'aria-selected': item.id === selectedId, onClick: () => onSelect(item.id),
      }, item.label))));
  },
  MarkdownText({ text }) {
    return React.createElement('div', { 'data-primitive': 'MarkdownText' }, text);
  },
};
const stub = new Proxy({}, { get: () => () => null });
let exported;
window.__ModuleLoader__ = {
  load({ factory }) {
    exported = factory((spec) => {
      if (spec === 'react') return React;
      if (spec === 'react/jsx-runtime') return jsxRuntime;
      if (spec === 'react-dom') return ReactDOM;
      if (spec === 'zod') return zod;
      if (spec === '@deepseek-ai/dsh-client-ui-primitives' || spec === '@deepseek-ai/dsh-client-ui-primitives/client') return primitives;
      if (spec === '@deepseek-ai/dsh-client-store') return { useSnapshot: () => ({}) };
      if (spec === '@deepseek-ai/dsh-client-locale' || spec === '@deepseek-ai/dsh-client-locale/client') return stub;
      return stub;
    });
  },
};
await import(pathToFileURL(join(pkgRoot, 'lib/client.js')).href + '?probe=' + Date.now());
const Card = exported.ThemeSettingsCard;
check('ThemeSettingsCard exported', typeof Card === 'function');

const DEFAULTS = Object.freeze({
  palette: 'warm', fontPreset: 'native', markdown: true, typography: true, headings: true,
  quotes: true, tables: true, codeBlocks: true, rules: true, images: true, changedFiles: true,
  presentedFiles: true, bubbles: true, questionReply: true, processActivity: true, cards: true,
  headerTabs: true, settingsNav: true, workspaceActivity: true, hoverPreview: true,
});
const listeners = new Set();
let snapshot;
let writes = [];
let failFields = new Set();
const set = async (field, value) => {
  writes.push({ field, value });
  if (failFields.has(field)) return false;
  snapshot = { ...snapshot, value: { ...snapshot.value, [field]: value }, revision: (snapshot.revision ?? 0) + 1 };
  for (const listener of [...listeners]) listener();
  return true;
};
const form = {
  getSnapshot: () => snapshot,
  subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
  set,
};
const t = key => key;

async function render(value, writable = true) {
  writes = [];
  snapshot = { status: 'ready', value: { ...DEFAULTS, ...value }, writable, revision: 1 };
  const host = window.document.createElement('div');
  window.document.body.append(host);
  const root = createRoot(host);
  await act(async () => { root.render(React.createElement(Card, { t, form })); await flush(); });
  return { host, root };
}
const resetOf = host => [...host.querySelectorAll('button')].find(button => {
  const label = (button.getAttribute('aria-label') ?? '').trim();
  const text = button.textContent.trim();
  return button.hasAttribute('data-config-reset')
    || label === 'action.reset' || text === 'action.reset'
    || /^(?:恢复默认|恢复默认值|重置|reset|reset to defaults)$/i.test(label)
    || /^(?:恢复默认|恢复默认值|重置|reset|reset to defaults)$/i.test(text);
});

let rendered = await render({ palette: 'native', fontPreset: 'claude', headings: false });
const reset = resetOf(rendered.host);
check('reset control exists', reset !== undefined, reset ? String(reset.outerHTML).slice(0, 160) : '');
check('reset uses host Button', reset?.dataset.primitive === 'Button');
check('reset has accessible reset label', reset?.getAttribute('aria-label') === 'action.reset' || reset?.textContent.trim() === 'action.reset');
check('reset size sm', buttonProps.some(props => props.size === 'sm' && (props['data-config-reset'] !== undefined || props['aria-label'] === 'action.reset')));

let resetWrites = null;
if (reset) {
  await act(async () => { reset.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); await flush(); });
  resetWrites = writes.map(({ field, value }) => [field, value]).sort((a, b) => a[0].localeCompare(b[0]));
}
const expected = [['fontPreset', 'native'], ['headings', true], ['palette', 'warm']];
check('writes only differing fields', resetWrites !== null && JSON.stringify(resetWrites) === JSON.stringify(expected), JSON.stringify(resetWrites));
check('reset reaches defaults', resetWrites !== null && snapshot.value.palette === 'warm' && snapshot.value.fontPreset === 'native' && snapshot.value.headings === true);

const atDefaults = await render({});
const resetAtDefaults = resetOf(atDefaults.host);
if (resetAtDefaults) {
  await act(async () => { resetAtDefaults.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); await flush(); });
}
check('no writes when already defaults', writes.length === 0, String(writes.length));

const readOnly = await render({ headings: false }, false);
const resetReadOnly = resetOf(readOnly.host);
check('read-only disables reset', resetReadOnly?.disabled === true);

const failing = await render({ palette: 'native', fontPreset: 'claude', headings: false });
failFields = new Set(['headings']);
const resetFailing = resetOf(failing.host);
if (resetFailing) {
  await act(async () => { resetFailing.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); await flush(5); });
}
const alert = failing.host.querySelector('.my-dsh-config-alert');
check('failed reset shows retryable error', alert !== null && /action.retry|retry/i.test(alert.textContent));
const retry = alert?.querySelector('button');
const beforeRetry = writes.length;
if (retry) {
  failFields = new Set();
  await act(async () => { retry.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); await flush(5); });
}
check('retry only retries failed fields', Boolean(retry) && writes.length === beforeRetry + 1 && writes.at(-1)?.field === 'headings', JSON.stringify(writes.slice(beforeRetry)));

const priorError = await render({ headings: true });
failFields = new Set(['headings']);
const headingSwitch = priorError.host.querySelector('[data-config-key="headings"] [data-primitive="Switch"]');
if (headingSwitch) {
  await act(async () => { headingSwitch.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); await flush(5); });
}
snapshot = { ...snapshot, value: { ...snapshot.value, headings: false }, revision: (snapshot.revision ?? 0) + 1 };
for (const listener of [...listeners]) listener();
await flush();
failFields = new Set();
const priorReset = resetOf(priorError.host);
if (priorReset) {
  await act(async () => { priorReset.dispatchEvent(new window.MouseEvent('click', { bubbles: true })); await flush(5); });
}
check('successful reset clears prior field errors', priorError.host.querySelector('.my-dsh-config-alert') === null);

const localeSource = readFileSync(join(pkgRoot, 'src/client/locales.ts'), 'utf8');
check('locale has action.reset in zh and en', (localeSource.match(/'action[.]reset'/g) ?? []).length >= 2);

for (const { root } of [rendered, atDefaults, readOnly, failing, priorError]) await act(async () => root.unmount());
console.log(JSON.stringify({ checks, writes, snapshot }, null, 2));
process.exitCode = checks.every(item => item.ok) ? 0 : 1;
