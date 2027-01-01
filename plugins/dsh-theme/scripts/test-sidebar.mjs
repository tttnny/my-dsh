import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { JSDOM } from 'jsdom';

const require = createRequire(import.meta.url);
const dom = new JSDOM('<!doctype html><html><body></body></html>', { pretendToBeVisual: true });
const { document } = dom.window;
globalThis.window = dom.window;

let client;
window.__ModuleLoader__ = {
  load: ({ factory }) => {
    client = factory((spec) => {
      if (['react', 'react/jsx-runtime', 'react-dom', 'zod'].includes(spec)) return require(spec);
      if (spec === '@deepseek-ai/dsh-client-ui-primitives' || spec === '@deepseek-ai/dsh-client-ui-primitives/client') return {};
      if (spec === '@deepseek-ai/dsh-client-store') return { useSnapshot: () => ({}) };
      throw new Error(`module table miss: ${spec}`);
    });
  },
};
await import('../lib/client.js');
const {
  ACTIVITY_ATTRIBUTE, ACTIVITY_COUNT_ATTRIBUTE, activitySetting, applyActivity,
  TOGGLE_BADGE_ATTRIBUTE, TOGGLE_COUNT_ATTRIBUTE,
  runningWorkspaceCounts, runningWorkspaceKeys, watchWorkspaceActivity,
} = client;
assert.equal(ACTIVITY_ATTRIBUTE, 'data-sbp-running');
assert.equal(ACTIVITY_COUNT_ATTRIBUTE, 'data-sbp-running-count');
assert.equal(TOGGLE_BADGE_ATTRIBUTE, 'data-sbp-toggle-badge');
assert.equal(TOGGLE_COUNT_ATTRIBUTE, 'data-sbp-toggle-count');

const previewCss = readFileSync(new URL('../src/client/sidebar/preview.css', import.meta.url), 'utf8');
assert.doesNotMatch(previewCss, /dsw-icon-/, 'hover icon swap must not hardcode a host icon name');
assert.doesNotMatch(previewCss, /data-sbp-hover-opener/, 'rail hover icon swap is owned by the host, not the preview stylesheet');
assert.doesNotMatch(previewCss, /span\[aria-hidden='true'\] \+ svg/, 'the plugin no longer overrides the host toggle icon swap');
assert.doesNotMatch(previewCss, /role=['"]tooltip['"]/, 'tooltip suppression is owned by one JS path, not CSS selectors');

const css = readFileSync(new URL('../src/client/sidebar/activity.css', import.meta.url), 'utf8');
const style = document.createElement('style');
style.textContent = css;
document.head.append(style);
const rules = [...style.sheet.cssRules];
const rowSelector = `[${ACTIVITY_ATTRIBUTE}]`;
const countSelector = `[${ACTIVITY_ATTRIBUTE}]:not([data-sbp-running-count='1'])`;
const padding = rules.find((rule) => rule.selectorText === rowSelector);
assert.equal(padding.style.getPropertyValue('position'), 'relative');
assert.equal(padding.style.getPropertyValue('padding-inline-end'), '24px', 'a running row reserves room for its marker beside row actions');
const widePadding = rules.find((rule) => rule.selectorText === countSelector);
assert.equal(widePadding.style.getPropertyValue('padding-inline-end'), '34px', 'a count pill reserves more room than a dot');
const dot = rules.find((rule) => rule.selectorText === `${rowSelector}::after`);
assert.equal(dot.style.getPropertyValue('width'), '6px');
assert.equal(dot.style.getPropertyValue('height'), '6px');
assert.equal(dot.style.getPropertyValue('background'), 'var(--dsw-alias-state-business-primary)');
assert.equal(dot.style.getPropertyValue('border-radius'), '50%');
assert.equal(dot.style.getPropertyValue('corner-shape'), 'round');
assert.match(dot.style.getPropertyValue('animation'), /\b2\.4s\b.*\binfinite\b/);
const pill = rules.find((rule) => rule.selectorText === `${countSelector}::after`);
assert.equal(pill.style.getPropertyValue('content'), 'attr(data-sbp-running-count)');
assert.equal(pill.style.getPropertyValue('min-width'), '18px');
assert.equal(pill.style.getPropertyValue('height'), '15px');
assert.equal(pill.style.getPropertyValue('border-radius'), '999px');
assert.equal(pill.style.getPropertyValue('corner-shape'), 'round');
assert.equal(pill.style.getPropertyValue('font-size'), '10px');

function assertNoHoverHide(list) {
  for (const rule of list) {
    if (rule.cssRules !== undefined) {
      assertNoHoverHide(rule.cssRules);
      continue;
    }
    if (!rule.selectorText || !rule.style) continue;
    if (rule.selectorText.includes(':hover') && rule.style.getPropertyValue('visibility') === 'hidden') {
      assert.fail(`running marker must stay visible on hover: ${rule.selectorText}`);
    }
  }
}
assertNoHoverHide(rules);
const hoverFade = rules.find((rule) => rule.selectorText === `${rowSelector}:hover::after`);
assert.equal(hoverFade?.style.getPropertyValue('opacity'), '0', 'hover fades the running marker for row actions');
assert.equal(hoverFade?.style.getPropertyValue('animation'), 'none', 'hover stops opacity keyframes so the fade wins');
const menu = rules.find((rule) => rule.selectorText === `${rowSelector}:has([aria-expanded='true'])::after`);
assert.equal(menu.style.getPropertyValue('visibility'), 'hidden');
const reducedMotion = rules.find((rule) => rule.conditionText === '(prefers-reduced-motion: reduce)').cssRules[0];
assert.ok(reducedMotion.selectorText.split(',').map((selector) => selector.trim()).includes(dot.selectorText));
assert.equal(reducedMotion.style.getPropertyValue('animation'), 'none');
const badgeSelector = "[data-sidebar-collapsed]:not([data-sidebar-drawer]) [data-sidebar-toggle][data-sbp-toggle-badge]::after";
const badgePillSelector = "[data-sidebar-collapsed]:not([data-sidebar-drawer]) [data-sidebar-toggle][data-sbp-toggle-badge]:not([data-sbp-toggle-count='1'])::after";
const badge = rules.find((rule) => rule.selectorText === badgeSelector);
assert.equal(badge.style.getPropertyValue('position'), 'absolute');
assert.equal(badge.style.getPropertyValue('bottom'), '2px');
assert.equal(badge.style.getPropertyValue('width'), '');
assert.equal(badge.style.getPropertyValue('min-width'), '6px');
assert.equal(badge.style.getPropertyValue('height'), '6px');
assert.equal(badge.style.getPropertyValue('border-radius'), '999px');
assert.equal(badge.style.getPropertyValue('corner-shape'), 'round');
assert.equal(badge.style.getPropertyValue('background'), 'var(--dsw-alias-state-business-primary)');
assert.equal(badge.style.getPropertyValue('pointer-events'), 'none');
const badgePill = rules.find((rule) => rule.selectorText === badgePillSelector);
assert.equal(badgePill.style.getPropertyValue('content'), 'attr(data-sbp-toggle-count)');
assert.equal(badgePill.style.getPropertyValue('min-width'), '18px');
assert.equal(badgePill.style.getPropertyValue('height'), '15px');
assert.equal(badgePill.style.getPropertyValue('font-size'), '10px');
const badgeReducedMotion = rules.find((rule) => rule.conditionText === '(prefers-reduced-motion: reduce)').cssRules[0];
assert.match(badgeReducedMotion.selectorText, /\[data-sbp-toggle-badge\]/);
assert.equal(badgeReducedMotion.style.getPropertyValue('animation'), 'none');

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

const formSetting = snapshotStore({ status: 'ready', value: {} });
const effectiveSetting = activitySetting(formSetting);
const changes = [];
const stopSetting = effectiveSetting.subscribe(() => changes.push(effectiveSetting.getSnapshot()));
assert.equal(effectiveSetting.getSnapshot(), true, 'missing preference defaults on');
formSetting.push({ status: 'ready', value: { workspaceActivity: false } });
formSetting.push({ status: 'ready', value: { workspaceActivity: true } });
formSetting.push({ status: 'ready', value: {} });
assert.deepEqual(changes, [false, true, true]);
stopSetting();
assert.equal(formSetting.listenerCount, 0);

function sessionsWith(running = [], catalog = {}) {
  const ids = ['s-running', 's-second', 's-idle', 's-loose'];
  return {
    ids,
    byId: Object.fromEntries([...ids, 's-sub', 's-sub-2'].map((id) => [id, { running: running.includes(id) }])),
    projectionsBySession: Object.fromEntries(Object.entries(catalog).map(([id, children]) => [id, {
      values: { subagentCatalog: children.map((child) => ({ id: child })) },
    }])),
  };
}

const workspaceItems = [
  { workspaceId: 'ws-running', sessionIds: ['s-running', 's-second'] },
  { workspaceId: 'ws-idle', sessionIds: ['s-idle'] },
];

assert.deepEqual([...runningWorkspaceCounts({ items: workspaceItems }, sessionsWith(['s-running', 's-second']), new Map())], [['ws-running', 2]], 'two running sessions produce a count');
assert.deepEqual([...runningWorkspaceKeys({ items: workspaceItems }, sessionsWith(['s-running', 's-second']), new Map())], ['ws-running']);
assert.deepEqual(
  [...runningWorkspaceCounts({ items: workspaceItems }, sessionsWith(['s-running', 's-sub', 's-sub-2'], { 's-running': ['s-sub', 's-sub-2'] }), new Map())],
  [['ws-running', 3]],
  'running subagents add to their parent workspace count',
);
assert.deepEqual(
  [...runningWorkspaceCounts({ items: workspaceItems }, sessionsWith([], { 's-idle': ['s-sub'] }), new Map([['s-sub', { running: true }]]))],
  [['ws-idle', 1]],
  'live status drives a running subagent count',
);

const workspaces = snapshotStore({ items: workspaceItems });
const sessions = snapshotStore(sessionsWith());
const statuses = snapshotStore(new Map());
const enabled = snapshotStore(true);
const description = snapshotStore('有会话正在运行');
const countDescription = snapshotStore('有 {count} 个会话或子代理正在运行');
const sidebarMarkup = [
  '<aside><button data-sidebar-toggle></button><div data-sidebar-list-area>',
  '<div data-row-key="workspace:ws-running" aria-expanded="false" aria-label="项目" aria-describedby="host-description">项目</div>',
  '<div data-row-key="workspace:ws-idle">笔记</div>',
  '<div data-row-key="workspace:">未分组</div>',
  '</div></aside>',
].join('');

const descriptionSelector = '[data-sbp-activity-description]';
const row = () => document.querySelector('[data-sidebar-list-area] [data-row-key="workspace:ws-running"]');
const toggle = () => document.querySelector('button[data-sidebar-toggle]');
const marked = () => [...document.querySelectorAll(`[${ACTIVITY_ATTRIBUTE}]`)].map((el) => el.dataset.rowKey);
const counts = () => [...document.querySelectorAll(`[${ACTIVITY_ATTRIBUTE}]`)].map((el) => el.getAttribute(ACTIVITY_COUNT_ATTRIBUTE));
const nextPaint = async () => {
  await Promise.resolve();
  await new Promise((resolve) => window.requestAnimationFrame(resolve));
};
const dispose = watchWorkspaceActivity(document, { workspaces, sessions, statuses }, { enabled, description, countDescription });
const stores = [workspaces, sessions, statuses, enabled, description, countDescription];
assert.deepEqual(stores.map((store) => store.listenerCount), [1, 1, 1, 1, 1, 1]);
assert.equal(document.querySelector('[data-sbp-toggle-badge]'), null, 'no toggle badge before a toggle exists');

sessions.push(sessionsWith(['s-running']));
document.body.insertAdjacentHTML('beforeend', sidebarMarkup);
await nextPaint();
assert.deepEqual(marked(), ['workspace:ws-running'], '侧边栏晚于插件挂载时仍会标记折叠行');
assert.deepEqual(counts(), ['1']);
assert.equal(toggle().getAttribute(TOGGLE_COUNT_ATTRIBUTE), '1', 'collapsed-sidebar badge total follows the running count');
assert.ok(toggle().hasAttribute(TOGGLE_BADGE_ATTRIBUTE));
const initialDescription = row().querySelector(descriptionSelector);
assert.ok(initialDescription?.id);
assert.equal(row().getAttribute('aria-label'), '项目');
assert.equal(row().getAttribute('aria-describedby'), `host-description ${initialDescription.id}`);
assert.equal(initialDescription.textContent, '有会话正在运行');

sessions.push(sessionsWith(['s-running', 's-second']));
await nextPaint();
assert.deepEqual(marked(), ['workspace:ws-running']);
assert.deepEqual(counts(), ['2'], 'multiple running sessions update the count attribute');
assert.equal(toggle().getAttribute(TOGGLE_COUNT_ATTRIBUTE), '2', 'badge total sums all running workspaces');
assert.equal(initialDescription.textContent, '有 2 个会话或子代理正在运行');

sessions.push(sessionsWith(['s-running', 's-sub'], { 's-running': ['s-sub'] }));
await nextPaint();
assert.deepEqual(counts(), ['2'], 'a running parent session plus a running subagent counts twice');

sessions.push(sessionsWith([], { 's-running': ['s-sub', 's-sub-2'] }));
statuses.push(new Map([['s-sub', { running: true }], ['s-sub-2', { running: true }]]));
await nextPaint();
assert.deepEqual(counts(), ['2'], 'live subagent statuses contribute to the count');
statuses.push(new Map());
await nextPaint();

sessions.push(sessionsWith(['s-running', 's-second']));
await nextPaint();
row().setAttribute('aria-expanded', 'true');
await nextPaint();
assert.deepEqual(marked(), [], 'expanded groups use their native session state');
assert.equal(row().hasAttribute(ACTIVITY_COUNT_ATTRIBUTE), false);
assert.equal(row().getAttribute('aria-describedby'), 'host-description');
row().setAttribute('aria-expanded', 'false');
await nextPaint();
assert.deepEqual(marked(), ['workspace:ws-running']);
const restoredDescription = row().querySelector(descriptionSelector);

description.push('A session is running');
countDescription.push('{count} sessions or subagents are running');
await nextPaint();
assert.equal(restoredDescription.textContent, '2 sessions or subagents are running');
restoredDescription.remove();
await nextPaint();
assert.equal(row().querySelector(descriptionSelector)?.textContent, '2 sessions or subagents are running');
assert.equal(row().querySelector(descriptionSelector)?.id, restoredDescription.id);

enabled.push(false);
await nextPaint();
assert.deepEqual(marked(), []);
assert.equal(toggle().hasAttribute(TOGGLE_BADGE_ATTRIBUTE), false, 'disabling workspace activity hides the toggle badge');
assert.equal(toggle().hasAttribute(TOGGLE_COUNT_ATTRIBUTE), false);
assert.equal(row().hasAttribute(ACTIVITY_COUNT_ATTRIBUTE), false);
assert.equal(row().getAttribute('aria-describedby'), 'host-description');
assert.equal(row().querySelector(descriptionSelector), null);
sessions.push(sessionsWith(['s-idle']));
enabled.push(true);
await nextPaint();
assert.deepEqual(marked(), ['workspace:ws-idle'], 'reenabling activity reads the current session state');
assert.deepEqual(counts(), ['1']);
assert.equal(toggle().getAttribute(TOGGLE_COUNT_ATTRIBUTE), '1', 'reenabling activity restores the toggle badge');
sessions.push(sessionsWith(['s-running']));
await nextPaint();
assert.deepEqual(marked(), ['workspace:ws-running']);
assert.deepEqual(counts(), ['1']);
assert.ok(row().querySelector(descriptionSelector));

sessions.push(sessionsWith(['s-running', 's-second']));
await nextPaint();
assert.deepEqual(marked(), ['workspace:ws-running'], '同组多个运行会话只标记一个工作区');
assert.deepEqual(counts(), ['2']);

sessions.push(sessionsWith(['s-sub'], { 's-running': ['s-sub'] }));
await nextPaint();
assert.deepEqual(marked(), ['workspace:ws-running'], '实时状态未知时沿用会话摘要');
assert.deepEqual(counts(), ['1']);
statuses.push(new Map([['s-sub', { running: false }]]));
await nextPaint();
assert.deepEqual(marked(), [], '实时停止状态覆盖摘要');

sessions.push(sessionsWith([], { 's-running': ['s-sub'] }));
statuses.push(new Map([['s-sub', { running: true }], ['s-idle', { running: true }]]));
await nextPaint();
assert.deepEqual(marked(), ['workspace:ws-running', 'workspace:ws-idle'], '实时子代理运行状态映射到父会话所属组');
assert.deepEqual(counts(), ['1', '1']);
statuses.push(new Map());
await nextPaint();
assert.deepEqual(marked(), []);

sessions.push(sessionsWith(['s-loose']));
await nextPaint();
assert.deepEqual(marked(), ['workspace:'], '未分组会话落到未分组行');
workspaces.push({ items: [{ workspaceId: 'ws-idle', sessionIds: ['s-idle', 's-loose'] }, workspaceItems[0]] });
await nextPaint();
assert.deepEqual(marked(), ['workspace:ws-idle'], '工作区归属变化会重算标记');

const rowMarkup = '<div data-row-key="workspace:ws-running" aria-describedby="host-description">项目</div>';
document.body.insertAdjacentHTML('beforeend', `<main>${rowMarkup}</main>`);
sessions.push(sessionsWith(['s-running']));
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
assert.equal(toggle().getAttribute(TOGGLE_COUNT_ATTRIBUTE), '1', 'replaced toggle receives the current badge count');

const target = row();
applyActivity(document.querySelector('[data-sidebar-list-area]'), new Map([['ws-running', 7]]), 'Running', '{count} running');
assert.equal(target.getAttribute(ACTIVITY_COUNT_ATTRIBUTE), '7');
assert.equal(target.querySelector(descriptionSelector).textContent, '7 running');
applyActivity(document.querySelector('[data-sidebar-list-area]'), new Map());
assert.equal(target.hasAttribute(ACTIVITY_ATTRIBUTE), false);
assert.equal(target.hasAttribute(ACTIVITY_COUNT_ATTRIBUTE), false);

description.push('This update is queued before disposal');
dispose();
await nextPaint();
assert.deepEqual(marked(), []);
assert.equal(toggle().hasAttribute(TOGGLE_BADGE_ATTRIBUTE), false, 'disposing the watcher clears the toggle badge');
assert.equal(toggle().hasAttribute(TOGGLE_COUNT_ATTRIBUTE), false);
assert.equal(document.querySelector(descriptionSelector), null);
assert.equal(row().getAttribute('aria-describedby'), 'host-description');
assert.deepEqual(stores.map((store) => store.listenerCount), [0, 0, 0, 0, 0, 0]);
window.close();
console.log('workspace activity: PASS');
