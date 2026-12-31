import assert from 'node:assert/strict';
import { syncedConfig } from './lib/client-bundle.mjs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { installDom, loadClientBundle, primitivesStub } from '../../../tools/lib/dom-harness.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

process.on('uncaughtException', (error) => { console.error(error); process.exit(1); });
process.on('unhandledRejection', (error) => { console.error(error); process.exit(1); });

installDom(JSDOM);
const { createElement, act, useSyncExternalStore } = await import('react');
const { createRoot } = await import('react-dom/client');

const primitives = primitivesStub({
  Button: ({ children, variant, size, ...rest }) => createElement('button', { type: 'button', 'data-variant': variant, ...rest }, children),
  Menu: ({ className, anchor, items, selectedId, open, onSelect, onClose, autoFocus, portal, minWidthFromAnchor }) => {
    assert.ok(autoFocus && portal && minWidthFromAnchor);
    return createElement('span', { className }, anchor, open && createElement('div', {
      role: 'menu',
      onKeyDown: event => { if (event.key === 'Escape') onClose(); },
    }, items.map(({ id, label }) => createElement('button', {
      key: id, type: 'button', role: 'menuitemradio', 'aria-checked': id === selectedId,
      onClick: () => onSelect(id),
    }, label))));
  },
  Switch: ({ checked, onChange, label, disabled }) => createElement('button', {
    type: 'button',
    role: 'switch',
    'aria-checked': checked ? 'true' : 'false',
    'aria-label': label,
    disabled: disabled === true,
    onClick: () => { onChange(!checked); },
  }),
  Input: (props) => createElement('input', props),
  Tooltip: ({ children }) => children,
  IconInfoOutlineRegular: () => createElement('span', { 'aria-hidden': 'true' }),
  IconChevronDownOutlineRegular: ({ className }) => createElement('span', { className, 'data-chevron': 'true' }),
  IconChevronUpOutlineRegular: ({ className }) => createElement('span', { className, 'data-chevron': 'up' }),
  DisclosureRow: ({
    icon, title, open, expandable, onToggle, running, expandOnRowClick,
    previewChevron = expandable, keepContentWhenOpen = false, collapsedContent,
    headerAccessory, children, className, rowClassName, titleClassName, chevronClassName,
  }) => {
    const rowExpands = expandable && expandOnRowClick;
    const leading = open && expandable
      ? createElement('span', { className: chevronClassName, 'data-chevron': 'up' })
      : previewChevron
        ? [createElement('span', { key: 'icon' }, icon), createElement('span', { key: 'chevron', className: chevronClassName, 'data-chevron': 'down' })]
        : icon;
    return createElement('div', { className, 'data-open': open || undefined, 'data-running': running || undefined, 'data-stub': 'disclosure-row' },
      createElement('div', { className: 'stub-disclosure-header' },
        createElement('div', {
          className: rowClassName,
          'data-disclosure-row': true,
          'data-expandable': rowExpands || undefined,
          role: rowExpands ? 'button' : undefined,
          tabIndex: rowExpands ? 0 : undefined,
          'aria-expanded': rowExpands ? open : undefined,
          onClick: rowExpands ? onToggle : undefined,
        },
        expandable && !rowExpands
          ? createElement('button', { type: 'button', 'aria-label': title, 'aria-expanded': open, onClick: onToggle }, leading)
          : createElement('span', null, leading),
        createElement('span', { className: titleClassName }, title),
        (keepContentWhenOpen || !open) && collapsedContent),
        headerAccessory),
      open ? children : null);
  },
  TextShimmer: ({ children }) => createElement('span', null, children),
  MarkdownDelegateProvider: ({ children }) => createElement('div', null, children),
  MarkdownText: ({ text }) => createElement('span', { 'data-markdown': text }, text),
});

const exported = await loadClientBundle({ root, primitives });

const registrations = [];

const DEFAULT_CONFIG = {
  nudgeAfterPtc: 10,
  nudgeAfterNative: 10,
  collapsible: true,
  summaryOnly: false,
  summaryRender: 'card',
  bodyExpandedByDefault: false,
  showTime: false,
  defaultEnabled: true,
  sessionOverrides: {},
};
let configValue = { ...DEFAULT_CONFIG };
const writes = [];
const bodySnapshots = [];
const listeners = new Set();
let configStatus = 'ready';
let configError;
let configWritable = true;
let setDelay = 0;
let inFlight = 0;
let maxInFlight = 0;
let revision = 0;
let hostRevision = 0;
let rejectMutation = false;
let mutationGate;
let thresholdWrite;
const bodyFields = ({ collapsible, bodyExpandedByDefault }) => [collapsible, bodyExpandedByDefault];
const bodyOps = (collapsible, bodyExpandedByDefault) => [
  { op: 'set', path: ['collapsible'], value: collapsible },
  { op: 'set', path: ['bodyExpandedByDefault'], value: bodyExpandedByDefault },
];
function publish(next) {
  configValue = next;
  revision = ++hostRevision;
  bodySnapshots.push(bodyFields(next));
  for (const listener of listeners) listener();
}
const form = {
  getSnapshot: () => ({ status: configStatus, error: configError, writable: configWritable, value: configStatus === 'ready' ? configValue : undefined, revision }),
  subscribe: (listener) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  set: async (field, value, expectedRevision) => {
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    try {
      if (setDelay > 0) await new Promise((resolve) => { setTimeout(resolve, setDelay); });
      writes.push([field, value]);
      if (field.startsWith('nudgeAfter') && thresholdWrite !== undefined && !(await thresholdWrite())) return false;
      if (expectedRevision !== undefined && expectedRevision !== hostRevision) return false;
      publish({ ...configValue, [field]: value });
      return true;
    } finally {
      inFlight -= 1;
    }
  },
  mutate: async (ops, expectedRevision = revision) => {
    if (ops.length === 1 && ops[0].path[0].startsWith('nudgeAfter')) {
      return form.set(ops[0].path[0], ops[0].value, expectedRevision);
    }
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    writes.push({ ops, expectedRevision });
    if (setDelay > 0) await new Promise((resolve) => { setTimeout(resolve, setDelay); });
    await mutationGate;
    try {
      if (rejectMutation || expectedRevision !== hostRevision) {
        revision = hostRevision;
        return false;
      }
      const next = { ...configValue };
      for (const { op, path, value } of ops) {
        if (op === 'set') {
          next[path[0]] = value;
        } else if (op === 'unset') {
          delete next[path[0]];
        }
      }
      publish(next);
      return true;
    } finally {
      inFlight -= 1;
    }
  },
};

let table;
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
  locale: {
    register: (_namespace, { zh }) => { table = zh; return () => {}; },
    bind: () => (key) => key,
  },
  uiConversation: { events: { register: () => () => {} } },
};

const synced = syncedConfig(field => form.getSnapshot().value?.[field], form.subscribe);
exported.apply(ctx, synced);

const nodeView = registrations.find((entry) => entry.options?.name === 'conversation.chat.node');
const configCard = registrations.find((entry) => entry.options?.name === 'plugins.bundle.config');
assert.ok(nodeView !== undefined, '对话节点渲染器没有注册');
assert.ok(configCard !== undefined, '配置卡没有注册');
assert.equal(registrations.some((entry) => entry.options?.name === 'tool.call.toolview'), false, '不再注册工具行渲染');

const t = (key, params = {}) => {
  let text = table[key] ?? key;
  for (const [name, value] of Object.entries(params)) text = text.split('{' + name + '}').join(String(value));
  return text;
};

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
    process.exit(1);
  }
}

const container = document.createElement('div');
document.body.appendChild(container);

let viewRoot;
function mount(element) {
  if (viewRoot !== undefined) act(() => { viewRoot.unmount(); });
  container.replaceChildren();
  viewRoot = createRoot(container);
  act(() => { viewRoot.render(element); });
}

function reset(value = {}) {
  configValue = { ...DEFAULT_CONFIG, ...value };
  writes.length = 0;
  bodySnapshots.length = 0;
  configStatus = 'ready';
  configError = undefined;
  configWritable = true;
  setDelay = 0;
  maxInFlight = 0;
  revision = hostRevision = 1;
  rejectMutation = false;
  mutationGate = undefined;
  thresholdWrite = undefined;
}

function nodeHooks() {
  return Object.fromEntries(Object.entries(nodeView.options.inject().hooks).map(([name, ref]) => [
    'use' + name[0].toUpperCase() + name.slice(1),
    selector => selector(useSyncExternalStore(ref.subscribe, ref.getSnapshot)),
  ]));
}

function renderCard({ data = {}, ...props } = {}) {
  mount(createElement(nodeView.component, {
    node: {
      data: {
        title: '标题',
        message: '正文',
        time: 1000,
        settled: true,
        ...data,
      },
    },
    openFile: () => {},
    ...nodeHooks(),
    t,
    ...props,
  }));
}

function renderConfigCard() {
  mount(createElement(configCard.component, {
    ...configCard.options.inject(),
    t,
  }));
}

const bodyText = () => container.querySelector('.dsh-notify-body')?.textContent ?? undefined;
const timeText = () => container.querySelector('.dsh-notify-time')?.textContent ?? undefined;
const hasChevron = () => container.querySelector('.dsh-notify-chevron') !== null;
const disclosureRow = () => container.querySelector('.dsh-notify-disclosure-row');
const hasToggle = () => container.querySelector('.dsh-notify-disclosure-row[data-expandable]') !== null;
const switchOf = (label) => container.querySelector('[role="switch"][aria-label="' + label + '"]') ?? undefined;
const triggerOf = label => [...container.querySelectorAll('.my-dsh-choice > button.my-dsh-menu[aria-haspopup="menu"][data-variant="outline"]')]
  .find(button => button.getAttribute('aria-label').startsWith(label + ' · '));
const optionOf = (label, text) => {
  const trigger = triggerOf(label);
  if (trigger.getAttribute('aria-expanded') === 'false') click(trigger);
  assert.equal(trigger.getAttribute('aria-expanded'), 'true');
  return [...trigger.parentElement.querySelectorAll('[role="menuitemradio"]')].find(item => item.textContent === text);
};
const choose = (label, text) => {
  click(optionOf(label, text));
  assert.equal(triggerOf(label).getAttribute('aria-expanded'), 'false');
};
const click = (element) => {
  act(() => { element.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true })); });
};
const thresholdInput = (mode = 'native') => container.querySelector('input[aria-label="' + table['config.threshold.' + mode] + '"]');
const changeThreshold = (value) => act(() => {
  const input = thresholdInput();
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, value);
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
});
const blurThreshold = () => act(() => {
  thresholdInput().dispatchEvent(new window.FocusEvent('focusout', { bubbles: true }));
});
const alertOf = () => container.querySelector('[role="alert"]') ?? undefined;
const preview = () => container.querySelector('.dsh-notify-config-preview') ?? undefined;
const previewCard = () => preview()?.querySelector('.dsh-notify-card') ?? null;
const previewProse = () => preview()?.querySelector('.dsh-notify-prose') ?? null;

const flush = async () => { await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 0); }); }); };

await test('配置卡：按提醒和显示分组，不再有汇报位置选择', async () => {
  reset();
  renderConfigCard();
  const groups = container.querySelectorAll('section');
  assert.equal(container.querySelectorAll('.my-dsh-config-group > .my-dsh-config-card').length, 2);
  assert.equal(groups.length, 2);
  assert.ok(groups[0].contains(thresholdInput()));
  assert.doesNotMatch(groups[0].textContent, /按会话覆盖|没有单独设置的会话/);
  assert.ok(groups[1].contains(triggerOf('汇报形态')));
  assert.ok(groups[1].contains(preview()));
  assert.equal(triggerOf('汇报位置'), undefined);
  assert.equal(container.querySelector('[role="textbox"][aria-label="汇报位置"]'), null);
});

await test('配置卡：两种催办分别开关，零值各自恢复默认值', async () => {
  reset({ nudgeAfterPtc: 0, nudgeAfterNative: 0 });
  renderConfigCard();
  assert.equal(container.querySelector('input[type="number"]'), null);
  click(switchOf('开启非 PTC 提醒'));
  await flush();
  assert.equal(configValue.nudgeAfterNative, 20);
  assert.equal(thresholdInput().min, '1');
  assert.equal(thresholdInput('ptc'), null);
  click(switchOf('开启 PTC 提醒'));
  await flush();
  assert.equal(configValue.nudgeAfterPtc, 15);
  click(switchOf('开启非 PTC 提醒'));
  await flush();
  assert.equal(configValue.nudgeAfterNative, 0);
  assert.equal(configValue.nudgeAfterPtc, 15);
});

await test('配置卡：加载时没有假值，只读时显示两个实值且不写入', async () => {
  reset({ nudgeAfterPtc: 19, nudgeAfterNative: 10 });
  configStatus = 'loading';
  configWritable = false;
  renderConfigCard();
  assert.equal(thresholdInput(), null);
  assert.match(container.textContent, /正在加载配置/);
  configStatus = 'ready';
  act(() => { for (const listener of listeners) listener(); });
  assert.match(container.textContent, /当前配置为只读/);
  assert.equal(thresholdInput().value, '10');
  assert.equal(thresholdInput('ptc').value, '19');
  assert.equal(thresholdInput().matches(':disabled'), true);
  assert.equal(triggerOf('汇报形态').matches(':disabled'), true);
  click(switchOf('开启非 PTC 提醒'));
  await flush();
  assert.deepEqual(writes, []);
});

await test('配置卡：schema 解码失败时显示具体原因，不再停在加载中', async () => {
  reset({ nudgeAfterPtc: 19, nudgeAfterNative: 10 });
  configStatus = 'error';
  configError = 'The settings schema could not be read: bad transform';
  renderConfigCard();
  assert.equal(thresholdInput(), null);
  const note = container.querySelector('[role="alert"]');
  assert.match(note?.textContent ?? '', /读取配置失败/);
  assert.match(note?.textContent ?? '', /bad transform/);
  assert.doesNotMatch(container.textContent, /正在加载配置/);
});

await test('配置卡：宿主更新其他字段时，保留阈值草稿，清空也不会关闭催办', async () => {
  reset();
  renderConfigCard();
  changeThreshold('14');
  act(() => { publish({ ...configValue, showTime: true }); });
  assert.equal(thresholdInput().value, '14');
  blurThreshold();
  await flush();
  assert.equal(configValue.nudgeAfterNative, 14);
  assert.equal(thresholdInput('ptc').value, '10');
  changeThreshold('');
  blurThreshold();
  await flush();
  assert.equal(configValue.nudgeAfterNative, 14);
  assert.equal(thresholdInput().value, '14');
});

await test('配置卡：无效间隔不写入，aria-invalid/aria-describedby 指向 role=alert', async () => {
  reset();
  renderConfigCard();
  assert.equal(thresholdInput().getAttribute('aria-invalid'), null);
  assert.equal(thresholdInput().getAttribute('aria-describedby'), null);
  for (const invalid of ['0', '101', '1.5']) {
    changeThreshold(invalid);
    blurThreshold();
    await flush();
    const alert = alertOf();
    assert.ok(alert !== undefined, '无效值应当出现 role=alert');
    assert.match(alert.textContent ?? '', /1.*100/);
    assert.equal(thresholdInput().getAttribute('aria-invalid'), 'true');
    assert.equal(thresholdInput().getAttribute('aria-describedby'), alert.id);
    assert.notEqual(alert.id, '');
    assert.equal(container.querySelector('.dsh-notify-config-error[role="status"]'), null, '错误不再用独立 role=status');
    assert.deepEqual(writes, []);
    changeThreshold('12');
    assert.equal(thresholdInput().getAttribute('aria-invalid'), null);
    assert.equal(thresholdInput().getAttribute('aria-describedby'), null);
    assert.equal(alertOf(), undefined);
  }
  blurThreshold();
  await flush();
  assert.equal(configValue.nudgeAfterNative, 12);
});

await test('配置卡：阈值被拒绝后保留输入，错误与输入关联，其他设置保存后仍可用原值重试', async () => {
  reset();
  thresholdWrite = () => false;
  renderConfigCard();
  changeThreshold('14');
  blurThreshold();
  await flush();
  assert.equal(configValue.nudgeAfterNative, 10, '被拒绝的写入不该改动宿主值');
  assert.equal(thresholdInput().value, '14');
  assert.equal(alertOf().textContent, table['config.write.failed']);
  assert.equal(thresholdInput().getAttribute('aria-describedby'), alertOf().id);
  assert.equal(thresholdInput().getAttribute('aria-invalid'), null);

  click(switchOf('显示时间'));
  await flush();
  assert.equal(thresholdInput().value, '14');
  assert.equal(alertOf().textContent, table['config.write.failed']);

  thresholdWrite = undefined;
  blurThreshold();
  await flush();
  assert.equal(configValue.nudgeAfterNative, 14);
  assert.equal(thresholdInput().value, '14');
  assert.equal(alertOf(), undefined);
  assert.equal(thresholdInput().getAttribute('aria-describedby'), null);
});

await test('配置卡：旧阈值写入落定时保留新草稿，并按最新宿主值保存', async () => {
  reset();
  const firstWrite = Promise.withResolvers();
  thresholdWrite = () => firstWrite.promise;
  renderConfigCard();
  changeThreshold('14');
  blurThreshold();
  blurThreshold();
  await flush();
  assert.equal(thresholdInput().value, '14');
  assert.deepEqual(writes, [['nudgeAfterNative', 14]]);

  changeThreshold('10');
  blurThreshold();
  firstWrite.resolve(true);
  await flush();
  assert.deepEqual(writes, [['nudgeAfterNative', 14], ['nudgeAfterNative', 10]]);
  assert.equal(configValue.nudgeAfterNative, 10);
  assert.equal(thresholdInput().value, '10');
});

await test('配置卡：旧阈值提交失败也不覆盖较新的编辑，离开页面不重试失败值', async () => {
  reset();
  const firstWrite = Promise.withResolvers();
  thresholdWrite = () => firstWrite.promise;
  renderConfigCard();
  changeThreshold('14');
  blurThreshold();
  await flush();
  changeThreshold('17');
  firstWrite.resolve(false);
  await flush();
  assert.equal(thresholdInput().value, '17');
  assert.equal(alertOf(), undefined);

  blurThreshold();
  await flush();
  assert.equal(thresholdInput().value, '17');
  assert.equal(alertOf().textContent, table['config.write.failed']);
  renderCard();
  await flush();
  assert.deepEqual(writes, [['nudgeAfterNative', 14], ['nudgeAfterNative', 17]]);
});

await test('配置卡：保存阈值期间宿主关闭催办时，旧提交不会重新打开催办', async () => {
  reset();
  const firstWrite = Promise.withResolvers();
  thresholdWrite = () => firstWrite.promise;
  renderConfigCard();
  changeThreshold('14');
  blurThreshold();
  await flush();
  act(() => { publish({ ...configValue, nudgeAfterNative: 0 }); });
  firstWrite.resolve(true);
  await flush();
  assert.equal(configValue.nudgeAfterNative, 0);
  assert.equal(thresholdInput(), null);

  thresholdWrite = undefined;
  click(switchOf('开启非 PTC 提醒'));
  await flush();
  assert.equal(configValue.nudgeAfterNative, 20);
  assert.equal(thresholdInput().value, '20');
});

await test('配置卡：阈值恢复默认写入 15 / 20，已是默认值时按钮禁用', async () => {
  reset({ nudgeAfterPtc: 7, nudgeAfterNative: 10 });
  renderConfigCard();
  const resetPtc = container.querySelector('button[aria-label="' + '将PTC 提醒间隔恢复默认（15）' + '"]');
  const resetNative = container.querySelector('button[aria-label="' + '将非 PTC 提醒间隔恢复默认（20）' + '"]');
  assert.ok(resetPtc !== undefined && resetNative !== undefined, '两条阈值都应带恢复默认按钮');
  assert.equal(resetPtc.textContent, '恢复默认（15）');
  assert.equal(resetNative.textContent, '恢复默认（20）');
  assert.equal(resetPtc.disabled, false);
  assert.equal(resetNative.disabled, false);
  click(resetPtc);
  await flush();
  assert.equal(configValue.nudgeAfterPtc, 15);
  assert.equal(configValue.nudgeAfterNative, 10);
  assert.equal(resetPtc.disabled, true);
  click(resetNative);
  await flush();
  assert.equal(configValue.nudgeAfterNative, 20);
  assert.equal(resetNative.disabled, true);
});

await test('配置卡：阈值恢复默认失败时保留原值并把错误关联到输入框', async () => {
  reset({ nudgeAfterPtc: 7 });
  thresholdWrite = () => false;
  renderConfigCard();
  const button = container.querySelector('.dsh-notify-config-field button:not([role="switch"])');
  click(button);
  await flush();
  assert.equal(configValue.nudgeAfterPtc, 7);
  assert.equal(thresholdInput('ptc').value, '7');
  assert.equal(alertOf().textContent, table['config.write.failed']);
  assert.equal(thresholdInput('ptc').getAttribute('aria-describedby'), alertOf().id);
});

await test('只报摘要 + 圆点卡片：画圆点与标题行，没有正文', () => {
  reset({ summaryOnly: true });
  renderCard({ data: { format: 'summary' } });
  assert.equal(bodyText(), undefined, '摘要模式不该画正文');
  assert.equal(hasChevron(), false, '摘要模式不该有折叠键');
  assert.equal(hasToggle(), false, '摘要模式不该有折叠按钮');
  assert.ok(container.querySelector('.dsh-notify-card') !== null, '圆点卡片画卡片');
  assert.equal(container.querySelector('.dsh-notify-card')?.getAttribute('data-tone'), 'card');
  assert.ok(container.querySelector('.dsh-notify-dot') !== null, '圆点卡片要画圆点');
  assert.equal(timeText(), undefined, '时间默认关');
  assert.equal(container.querySelector('.dsh-notify-title')?.textContent, '标题');
});

await test('旧 summaryRender blue 一次映射为圆点卡片', () => {
  reset({ summaryOnly: true, summaryRender: 'blue' });
  renderCard({ data: { format: 'summary' } });
  assert.ok(container.querySelector('.dsh-notify-card') !== null);
  assert.equal(container.querySelector('.dsh-notify-card')?.getAttribute('data-tone'), 'card');
  assert.ok(container.querySelector('.dsh-notify-dot') !== null, 'blue 映射后带圆点');
});

await test('只报摘要：历史卡片没有标题时取正文首行当摘要', () => {
  reset({ summaryOnly: false });
  renderCard({ data: { format: 'summary', title: undefined, message: '第一行\n第二行' } });
  assert.equal(container.querySelector('.dsh-notify-title')?.textContent, '第一行');
  assert.equal(bodyText(), undefined, '摘要模式不该画正文');
});

await test('空白标题回退正文首行，正文也为空白时用兜底文案', () => {
  reset({ summaryOnly: true });
  renderCard({ data: { title: '   ', message: '正文首行\n第二行' } });
  assert.equal(container.querySelector('.dsh-notify-title')?.textContent, '正文首行');
  renderCard({ data: { title: '   ', message: '   ' } });
  assert.equal(container.querySelector('.dsh-notify-title')?.textContent, '更新');
});

await test('只报摘要 + 纯文本：不画卡片，标题按普通段落渲染', () => {
  reset({ summaryOnly: false, summaryRender: 'prose' });
  renderCard({ data: { format: 'summary' } });
  assert.ok(container.querySelector('.dsh-notify-card') === null, '纯文本模式不该画卡片');
  assert.ok(container.querySelector('.dsh-notify-dot') === null, '纯文本模式不该画圆点');
  assert.ok(container.querySelector('.dsh-notify-time') === null, '纯文本模式不该画时间');
  assert.equal(container.querySelector('.dsh-notify-prose')?.getAttribute('data-tone'), 'prose');
  assert.equal(hasChevron(), false, '纯文本模式不该有折叠键');
  assert.match(container.textContent, /标题/);
});

await test('未落定的卡片 aria-busy=true 并有可读状态，落定后切换', () => {
  reset();
  renderCard({ data: { settled: false } });
  const card = container.querySelector('.dsh-notify-card');
  assert.equal(card.getAttribute('aria-busy'), 'true');
  assert.equal(card.getAttribute('data-state'), 'running');
  assert.equal(container.querySelector('.dsh-notify-sr-only[role="status"]')?.textContent, '正在汇报…');
  assert.equal(container.querySelector('.dsh-notify-title')?.textContent, '标题');

  renderCard({ data: { settled: true } });
  assert.equal(container.querySelector('.dsh-notify-card').getAttribute('aria-busy'), null);
  assert.equal(container.querySelector('.dsh-notify-card').getAttribute('data-state'), 'settled');
  assert.equal(container.querySelector('.dsh-notify-sr-only[role="status"]')?.textContent, '汇报已发送');
});

await test('纯文本未落定同样带 aria-busy 与可读状态', () => {
  reset({ summaryOnly: false, summaryRender: 'prose' });
  renderCard({ data: { format: 'summary', settled: false } });
  const prose = container.querySelector('.dsh-notify-prose');
  assert.equal(prose.getAttribute('aria-busy'), 'true');
  assert.equal(container.querySelector('.dsh-notify-sr-only[role="status"]')?.textContent, '正在汇报…');
});

await test('正文默认收起：DisclosureRow 折叠行点击后展开正文', () => {
  reset({ bodyExpandedByDefault: false });
  renderCard({ data: { format: 'structured' } });
  assert.equal(bodyText(), undefined, '收起时不该画正文');
  assert.equal(hasToggle(), true, '收起时应当有 DisclosureRow 折叠行');
  assert.equal(hasChevron(), true, '折叠行带折叠箭头');
  assert.equal(disclosureRow()?.getAttribute('aria-expanded'), 'false');
  click(disclosureRow());
  assert.equal(bodyText(), '正文');
  assert.equal(disclosureRow()?.getAttribute('aria-expanded'), 'true');
});

await test('正文默认展开：正文直接出现，DisclosureRow 标成打开并带向上箭头', () => {
  reset({ bodyExpandedByDefault: true });
  renderCard({ data: { format: 'structured' } });
  assert.equal(bodyText(), '正文');
  assert.equal(container.querySelector('.dsh-notify-disclosure')?.hasAttribute('data-open'), true);
  assert.equal(disclosureRow()?.getAttribute('aria-expanded'), 'true');
  assert.equal(hasChevron(), true);
});

await test('始终展开：没有折叠行与折叠键，正文始终展开', () => {
  reset({ collapsible: false, bodyExpandedByDefault: false });
  renderCard({ data: { format: 'structured' } });
  assert.equal(hasToggle(), false, '始终展开不该有可展开折叠行');
  assert.equal(hasChevron(), false, '始终展开不该有折叠键');
  assert.equal(bodyText(), '正文');
});

await test('历史卡 format 与全局 summaryOnly 解耦：切换只报摘要和纯文本配置不改写历史卡形态', () => {
  reset({ summaryOnly: true, summaryRender: 'prose', bodyExpandedByDefault: true });
  renderCard({ data: { format: 'structured', message: '结构化正文' } });
  assert.ok(container.querySelector('.dsh-notify-card') !== null, '结构化卡不被全局纯文本配置改成段落');
  assert.equal(container.querySelector('.dsh-notify-prose'), null);
  assert.equal(bodyText(), '结构化正文');
  reset({ summaryOnly: false, summaryRender: 'card', bodyExpandedByDefault: true });
  renderCard({ data: { format: 'summary', message: '摘要卡残留正文' } });
  assert.equal(bodyText(), undefined, '摘要卡即使带 message 也不渲染正文');
  assert.equal(hasToggle(), false, '摘要卡不提供正文折叠');
  assert.equal(container.querySelector('.dsh-notify-card')?.getAttribute('data-tone'), 'card');
});

await test('缺少 format 的旧卡片默认按 structured 处理并保留正文可见', () => {
  reset({ summaryOnly: true, bodyExpandedByDefault: false });
  renderCard({ data: { format: undefined, message: '旧正文' } });
  assert.equal(bodyText(), undefined, '默认收起时不画正文');
  assert.equal(hasToggle(), true, '旧卡仍可按正文折叠');
  click(disclosureRow());
  assert.equal(bodyText(), '旧正文');
});

await test('标题行时间默认不画，只剩圆点与标题', () => {
  reset();
  renderCard();
  assert.equal(timeText(), undefined, '默认不该画时间');
  assert.equal(container.querySelector('.dsh-notify-title').textContent, '标题');
});

await test('打开显示时间后画出 MM-DD HH:mm', () => {
  reset({ showTime: true });
  renderCard();
  assert.match(timeText() ?? '', /^\d{2}-\d{2} \d{2}:\d{2}$/, '应当画出格式化后的时间');
});

await test('配置卡：显示时间默认关，点开关写入 showTime，预览立即出现时间', async () => {
  reset();
  renderConfigCard();
  const toggle = switchOf('显示时间');
  assert.ok(toggle !== undefined, '缺显示时间开关');
  assert.equal(toggle.getAttribute('aria-checked'), 'false', '默认应当是关的');
  assert.equal(preview()?.querySelector('.dsh-notify-time'), null);
  click(toggle);
  assert.ok(preview()?.querySelector('.dsh-notify-time') !== null, '预览随开关即时出现时间');
  await flush();
  assert.deepEqual(writes, [['showTime', true]]);
});

await test('预览：用同一示例卡片，默认收起时没有正文、有点击展开键', () => {
  reset();
  renderConfigCard();
  const box = preview();
  assert.ok(box !== undefined, '汇报显示区应当有预览');
  assert.equal(box.getAttribute('role'), 'group');
  assert.equal(box.getAttribute('aria-label'), '预览');
  assert.ok(previewCard() !== null);
  assert.equal(box.querySelector('.dsh-notify-title')?.textContent, '检查发布说明链接');
  assert.equal(box.querySelector('.dsh-notify-body'), null, '默认收起不画正文');
  assert.ok(box.querySelector('.dsh-notify-disclosure-row[data-expandable]') !== null, '收起态有展开行');
  assert.equal(box.querySelector('.dsh-notify-dot') !== null, true);
  assert.match(box.querySelector('[aria-live="polite"]')?.textContent ?? '', /预览：标题和正文，默认收起/);
});

await test('预览：点开只在本地展开，不写入配置', () => {
  reset();
  renderConfigCard();
  assert.deepEqual(writes, []);
  click(preview().querySelector('.dsh-notify-disclosure-row'));
  assert.match(preview().querySelector('.dsh-notify-body')?.textContent ?? '', /已核对 3 个链接/);
  assert.deepEqual(writes, []);
});

await test('预览：正文显示三态即时变化', async () => {
  reset();
  renderConfigCard();
  choose('正文显示', '默认展开');
  assert.match(preview().querySelector('.dsh-notify-body')?.textContent ?? '', /已核对 3 个链接/, '默认展开即时出现正文');
  await flush();
  assert.deepEqual(writes, [{ ops: bodyOps(true, true), expectedRevision: 1 }]);
  choose('正文显示', '始终展开');
  await flush();
  assert.equal(preview().querySelector('.dsh-notify-disclosure-row[data-expandable]'), null, '始终展开没有折叠行');
  assert.match(preview().querySelector('.dsh-notify-body')?.textContent ?? '', /已核对 3 个链接/);
  choose('正文显示', '默认收起');
  await flush();
  assert.equal(preview().querySelector('.dsh-notify-body'), null);
});

await test('预览：切换只报摘要、摘要呈现、显示时间即时变化', async () => {
  reset();
  renderConfigCard();
  choose('汇报形态', '只报摘要');
  await flush();
  assert.equal(previewCard()?.getAttribute('data-tone'), 'card');
  assert.equal(preview().querySelector('.dsh-notify-body'), null);
  assert.ok(preview().querySelector('.dsh-notify-dot') !== null);
  assert.equal(triggerOf('摘要呈现').querySelector('span').textContent, '圆点卡片');
  assert.equal(optionOf('摘要呈现', '无点卡片'), undefined, '无点卡片档已删除');
  choose('摘要呈现', '纯文本');
  await flush();
  assert.ok(previewProse() !== null);
  assert.equal(previewCard(), null);
  assert.equal(preview().querySelector('.dsh-notify-time'), null);
  assert.equal(switchOf('显示时间'), undefined);
  choose('摘要呈现', '圆点卡片');
  await flush();
  assert.ok(previewCard() !== null);
  click(switchOf('显示时间'));
  await flush();
  assert.ok(preview().querySelector('.dsh-notify-time') !== null);
  assert.match(preview().querySelector('[aria-live="polite"]')?.textContent ?? '', /只报摘要，圆点卡片/);
});

await test('配置卡：转只读时关闭菜单，恢复可写后保持收起', () => {
  reset();
  renderConfigCard();
  click(triggerOf('汇报形态'));
  assert.equal(triggerOf('汇报形态').getAttribute('aria-expanded'), 'true');
  for (const writable of [false, true]) {
    configWritable = writable;
    act(() => { for (const listener of listeners) listener(); });
    assert.equal(triggerOf('汇报形态').disabled, !writable);
    assert.equal(triggerOf('汇报形态').getAttribute('aria-expanded'), 'false');
    assert.equal(container.querySelector('[role="menu"]'), null);
  }
});

await test('配置卡：取消菜单或选择当前值不写入', async () => {
  reset();
  renderConfigCard();
  const trigger = triggerOf('汇报形态');
  assert.equal(trigger.getAttribute('aria-label'), '汇报形态 · 标题和正文');
  click(trigger);
  const menu = trigger.parentElement.querySelector('[role="menu"]');
  act(() => { menu.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
  assert.equal(trigger.getAttribute('aria-expanded'), 'false');
  choose('汇报形态', '标题和正文');
  await flush();
  assert.deepEqual(writes, []);
});

await test('配置卡：汇报形态两选一，正文显示三选一', () => {
  reset();
  renderConfigCard();
  assert.ok(optionOf('汇报形态', '标题和正文') !== undefined, '缺标题和正文');
  assert.ok(optionOf('汇报形态', '只报摘要') !== undefined, '缺只报摘要');
  assert.ok(optionOf('正文显示', '始终展开') !== undefined, '缺始终展开');
  assert.ok(optionOf('正文显示', '默认收起') !== undefined, '缺默认收起');
  assert.ok(optionOf('正文显示', '默认展开') !== undefined, '缺默认展开');
  assert.equal(optionOf('正文显示', '默认收起').getAttribute('aria-checked'), 'true', '默认应当是收起');
});

await test('配置卡：切到只报摘要写入 summaryOnly，正文显示整行消失', async () => {
  reset();
  renderConfigCard();
  choose('汇报形态', '只报摘要');
  await flush();
  assert.deepEqual(writes, [['summaryOnly', true]]);
  assert.equal(triggerOf('正文显示'), undefined, '摘要模式不该再画正文显示');
});

await test('配置卡：只报摘要时只有圆点卡片/纯文本两项，切换写入 summaryRender', async () => {
  reset({ summaryOnly: true });
  renderConfigCard();
  assert.ok(optionOf('摘要呈现', '圆点卡片') !== undefined, '缺圆点卡片');
  assert.equal(optionOf('摘要呈现', '无点卡片'), undefined, '无点卡片已合并');
  assert.ok(optionOf('摘要呈现', '纯文本') !== undefined, '缺纯文本');
  assert.equal(optionOf('摘要呈现', '圆点卡片').getAttribute('aria-checked'), 'true', '默认应当是圆点卡片');
  choose('摘要呈现', '纯文本');
  await flush();
  assert.deepEqual(writes, [['summaryRender', 'prose']]);
  choose('摘要呈现', '圆点卡片');
  await flush();
  assert.deepEqual(writes, [['summaryRender', 'prose'], ['summaryRender', 'card']]);
});

await test('配置卡：旧 blue 值在摘要呈现里显示为圆点卡片', () => {
  reset({ summaryOnly: true, summaryRender: 'blue' });
  renderConfigCard();
  assert.equal(triggerOf('摘要呈现').querySelector('span').textContent, '圆点卡片');
  assert.equal(optionOf('摘要呈现', '圆点卡片').getAttribute('aria-checked'), 'true');
});

await test('配置卡：标题和正文时没有摘要呈现', () => {
  reset();
  renderConfigCard();
  assert.equal(triggerOf('摘要呈现'), undefined);
});

await test('配置卡：只报摘要 + 纯文本时没有显示时间这一行', () => {
  reset({ summaryOnly: true, summaryRender: 'prose' });
  renderConfigCard();
  assert.equal(switchOf('显示时间') === undefined, true, '纯文本模式不该有这一行');
});

await test('配置卡：只报摘要 + 圆点卡片时有显示时间这一行', () => {
  reset({ summaryOnly: true, summaryRender: 'card' });
  renderConfigCard();
  assert.ok(switchOf('显示时间') !== undefined, '圆点卡片带时间');
});

await test('配置卡：切到始终展开两个字段一起写', async () => {
  reset();
  renderConfigCard();
  choose('正文显示', '始终展开');
  await flush();
  assert.deepEqual(writes, [{ ops: bodyOps(false, false), expectedRevision: 1 }]);
});

await test('配置卡：从始终展开切到默认展开时只发布一次配置', async () => {
  reset({ collapsible: false });
  renderConfigCard();
  choose('正文显示', '默认展开');
  await flush();
  assert.deepEqual(bodySnapshots, [[true, true]]);
});

await test('配置卡：宿主拒绝正文显示变更时保留两个原值，也能重试同一选项', async () => {
  reset({ bodyExpandedByDefault: true });
  rejectMutation = true;
  renderConfigCard();
  choose('正文显示', '始终展开');
  await flush();
  assert.deepEqual(writes, [{ ops: bodyOps(false, false), expectedRevision: 1 }]);
  assert.deepEqual(bodyFields(configValue), [true, true]);
  assert.deepEqual(bodySnapshots, []);
  assert.equal(optionOf('正文显示', '默认展开').getAttribute('aria-checked'), 'true');
  assert.equal(alertOf().textContent, table['config.write.failed']);

  rejectMutation = false;
  choose('正文显示', '始终展开');
  await flush();
  assert.deepEqual(bodySnapshots, [[false, false]]);
  assert.equal(alertOf(), undefined);
});

await test('配置卡：正文显示变更遇到修订号冲突时保留宿主两字段', async () => {
  reset({ bodyExpandedByDefault: true });
  hostRevision += 1;
  renderConfigCard();
  choose('正文显示', '始终展开');
  await flush();
  assert.deepEqual(writes, [{ ops: bodyOps(false, false), expectedRevision: 1 }]);
  assert.deepEqual(bodyFields(configValue), [true, true]);
  assert.deepEqual(bodySnapshots, []);
  assert.equal(optionOf('正文显示', '默认展开').getAttribute('aria-checked'), 'true');
  assert.equal(alertOf().textContent, table['config.write.failed']);
});

await test('配置卡：快速点过三种正文显示，每次用新的修订号提交整组字段', async () => {
  reset();
  const resume = Promise.withResolvers();
  mutationGate = resume.promise;
  renderConfigCard();
  choose('正文显示', '默认展开');
  choose('正文显示', '始终展开');
  choose('正文显示', '默认收起');
  await flush();
  assert.deepEqual(writes, [{ ops: bodyOps(true, true), expectedRevision: 1 }]);
  assert.deepEqual(bodySnapshots, []);
  resume.resolve();
  await flush();
  assert.deepEqual(writes, [
    { ops: bodyOps(true, true), expectedRevision: 1 },
    { ops: bodyOps(false, false), expectedRevision: 2 },
    { ops: bodyOps(true, false), expectedRevision: 3 },
  ]);
  assert.deepEqual(bodySnapshots, [[true, true], [false, false], [true, false]]);
  assert.equal(maxInFlight, 1);
  assert.equal(optionOf('正文显示', '默认收起').getAttribute('aria-checked'), 'true');
});

await test('配置卡：写入排成一条队列，不并行', async () => {
  reset();
  setDelay = 5;
  maxInFlight = 0;
  renderConfigCard();
  click(switchOf('新会话默认开启'));
  choose('正文显示', '默认展开');
  await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 80); }); });
  assert.equal(maxInFlight, 1, '写入不该并行');
});

await test('配置卡：不展示会话列表，修改默认值保留单独设置', async () => {
  const overrides = { 'session-a': false, 'session-b': true };
  reset({ defaultEnabled: true, sessionOverrides: { ...overrides } });
  renderConfigCard();
  assert.doesNotMatch(container.textContent, /按会话覆盖|恢复继承|session-a|session-b/);
  click(switchOf('新会话默认开启'));
  await flush();
  assert.deepEqual(writes, [['defaultEnabled', false]]);
  assert.deepEqual(configValue.sessionOverrides, overrides);
});

await test('配置晚到：就绪后按最新 bodyExpandedByDefault 生效，摘要卡不受加载态影响', () => {
  reset({ bodyExpandedByDefault: false });
  configStatus = 'loading';
  renderCard({ data: { format: 'summary' } });
  assert.equal(bodyText(), undefined, '摘要格式卡在配置加载中也不画正文');
  configStatus = 'ready';
  act(() => { for (const listener of listeners) listener(); });
  renderCard({ data: { format: 'structured' } });
  assert.equal(bodyText(), undefined, '配置就绪且 bodyExpandedByDefault=false 时收起正文');
  configValue = { ...configValue, bodyExpandedByDefault: true };
  act(() => { for (const listener of listeners) listener(); });
  assert.equal(bodyText(), '正文');
});

await test('失败的汇报节点显示原因，即便开启纯文本也不画成功卡', () => {
  reset({ summaryOnly: true, summaryRender: 'prose' });
  renderCard({ data: {
    title: undefined,
    message: '',
    settled: true,
    failure: { detail: 'ValidationError: INVALID_ARGUMENTS' },
  } });
  assert.match(container.textContent, /汇报失败/);
  assert.match(container.textContent, /ValidationError: INVALID_ARGUMENTS/);
  assert.equal(container.querySelector('.dsh-notify-prose, .dsh-notify-card'), null);
});

act(() => { viewRoot.unmount(); });
container.remove();

console.log(passed + '/' + total + ' passed');
