import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const require = createRequire(import.meta.url);
const dom = new JSDOM('<!doctype html><html><body></body></html>', { pretendToBeVisual: true });
const { document } = dom.window;
globalThis.window = dom.window;

let client;
window.__ModuleLoader__ = {
  load: ({ factory }) => {
    client = factory((spec) => {
      if (['react', 'react/jsx-runtime', 'react-dom'].includes(spec)) return require(spec);
      if (spec === '@deepseek-ai/dsh-client-ui-primitives') return {};
      throw new Error(`module table miss: ${spec}`);
    });
  },
};
await import('../lib/client.js');
const { ACTIVITY_ATTRIBUTE, activitySetting, watchWorkspaceActivity } = client;
assert.equal(ACTIVITY_ATTRIBUTE, 'data-sbp-running');

const css = readFileSync(new URL('../src/client/activity.css', import.meta.url), 'utf8');
const style = document.createElement('style');
style.textContent = css;
document.head.append(style);
const rules = [...style.sheet.cssRules];
const rowSelector = `[${ACTIVITY_ATTRIBUTE}]`;
const dot = rules.find((rule) => rule.selectorText === `${rowSelector}::after`);
assert.equal(dot.style.getPropertyValue('width'), '6px');
assert.equal(dot.style.getPropertyValue('height'), '6px');
assert.equal(dot.style.getPropertyValue('background'), 'var(--dsw-alias-label-tertiary)');
assert.equal(dot.style.getPropertyValue('border-radius'), '50%');
assert.equal(dot.style.getPropertyValue('corner-shape'), 'round');
assert.match(dot.style.getPropertyValue('animation'), /\b2\.4s\b.*\binfinite\b/);
const hover = rules.find((rule) => rule.conditionText === '(hover: hover)').cssRules[0];
assert.equal(hover.selectorText, `${rowSelector}:hover::after`);
assert.equal(hover.style.getPropertyValue('visibility'), 'hidden');
const menu = rules.find((rule) => rule.selectorText === `${rowSelector}:has([aria-expanded='true'])::after`);
assert.equal(menu.style.getPropertyValue('visibility'), 'hidden');
const reducedMotion = rules.find((rule) => rule.conditionText === '(prefers-reduced-motion: reduce)').cssRules[0];
assert.equal(reducedMotion.selectorText, dot.selectorText);
assert.equal(reducedMotion.style.getPropertyValue('animation'), 'none');

const hostSource = process.env.DSH_SOURCE || [
  fileURLToPath(new URL('../../../../github/deepseek-harness/', import.meta.url)),
  fileURLToPath(new URL('../../../../deepseek-harness/', import.meta.url)),
].find((path) => existsSync(join(path, 'packages/client')));
if (hostSource) {
  const hostClient = join(hostSource, 'packages/client');
  const anchors = [
    ['ui-workspace/src/client/rows/WorkspaceBrowser.tsx', /\bdata-sidebar-list-area=/],
    ['ui-workspace/src/client/rows/Rows.tsx', /\bdata-row-key=\{`workspace:/],
    ['ui-workspace/src/client/rows/Rows.tsx', /renderFactorySlot\('contextMenu\.button'/],
    ['ui-context-menu/src/client/Button.tsx', /['"]aria-expanded['"]:/],
  ];
  for (const [file, anchor] of anchors) {
    assert.match(readFileSync(join(hostClient, file), 'utf8'), anchor, `宿主锚点变化：${file}`);
  }
} else {
  console.log('  skip 找不到宿主源码（可通过 DSH_SOURCE 指定），跳过侧栏锚点检查');
}

function snapshotStore(initial) {
  let value = initial;
  const listeners = new Set();
  return {
    getSnapshot: () => value,
    get listenerCount() { return listeners.size; },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    push(next) {
      value = next;
      for (const listener of listeners) listener();
    },
  };
}

function sessionsWith(...running) {
  const ids = ['s-running', 's-second', 's-idle', 's-loose'];
  return {
    ids,
    byId: Object.fromEntries([...ids, 's-sub'].map((id) => [id, { running: running.includes(id) }])),
    projectionsBySession: { 's-running': { values: { subagentCatalog: [{ id: 's-sub' }] } } },
  };
}

const currentSetting = snapshotStore({ status: 'ready', value: {} });
const legacySetting = snapshotStore({ status: 'ready', value: { workspaceActivity: false } });
const effectiveSetting = activitySetting(currentSetting, legacySetting);
const changes = [];
const stopSetting = effectiveSetting.subscribe(() => changes.push(effectiveSetting.getSnapshot()));
assert.equal(effectiveSetting.getSnapshot(), false);
currentSetting.push({ status: 'ready', value: { workspaceActivity: true } });
legacySetting.push({ status: 'unavailable' });
currentSetting.push({ status: 'ready', value: { workspaceActivity: false } });
currentSetting.push({ status: 'ready', value: {} });
assert.deepEqual(changes, [true, true, false, true]);
stopSetting();
assert.equal(currentSetting.listenerCount + legacySetting.listenerCount, 0);

const workspaceItems = [
  { workspaceId: 'ws-running', sessionIds: ['s-running', 's-second'] },
  { workspaceId: 'ws-idle', sessionIds: ['s-idle'] },
];
const workspaces = snapshotStore({ items: workspaceItems });
const sessions = snapshotStore(sessionsWith());
const statuses = snapshotStore(new Map());
const enabled = snapshotStore(true);
const description = snapshotStore('有会话正在运行');
const sidebarMarkup = [
  '<aside><div data-sidebar-list-area>',
  '<div data-row-key="workspace:ws-running" aria-expanded="false" aria-label="项目" aria-describedby="host-description">项目</div>',
  '<div data-row-key="workspace:ws-idle">笔记</div>',
  '<div data-row-key="workspace:">未分组</div>',
  '</div></aside>',
].join('');

const descriptionSelector = '[data-sbp-activity-description]';
const row = () => document.querySelector('[data-sidebar-list-area] [data-row-key="workspace:ws-running"]');
const marked = () => [...document.querySelectorAll(`[${ACTIVITY_ATTRIBUTE}]`)].map((el) => el.dataset.rowKey);
const nextPaint = async () => {
  await Promise.resolve();
  await new Promise((resolve) => window.requestAnimationFrame(resolve));
};
const dispose = watchWorkspaceActivity(document, { workspaces, sessions, statuses }, { enabled, description });
const stores = [workspaces, sessions, statuses, enabled, description];
assert.deepEqual(stores.map((store) => store.listenerCount), [1, 1, 1, 1, 1]);

sessions.push(sessionsWith('s-running'));
document.body.insertAdjacentHTML('beforeend', sidebarMarkup);
await nextPaint();
assert.deepEqual(marked(), ['workspace:ws-running'], '侧边栏晚于插件挂载时仍会标记折叠行');
const initialDescription = row().querySelector(descriptionSelector);
assert.ok(initialDescription?.id);
assert.equal(row().getAttribute('aria-label'), '项目');
assert.equal(row().getAttribute('aria-describedby'), `host-description ${initialDescription.id}`);
assert.equal(initialDescription.textContent, '有会话正在运行');

row().setAttribute('aria-expanded', 'true');
await nextPaint();
assert.deepEqual(marked(), [], 'expanded groups use their native session state');
assert.equal(row().getAttribute('aria-describedby'), 'host-description');
row().setAttribute('aria-expanded', 'false');
await nextPaint();
assert.deepEqual(marked(), ['workspace:ws-running']);
const restoredDescription = row().querySelector(descriptionSelector);

description.push('A session is running');
await nextPaint();
assert.equal(restoredDescription.textContent, 'A session is running');
restoredDescription.remove();
await nextPaint();
assert.equal(row().querySelector(descriptionSelector)?.textContent, 'A session is running');
assert.equal(row().querySelector(descriptionSelector)?.id, restoredDescription.id);

enabled.push(false);
await nextPaint();
assert.deepEqual(marked(), []);
assert.equal(row().getAttribute('aria-describedby'), 'host-description');
assert.equal(row().querySelector(descriptionSelector), null);
sessions.push(sessionsWith('s-idle'));
enabled.push(true);
await nextPaint();
assert.deepEqual(marked(), ['workspace:ws-idle'], 'reenabling activity reads the current session state');
sessions.push(sessionsWith('s-running'));
await nextPaint();
assert.deepEqual(marked(), ['workspace:ws-running']);
assert.ok(row().querySelector(descriptionSelector));

sessions.push(sessionsWith('s-running', 's-second'));
await nextPaint();
assert.deepEqual(marked(), ['workspace:ws-running'], '同组多个运行会话只标记一个工作区');

sessions.push(sessionsWith('s-sub'));
await nextPaint();
assert.deepEqual(marked(), ['workspace:ws-running'], '实时状态未知时沿用会话摘要');
statuses.push(new Map([['s-sub', { running: false }]]));
await nextPaint();
assert.deepEqual(marked(), [], '实时停止状态覆盖摘要');

sessions.push(sessionsWith());
statuses.push(new Map([['s-sub', { running: true }], ['s-idle', { running: true }]]));
await nextPaint();
assert.deepEqual(marked(), ['workspace:ws-running', 'workspace:ws-idle'], '实时子代理运行状态映射到父会话所属组');
statuses.push(new Map());
await nextPaint();
assert.deepEqual(marked(), []);

sessions.push(sessionsWith('s-loose'));
await nextPaint();
assert.deepEqual(marked(), ['workspace:'], '未分组会话落到未分组行');
workspaces.push({ items: [{ workspaceId: 'ws-idle', sessionIds: ['s-idle', 's-loose'] }, workspaceItems[0]] });
await nextPaint();
assert.deepEqual(marked(), ['workspace:ws-idle'], '工作区归属变化会重算标记');

const rowMarkup = '<div data-row-key="workspace:ws-running" aria-describedby="host-description">项目</div>';
document.body.insertAdjacentHTML('beforeend', `<main>${rowMarkup}</main>`);
sessions.push(sessionsWith('s-running'));
await nextPaint();
assert.deepEqual(marked(), ['workspace:ws-running']);
assert.equal(document.querySelector('main [data-row-key]').hasAttribute(ACTIVITY_ATTRIBUTE), false);
row().outerHTML = rowMarkup;
await nextPaint();
assert.deepEqual(marked(), ['workspace:ws-running'], '工作区行被替换后恢复标记');
const previousSidebar = document.querySelector('aside');
previousSidebar.outerHTML = sidebarMarkup;
await nextPaint();
assert.deepEqual(marked(), ['workspace:ws-running'], '侧边栏被替换后恢复标记');
assert.equal(previousSidebar.querySelector(`[${ACTIVITY_ATTRIBUTE}], ${descriptionSelector}`), null);

description.push('This update is queued before disposal');
dispose();
await nextPaint();
assert.deepEqual(marked(), []);
assert.equal(document.querySelector(descriptionSelector), null);
assert.equal(row().getAttribute('aria-describedby'), 'host-description');
assert.deepEqual(stores.map((store) => store.listenerCount), [0, 0, 0, 0, 0]);
window.close();
console.log('workspace activity: PASS');
