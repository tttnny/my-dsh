import assert from 'node:assert/strict';
import { syncedConfig } from './lib/client-bundle.mjs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { installDom, loadClientBundle, primitivesStub } from '../../../tools/lib/dom-harness.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

installDom(JSDOM);
const { createElement, act } = await import('react');
const { createRoot } = await import('react-dom/client');

const primitives = primitivesStub({
  Switch: ({ checked, onChange, label, disabled, describedBy, autoFocus, className }) => createElement('button', {
    type: 'button',
    role: 'switch',
    className,
    'aria-checked': checked ? 'true' : 'false',
    'aria-label': label,
    'aria-describedby': describedBy,
    'data-autofocus': autoFocus ? 'true' : undefined,
    disabled: disabled === true,
    onClick: () => { onChange(!checked); },
  }),
  Button: ({ children, variant, size, ...rest }) => createElement('button', { type: 'button', ...rest }, children),
  Tooltip: ({ children }) => children,
  IconChevronRightOutlineRegular: ({ className, size, ...rest }) => createElement('span', { className, 'data-chevron': 'true', ...rest }),
  IconContextInjectionOutlineRegular: ({ size }) => createElement('span', { 'data-context-icon': 'true', 'data-size': size }),
  DisclosureRow: ({ title, children, collapsedContent, open, onToggle, expandOnRowClick }) => createElement(
    'div',
    { 'data-disclosure': 'true', 'data-open': open ? 'true' : undefined },
    createElement(
      'div',
      { 'data-disclosure-header': 'true', onClick: expandOnRowClick ? onToggle : undefined },
      title,
      collapsedContent,
    ),
    open ? children : null,
  ),
  IconInfoOutlineRegular: () => createElement('span', { 'aria-hidden': 'true' }),
});

const exported = await loadClientBundle({ root, primitives });

const registrations = [];
let navigation;
const ctx = {
  effect: (fn) => { fn(); return () => {}; },
  get: (name) => name === 'pluginNavigation' ? navigation : undefined,
  inject: (_names, fn) => { fn(ctx); return () => {}; },
  slots: {
    inject: (_key, register) => { register(); return () => {}; },
    register: (options, component) => { registrations.push({ options, component }); return () => {}; },
  },
  configForms: {
    get: () => form,
    whileServed: (_namespaces, register) => register(new Set()),
  },
  locale: { register: () => () => {}, bind: () => (key) => key },
  uiConversation: { events: { register: () => () => {} } },
};

let configValue = { defaultEnabled: true, sessionOverrides: {} };
let base;
let revision = 0;
let accept = true;
let loading = false;
let writable = true;
let beforeWrite;
const writes = [];
const fences = [];
const failures = [];
const order = [];
const listeners = new Set();
const form = {
  getSnapshot: () => ({
    status: loading ? 'loading' : configValue === undefined ? 'unavailable' : 'ready',
    value: loading ? undefined : configValue,
    base,
    user: { sessionOverrides: configValue?.sessionOverrides },
    revision,
    writable,
  }),
  subscribe: (listener) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  mutate: async (ops, expectedRevision) => {
    writes.push(...ops);
    fences.push(expectedRevision);
    await Promise.resolve();
    beforeWrite?.();
    if (!accept || (expectedRevision !== undefined && expectedRevision !== revision)) return false;
    const sessionOverrides = { ...configValue.sessionOverrides };
    for (const { op, path: [field, session], value } of ops) {
      assert.equal(field, 'sessionOverrides');
      if (op === 'set') sessionOverrides[session] = value;
      else if (Object.hasOwn(base?.sessionOverrides ?? {}, session)) sessionOverrides[session] = base.sessionOverrides[session];
      else delete sessionOverrides[session];
    }
    configValue = { ...configValue, sessionOverrides };
    revision += 1;
    for (const listener of listeners) listener();
    return true;
  },
};

exported.apply(ctx, syncedConfig());

const summaryEntry = registrations.find((candidate) => candidate.options?.name === 'conversation.input.model.options');
const paneEntry = registrations.find((candidate) => candidate.options?.name === 'conversation.input.model.pane');
const nudgeRowView = registrations.find((candidate) => candidate.options?.name === 'conversation.chat.node' && candidate.options?.key === 'notify-user-nudge');
assert.ok(summaryEntry !== undefined, '菜单 summary 没有注册到 conversation.input.model.options');
assert.ok(paneEntry !== undefined, '菜单 pane 没有注册到 conversation.input.model.pane');
assert.ok(nudgeRowView !== undefined, '催报行渲染器没有注册到 conversation.chat.node');
assert.equal(typeof summaryEntry.component, 'function');
assert.equal(typeof paneEntry.component, 'function');
assert.equal(typeof nudgeRowView.component, 'function');
assert.equal(nudgeRowView.options.locale, 'notifyUser');
assert.equal(paneEntry.options.key, 'notify-user');
const summaryInjected = summaryEntry.options.inject();
const paneInjected = paneEntry.options.inject();

const table = {
  'toggle.label': '主动汇报',
  'toggle.description': '说明',
  'toggle.stateOn': '开启',
  'toggle.stateOff': '关闭',
  'toggle.stateLoading': '加载中…',
  'toggle.stateUnavailable': '不可用',
  'toggle.settings': '设置…',
  'toggle.settingsLabel': '打开主动汇报设置',
  'toggle.failed': '没保存上，请重试。',
  'toggle.loading': '正在加载配置…',
  'toggle.readOnly': '当前配置为只读。',
  'config.unavailable': '这份配置现在读不到。',
  'nudge.rowTitle': '汇报提醒',
  'nudge.summary': '已 {count} 次工具调用未汇报',
  'nudge.summaryGeneric': '模型已有一段时间没汇报',
  'nudge.manual': '已请求模型汇报',
};
const t = (key, params = {}) => {
  let text = table[key] ?? key;
  for (const [name, value] of Object.entries(params)) text = text.split('{' + name + '}').join(String(value));
  return text;
};

const container = document.createElement('div');
document.body.appendChild(container);
let viewRoot;
function mount(element) {
  if (viewRoot !== undefined) act(() => { viewRoot.unmount(); });
  container.replaceChildren();
  viewRoot = createRoot(container);
  act(() => { viewRoot.render(element); });
}

function renderSummary(overrides = {}) {
  const props = {
    sessionId: 'session-1',
    useSession: (selector) => selector({ subagent: null }),
    useSessions: (selector) => selector({ byId: { 'session-1': { origin: 'startup' } } }),
    locked: false,
    openPane: (pane) => { order.push(['openPane', pane]); },
    dismiss: () => {},
    reportFailure: (message) => { failures.push(message); },
    form,
    ...summaryInjected,
    t,
    ...overrides,
  };
  mount(createElement(summaryEntry.component, props));
}

function renderPane(overrides = {}) {
  const props = {
    sessionId: 'session-1',
    useSession: (selector) => selector({ subagent: null }),
    useSessions: (selector) => selector({ byId: { 'session-1': { origin: 'startup' } } }),
    locked: false,
    dismiss: () => { order.push(['dismiss']); },
    reportFailure: (message) => { failures.push(message); },
    form,
    ...paneInjected,
    t,
    ...overrides,
  };
  mount(createElement(paneEntry.component, props));
}

function switchOf() {
  return container.querySelector('[role="switch"]') ?? undefined;
}

function menuItemOf() {
  return container.querySelector('[role="menuitem"]') ?? undefined;
}

function settingsButton() {
  return container.querySelector('.dsh-notify-pane-settings') ?? undefined;
}

function click() {
  const element = switchOf();
  assert.ok(element !== undefined, '开关没画出来');
  act(() => { element.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true })); });
}

const flush = async () => { await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 0); }); }); };

let passed = 0;
let total = 0;
async function test(label, fn) {
  total += 1;
  try {
    await fn();
    passed += 1;
    console.log('  ok   ' + label);
  } catch (error) {
    console.error('  FAIL ' + label + ': ' + error.message);
    throw error;
  }
}

function reset(value = { defaultEnabled: true, sessionOverrides: {} }) {
  configValue = value;
  base = undefined;
  revision += 1;
  accept = true;
  loading = false;
  writable = true;
  beforeWrite = undefined;
  navigation = undefined;
  writes.length = 0;
  fences.length = 0;
  failures.length = 0;
  order.length = 0;
  act(() => { for (const listener of listeners) listener(); });
}

await test('summary：一个 menuitem，只显示标签、当前开启状态与 chevron，不再有内联开关/设置/说明按钮', () => {
  reset();
  renderSummary();
  const item = menuItemOf();
  assert.ok(item !== undefined, '缺 role=menuitem 的 summary');
  assert.equal(item.tagName, 'BUTTON');
  assert.equal(item.getAttribute('data-model-menu-pane'), 'notify-user');
  assert.equal(item.className, 'dsh-notify-toggle-summary');
  assert.equal(item.disabled, false);
  assert.equal(container.querySelector('.dsh-notify-toggle-summary-label')?.textContent, '主动汇报');
  assert.equal(container.querySelector('.dsh-notify-toggle-summary-state')?.textContent, '开启');
  assert.ok(container.querySelector('.dsh-notify-toggle-summary-chevron') !== null, '缺右箭头');
  assert.equal(switchOf(), undefined, 'summary 不画开关');
  assert.equal(container.querySelector('.dsh-notify-toggle-info'), null, '旧 info 按钮已去除');
  assert.equal(container.querySelector('[aria-label="关于主动汇报"]'), null, '旧 tooltip 入口已去除');
  assert.equal(container.querySelector('.dsh-notify-toggle-settings'), null, '设置入口移到 pane');
  assert.equal(container.querySelector('[aria-label="打开主动汇报设置"]'), null);
  assert.equal(container.textContent.includes('说明'), false, 'summary 不塞说明文字');
});

await test('summary：右侧状态跟随开启/关闭、加载态与不可用态', () => {
  reset({ defaultEnabled: false, sessionOverrides: {} });
  renderSummary();
  assert.equal(container.querySelector('.dsh-notify-toggle-summary-state')?.textContent, '关闭');
  assert.equal(container.querySelector('.dsh-notify-toggle-summary-state')?.hasAttribute('data-enabled'), false);
  reset({ defaultEnabled: false, sessionOverrides: { 'session-1': true } });
  renderSummary();
  assert.equal(container.querySelector('.dsh-notify-toggle-summary-state')?.textContent, '开启');
  assert.equal(container.querySelector('.dsh-notify-toggle-summary-state')?.hasAttribute('data-enabled'), true);
  reset();
  loading = true;
  renderSummary();
  assert.equal(container.querySelector('.dsh-notify-toggle-summary-state')?.textContent, '加载中…');
  assert.equal(container.querySelector('.dsh-notify-toggle-summary-state')?.hasAttribute('data-enabled'), false);
  assert.ok(menuItemOf() !== undefined, '加载态 summary 仍可点开 pane');
  reset();
  configValue = undefined;
  renderSummary();
  assert.equal(container.querySelector('.dsh-notify-toggle-summary-state')?.textContent, '不可用');
  assert.ok(menuItemOf() !== undefined);
});

await test('summary：点击只调用 openPane({key,title})，不写配置', async () => {
  reset();
  renderSummary();
  const item = menuItemOf();
  act(() => { item.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true })); });
  await flush();
  assert.deepEqual(order, [['openPane', { key: 'notify-user', title: '主动汇报' }]]);
  assert.deepEqual(writes, []);
  assert.deepEqual(failures, []);
});

await test('summary：locked 时禁用且不能打开 pane', () => {
  reset();
  renderSummary({ locked: true });
  const item = menuItemOf();
  assert.equal(item.disabled, true);
  act(() => { item.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true })); });
  assert.deepEqual(order, []);
});

await test('summary：订阅配置变化并更新当前状态', () => {
  reset({ defaultEnabled: true, sessionOverrides: {} });
  renderSummary();
  assert.equal(container.querySelector('.dsh-notify-toggle-summary-state')?.textContent, '开启');
  act(() => {
    configValue = { ...configValue, sessionOverrides: { 'session-1': false } };
    for (const listener of listeners) listener();
  });
  assert.equal(container.querySelector('.dsh-notify-toggle-summary-state')?.textContent, '关闭');
});

await test('summary 与 pane：子代理会话都不画（快照与列表两种证据）', () => {
  reset();
  renderSummary({ useSession: (selector) => selector({ subagent: { address: 'agent-1' } }) });
  assert.equal(menuItemOf(), undefined);
  renderPane({ useSession: (selector) => selector({ subagent: { address: 'agent-1' } }) });
  assert.equal(switchOf(), undefined);
  renderSummary({ useSessions: (selector) => selector({ byId: { 'session-1': { origin: 'subagent' } } }) });
  assert.equal(menuItemOf(), undefined);
  renderPane({ useSessions: (selector) => selector({ byId: { 'session-1': { origin: 'subagent' } } }) });
  assert.equal(switchOf(), undefined);
});

await test('summary 与 pane：side 会话不是子代理，仍显示', () => {
  reset();
  renderSummary({ useSessions: (selector) => selector({ byId: { 'session-1': { origin: 'side' } } }) });
  assert.ok(menuItemOf() !== undefined);
  renderPane({ useSessions: (selector) => selector({ byId: { 'session-1': { origin: 'side' } } }) });
  assert.ok(switchOf() !== undefined);
});

await test('pane：首行是 label + autoFocus 的 Switch，下方是说明文字', () => {
  reset();
  renderPane();
  const row = container.querySelector('.dsh-notify-pane-row');
  assert.ok(row !== undefined);
  assert.equal(row.querySelector('.dsh-notify-pane-label')?.textContent, '主动汇报');
  const toggle = switchOf();
  assert.equal(toggle.getAttribute('role'), 'switch');
  assert.equal(toggle.getAttribute('aria-label'), '主动汇报');
  assert.equal(toggle.getAttribute('aria-checked'), 'true');
  assert.equal(toggle.getAttribute('data-autofocus'), 'true');
  assert.ok(toggle.classList.contains('dsh-notify-pane-switch'));
  const description = container.querySelector('.dsh-notify-pane-description');
  assert.equal(description?.textContent, '说明');
  assert.ok(toggle.getAttribute('aria-describedby').split(' ').includes(description.id));
  assert.equal(settingsButton(), undefined, '无 pluginNavigation 时不画设置按钮');
});

await test('默认开启：没有按会话记录时开关是开的', () => {
  reset();
  renderPane();
  assert.equal(switchOf().getAttribute('aria-checked'), 'true');
  assert.equal(switchOf().getAttribute('aria-label'), '主动汇报');
});

await test('点一下关掉：写入一条与默认值不同的记录', async () => {
  reset();
  renderPane();
  click();
  await flush();
  assert.deepEqual(writes, [{ op: 'set', path: ['sessionOverrides', 'session-1'], value: false }]);
  assert.equal(switchOf().getAttribute('aria-checked'), 'false');
});

await test('再点一下打开：删掉那条记录，不留与默认值相同的值', async () => {
  reset({ defaultEnabled: true, sessionOverrides: { 'session-1': false } });
  renderPane();
  assert.equal(switchOf().getAttribute('aria-checked'), 'false');
  click();
  await flush();
  assert.deepEqual(writes, [{ op: 'unset', path: ['sessionOverrides', 'session-1'] }]);
  assert.equal(switchOf().getAttribute('aria-checked'), 'true');
});

await test('默认关掉时：新会话是关的，点一下写入显式打开', async () => {
  reset({ defaultEnabled: false, sessionOverrides: {} });
  renderPane();
  assert.equal(switchOf().getAttribute('aria-checked'), 'false');
  click();
  await flush();
  assert.deepEqual(configValue.sessionOverrides, { 'session-1': true });
  assert.equal(switchOf().getAttribute('aria-checked'), 'true');
});

await test('只改当前会话：别的会话的记录原样留着', async () => {
  reset({ defaultEnabled: true, sessionOverrides: { 'session-2': false } });
  renderPane();
  click();
  await flush();
  assert.deepEqual(configValue.sessionOverrides, { 'session-2': false, 'session-1': false });
});

await test('会话继承值与全局默认不同时，切回全局默认仍需要显式记录', async () => {
  reset({ defaultEnabled: true, sessionOverrides: { 'session-1': false } });
  base = { sessionOverrides: { 'session-1': false } };
  renderPane();
  click();
  await flush();
  assert.deepEqual(writes, [{ op: 'set', path: ['sessionOverrides', 'session-1'], value: true }]);
  assert.equal(switchOf().getAttribute('aria-checked'), 'true');
});

await test('同一客户端同时改两个会话，两条记录都保存', async () => {
  reset();
  const initialRevision = revision;
  renderPane();
  click();
  renderPane({ sessionId: 'session-2' });
  assert.equal(switchOf().disabled, false);
  click();
  await flush();
  assert.deepEqual(configValue.sessionOverrides, { 'session-1': false, 'session-2': false });
  assert.deepEqual(fences, [initialRevision, initialRevision + 1]);
  assert.deepEqual(failures, []);
});

await test('另一个客户端先落盘时按最新修订号写入，保留两个会话的选择', async () => {
  reset();
  renderPane();
  beforeWrite = () => {
    beforeWrite = undefined;
    configValue = { ...configValue, sessionOverrides: { 'session-2': false } };
    revision += 1;
  };
  click();
  await flush();
  assert.deepEqual(configValue.sessionOverrides, { 'session-2': false, 'session-1': false });
  assert.deepEqual(writes, [
    { op: 'set', path: ['sessionOverrides', 'session-1'], value: false },
    { op: 'set', path: ['sessionOverrides', 'session-1'], value: false },
  ]);
  assert.deepEqual(failures, []);
});

await test('默认值在写入期间变动时仍保存用户选中的开关值', async () => {
  reset({ defaultEnabled: true, sessionOverrides: { 'session-1': false } });
  renderPane();
  beforeWrite = () => {
    beforeWrite = undefined;
    configValue = { ...configValue, defaultEnabled: false };
    revision += 1;
  };
  click();
  await flush();
  assert.deepEqual(writes, [
    { op: 'unset', path: ['sessionOverrides', 'session-1'] },
    { op: 'set', path: ['sessionOverrides', 'session-1'], value: true },
  ]);
  assert.deepEqual(configValue, { defaultEnabled: false, sessionOverrides: { 'session-1': true } });
  assert.deepEqual(failures, []);
});

await test('另一个客户端改了同一会话的显式选择时保留宿主的值', async () => {
  reset();
  renderPane();
  beforeWrite = () => {
    beforeWrite = undefined;
    configValue = { ...configValue, sessionOverrides: { 'session-1': true } };
    revision += 1;
  };
  click();
  await flush();
  assert.deepEqual(configValue.sessionOverrides, { 'session-1': true });
  assert.equal(writes.length, 1);
  assert.equal(switchOf().getAttribute('aria-checked'), 'true');
  assert.deepEqual(failures, ['没保存上，请重试。']);
});

await test('宿主拒收：行退回宿主上的值，并报一次失败', async () => {
  reset();
  accept = false;
  renderPane();
  click();
  await flush();
  assert.equal(switchOf().getAttribute('aria-checked'), 'true', '没存住就不该显示关');
  assert.deepEqual(failures, ['没保存上，请重试。']);
});

await test('pane：加载时不显示假开关值，显示加载提示；就绪只读时显示真实值、禁用并给出只读提示', async () => {
  reset();
  loading = true;
  writable = false;
  renderPane();
  assert.equal(switchOf(), undefined);
  assert.match(container.textContent, /正在加载配置/);
  const loadingHint = container.querySelector('.dsh-notify-pane-hint');
  assert.equal(loadingHint?.getAttribute('role'), 'status');

  loading = false;
  act(() => { for (const listener of listeners) listener(); });
  assert.equal(switchOf().getAttribute('aria-checked'), 'true');
  assert.equal(switchOf().disabled, true);
  const hint = container.querySelector('.dsh-notify-pane-hint');
  assert.equal(hint.textContent, '当前配置为只读。');
  assert.ok(switchOf().getAttribute('aria-describedby').split(' ').includes(hint.id));
  click();
  await flush();
  assert.deepEqual(writes, []);
  assert.deepEqual(failures, []);
});

await test('pane：配置不可用时不画假开关，显示不可用提示与说明', () => {
  reset();
  configValue = undefined;
  renderPane();
  assert.equal(switchOf(), undefined);
  assert.equal(container.querySelector('.dsh-notify-pane-hint')?.textContent, '这份配置现在读不到。');
  assert.equal(container.querySelector('.dsh-notify-pane-description')?.textContent, '说明');
});

await test('点击后、队列实际写入前转为只读时，跳过请求且不报保存失败', async () => {
  reset();
  renderPane();
  click();
  writable = false;
  act(() => { for (const listener of listeners) listener(); });
  await flush();
  assert.deepEqual(writes, []);
  assert.deepEqual(failures, []);
  assert.equal(switchOf().getAttribute('aria-checked'), 'true');
});

await test('有权发出的请求失败且宿主随后只读时，仍报告失败且不重试写入', async () => {
  reset();
  renderPane();
  beforeWrite = () => {
    writable = false;
    revision += 1;
  };
  click();
  await flush();
  assert.equal(writes.length, 1);
  assert.deepEqual(failures, ['没保存上，请重试。']);
  assert.equal(switchOf().disabled, true);
});

await test('写入在途时开关不接受第二次点击', async () => {
  reset();
  renderPane();
  click();
  assert.equal(switchOf().disabled, true, '写入在途时应当禁用');
  await flush();
  assert.equal(switchOf().disabled, false, '写入落定后应当恢复');
});

await test('pane：锁住时开关不可点', () => {
  reset();
  renderPane({ locked: true });
  assert.equal(switchOf().disabled, true);
  click();
  assert.deepEqual(writes, []);
});

await test('pane：没有 pluginNavigation 服务时不渲染设置入口', () => {
  reset();
  navigation = undefined;
  renderPane();
  assert.equal(settingsButton(), undefined);
  assert.equal(container.querySelector('[aria-label="打开主动汇报设置"]'), null);
  assert.ok(switchOf() !== undefined, '设置入口缺席不影响开关');
});

await test('pane：设置入口点击先 dismiss 再 openBundle，且不修改开关', async () => {
  reset();
  const events = [];
  navigation = { openBundle: () => {} };
  renderPane({
    dismiss: () => { events.push('dismiss'); },
    openSettings: () => { events.push('openBundle:@lynn123411/dsh-notify-user'); return true; },
    hasSettingsEntry: () => true,
  });
  const button = settingsButton();
  assert.ok(button !== undefined, '有 pluginNavigation 时应当渲染设置入口');
  assert.equal(button.getAttribute('aria-label'), '打开主动汇报设置');
  assert.equal(button.textContent, '设置…');
  const row = container.querySelector('.dsh-notify-pane-row');
  const description = container.querySelector('.dsh-notify-pane-description');
  const actions = container.querySelector('.dsh-notify-pane-actions');
  const children = [...container.querySelector('.dsh-notify-pane').children];
  assert.ok(children.indexOf(row) < children.indexOf(description));
  assert.ok(children.indexOf(description) < children.indexOf(actions));
  act(() => { button.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true })); });
  await flush();
  assert.deepEqual(events, ['dismiss', 'openBundle:@lynn123411/dsh-notify-user']);
  assert.deepEqual(writes, []);
  assert.deepEqual(failures, []);
  assert.equal(switchOf().getAttribute('aria-checked'), 'true');
});

await test('pane：pluginNavigation 服务消失后设置入口随之消失', () => {
  reset();
  renderPane();
  assert.equal(settingsButton(), undefined);
  navigation = { openBundle: () => {} };
  renderPane({ hasSettingsEntry: () => true, openSettings: () => true });
  assert.ok(settingsButton() !== undefined);
  renderPane({ hasSettingsEntry: () => false });
  assert.equal(settingsButton(), undefined);
});

function renderNudgeRow(data, translate = t) {
  mount(createElement(nudgeRowView.component, { node: { data }, t: translate }));
}

await test('催报行：中文摘要显示次数，不再直接显示英文摘要', () => {
  reset();
  renderNudgeRow({ count: 3, manual: false, text: 'You have gone 3 tool calls without a notify_user update.' });
  assert.match(container.textContent ?? '', /汇报提醒/);
  assert.match(container.textContent ?? '', /已 3 次工具调用未汇报/);
  assert.doesNotMatch(container.textContent ?? '', /tool calls without a notify_user update/);
  assert.ok(container.querySelector('[data-context-icon="true"]') !== undefined, '催报行保留宿主同款上下文图标');
});

await test('催报行：点击展开显示模型上下文，手动与旧日志有兜底摘要', () => {
  reset();
  renderNudgeRow({ count: 3, manual: false, text: 'You have gone 3 tool calls without a notify_user update.' });
  assert.equal(container.querySelector('[data-disclosure]')?.getAttribute('data-open'), null);
  assert.equal(container.textContent?.includes('You have gone 3 tool calls'), false, '折叠时不显示模型上下文');
  act(() => { container.querySelector('[data-disclosure-header]').dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true })); });
  assert.equal(container.querySelector('[data-disclosure]')?.getAttribute('data-open'), 'true');
  assert.match(container.textContent ?? '', /You have gone 3 tool calls without a notify_user update\./);

  renderNudgeRow({ manual: true, text: 'The user asked for a progress update.' });
  assert.match(container.textContent ?? '', /已请求模型汇报/);
  renderNudgeRow({ text: 'You have gone 3 tool calls without a notify_user update.' });
  assert.match(container.textContent ?? '', /模型已有一段时间没汇报/);
});

await test('催报行：英文界面使用英文摘要', () => {
  reset();
  const enTable = {
    'nudge.rowTitle': 'Update reminder',
    'nudge.summary': '{count} tool calls without a notify_user update',
    'nudge.summaryGeneric': 'The model has not sent an update for a while',
    'nudge.manual': 'Asked the model for an update',
  };
  const tEn = (key, params = {}) => {
    let text = enTable[key] ?? key;
    for (const [name, value] of Object.entries(params)) text = text.split('{' + name + '}').join(String(value));
    return text;
  };
  renderNudgeRow({ count: 3, manual: false, text: 'You have gone 3 tool calls without a notify_user update.' }, tEn);
  assert.match(container.textContent ?? '', /Update reminder/);
  assert.match(container.textContent ?? '', /3 tool calls without a notify_user update/);
});

act(() => { viewRoot.unmount(); });
container.remove();

console.log(passed + '/' + total + ' passed');
