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
  Switch: ({ checked, onChange, label, disabled, describedBy }) => createElement('button', {
    type: 'button',
    role: 'switch',
    'aria-checked': checked ? 'true' : 'false',
    'aria-label': label,
    'aria-describedby': describedBy,
    disabled: disabled === true,
    onClick: () => { onChange(!checked); },
  }),
  Button: ({ children, variant, size, ...rest }) => createElement('button', { type: 'button', ...rest }, children),
  Tooltip: ({ children }) => children,
  IconInfoOutlineRegular: () => createElement('span', { 'aria-hidden': 'true' }),
});

const exported = await loadClientBundle({ root, primitives });

const registrations = [];
const ctx = {
  effect: (fn) => { fn(); return () => {}; },
  get: () => undefined,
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

const entry = registrations.find((candidate) => candidate.options?.name === 'conversation.input.model.options');
assert.ok(entry !== undefined, '菜单开关没有注册到 conversation.input.model.options');
assert.equal(typeof entry.component, 'function');

const table = {
  'toggle.label': '主动汇报',
  'toggle.infoLabel': '关于主动汇报',
  'toggle.description': '说明',
  'toggle.failed': '没保存上，请重试。',
  'toggle.loading': '正在加载配置…',
  'toggle.readOnly': '当前配置为只读。',
};
const t = (key) => table[key] ?? key;

const failures = [];
const container = document.createElement('div');
document.body.appendChild(container);
const viewRoot = createRoot(container);

function render(overrides = {}) {
  const props = {
    sessionId: 'session-1',
    useSession: (selector) => selector({ subagent: null }),
    useSessions: (selector) => selector({ byId: { 'session-1': { origin: 'startup' } } }),
    locked: false,
    dismiss: () => {},
    reportFailure: (message) => { failures.push(message); },
    form,
    t,
    ...overrides,
  };
  act(() => { viewRoot.render(createElement(entry.component, props)); });
}

function switchOf() {
  return container.querySelector('[role="switch"]') ?? undefined;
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
    console.log(`  ok   ${label}`);
  } catch (error) {
    console.error(`  FAIL ${label}: ${error.message}`);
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
  writes.length = 0;
  fences.length = 0;
  failures.length = 0;
  act(() => { for (const listener of listeners) listener(); });
}

await test('默认开启：没有按会话记录时开关是开的', () => {
  reset();
  render();
  assert.equal(switchOf().getAttribute('aria-checked'), 'true');
  assert.equal(switchOf().getAttribute('aria-label'), '主动汇报');
});

await test('点一下关掉：写入一条与默认值不同的记录', async () => {
  reset();
  render();
  click();
  await flush();
  assert.deepEqual(writes, [{ op: 'set', path: ['sessionOverrides', 'session-1'], value: false }]);
  assert.equal(switchOf().getAttribute('aria-checked'), 'false');
});

await test('再点一下打开：删掉那条记录，不留与默认值相同的值', async () => {
  reset({ defaultEnabled: true, sessionOverrides: { 'session-1': false } });
  render();
  assert.equal(switchOf().getAttribute('aria-checked'), 'false');
  click();
  await flush();
  assert.deepEqual(writes, [{ op: 'unset', path: ['sessionOverrides', 'session-1'] }]);
  assert.equal(switchOf().getAttribute('aria-checked'), 'true');
});

await test('默认关掉时：新会话是关的，点一下写入显式打开', async () => {
  reset({ defaultEnabled: false, sessionOverrides: {} });
  render();
  assert.equal(switchOf().getAttribute('aria-checked'), 'false');
  click();
  await flush();
  assert.deepEqual(configValue.sessionOverrides, { 'session-1': true });
  assert.equal(switchOf().getAttribute('aria-checked'), 'true');
});

await test('只改当前会话：别的会话的记录原样留着', async () => {
  reset({ defaultEnabled: true, sessionOverrides: { 'session-2': false } });
  render();
  click();
  await flush();
  assert.deepEqual(configValue.sessionOverrides, { 'session-2': false, 'session-1': false });
});

await test('会话继承值与全局默认不同时，切回全局默认仍需要显式记录', async () => {
  reset({ defaultEnabled: true, sessionOverrides: { 'session-1': false } });
  base = { sessionOverrides: { 'session-1': false } };
  render();
  click();
  await flush();
  assert.deepEqual(writes, [{ op: 'set', path: ['sessionOverrides', 'session-1'], value: true }]);
  assert.equal(switchOf().getAttribute('aria-checked'), 'true');
});

await test('同一客户端同时改两个会话，两条记录都保存', async () => {
  reset();
  const initialRevision = revision;
  render();
  click();
  render({ sessionId: 'session-2' });
  assert.equal(switchOf().disabled, false);
  click();
  await flush();
  assert.deepEqual(configValue.sessionOverrides, { 'session-1': false, 'session-2': false });
  assert.deepEqual(fences, [initialRevision, initialRevision + 1]);
  assert.deepEqual(failures, []);
});

await test('另一个客户端先落盘时按最新修订号写入，保留两个会话的选择', async () => {
  reset();
  render();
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
  render();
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
  render();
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
  render();
  click();
  await flush();
  assert.equal(switchOf().getAttribute('aria-checked'), 'true', '没存住就不该显示关');
  assert.deepEqual(failures, ['没保存上，请重试。']);
});

await test('加载时不显示开关值，就绪只读时显示真实值、提示和帮助入口', async () => {
  reset();
  loading = true;
  writable = false;
  render();
  act(() => { for (const listener of listeners) listener(); });
  assert.equal(switchOf(), undefined);
  assert.match(container.textContent, /正在加载配置/);
  assert.ok(container.querySelector('[aria-label="关于主动汇报"]'));

  loading = false;
  act(() => { for (const listener of listeners) listener(); });
  assert.equal(switchOf().getAttribute('aria-checked'), 'true');
  assert.equal(switchOf().disabled, true);
  assert.equal(document.getElementById(switchOf().getAttribute('aria-describedby')).textContent, '当前配置为只读。');
  click();
  await flush();
  assert.deepEqual(writes, []);
  assert.deepEqual(failures, []);
});

await test('点击后、队列实际写入前转为只读时，跳过请求且不报保存失败', async () => {
  reset();
  render();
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
  render();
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
  render();
  click();
  assert.equal(switchOf().disabled, true, '写入在途时应当禁用');
  await flush();
  assert.equal(switchOf().disabled, false, '写入落定后应当恢复');
});

await test('子代理会话不画这一行', () => {
  reset();
  render({ useSession: (selector) => selector({ subagent: { address: 'agent-1' } }) });
  assert.equal(switchOf(), undefined);
});

await test('会话列表里标成子代理的也不画', () => {
  reset();
  render({ useSessions: (selector) => selector({ byId: { 'session-1': { origin: 'subagent' } } }) });
  assert.equal(switchOf(), undefined);
});

await test('宿主没服务这份配置时整行不出现', () => {
  reset();
  configValue = undefined;
  render();
  assert.equal(switchOf(), undefined);
});

await test('锁住时开关不可点', () => {
  reset();
  render({ locked: true });
  assert.equal(switchOf().disabled, true);
});

act(() => { viewRoot.unmount(); });
container.remove();

console.log(`${passed}/${total} passed`);
