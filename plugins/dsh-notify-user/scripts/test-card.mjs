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
  Switch: ({ checked, onChange, label, disabled }) => createElement('button', {
    type: 'button',
    role: 'switch',
    'aria-checked': checked ? 'true' : 'false',
    'aria-label': label,
    disabled: disabled === true,
    onClick: () => { onChange(!checked); },
  }),
  Pill: ({ children, active, onClick }) => createElement('button', {
    type: 'button',
    'aria-pressed': active ? 'true' : 'false',
    onClick,
  }, children),
  Input: (props) => createElement('input', props),
  Tooltip: ({ children }) => children,
  IconInfoOutlineRegular: () => createElement('span', { 'aria-hidden': 'true' }),
  IconChevronDownOutlineRegular: ({ className }) => createElement('span', { className, 'data-chevron': 'true' }),
  TextShimmer: ({ children }) => createElement('span', null, children),
  MarkdownDelegateProvider: ({ children }) => createElement('div', null, children),
  MarkdownText: ({ text }) => createElement('span', { 'data-markdown': text }, text),
});

const exported = await loadClientBundle({ root, primitives });

const registrations = [];

let configValue = {
  nudgeAfter: 10,
  collapsible: true,
  summaryOnly: false,
  summaryRender: 'blue',
  bodyExpandedByDefault: false,
  showTime: false,
  cardPlacement: 'boundary',
  defaultEnabled: true,
  sessionOverrides: {},
};
const writes = [];
const bodySnapshots = [];
const listeners = new Set();
let configStatus = 'ready';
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
  getSnapshot: () => ({ status: configStatus, writable: configWritable, value: configStatus === 'ready' ? configValue : undefined, revision }),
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
      publish({ ...configValue, ...Object.fromEntries(ops.map(({ path, value }) => [path[0], value])) });
      return true;
    } finally {
      inFlight -= 1;
    }
  },
};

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
    register: () => () => {},
    bind: () => (key) => key,
  },
  uiConversation: { events: { register: () => () => {} } },
};

const synced = syncedConfig(field => field === 'cardPlacement' ? 'inline' : form.getSnapshot().value?.[field], form.subscribe);
exported.apply(ctx, synced);

const toolview = registrations.find((entry) => entry.options?.name === 'tool.call.toolview');
const configCard = registrations.find((entry) => entry.options?.name === 'plugins.bundle.config');
assert.ok(toolview !== undefined, '工具行兜底渲染没有注册');
assert.ok(configCard !== undefined, '配置卡没有注册');

const table = {
  'row.fallbackTitle': '更新',
  'markdown.copy': '复制',
  'markdown.copied': '已复制',
  'markdown.footnotes': '脚注',
  'row.failed': '汇报失败',
  'config.defaultEnabled.label': '默认开启',
  'config.threshold.ptc': 'PTC 催办阈值',
  'config.threshold.native': '非 PTC 催办阈值',
  'config.nudgeEnabled.ptc': 'PTC 催办提醒',
  'config.nudgeEnabled.native': '非 PTC 催办提醒',
  'config.threshold.unit': '次',
  'config.resetOnProse.label': '散文回复清零',
  'config.placement.label': '进度卡位置',
  'config.placement.boundary': '步骤组边界',
  'config.placement.inline': '跟随工具行',
  'config.reportMode.label': '汇报形态',
  'config.reportMode.structured': '结构化正文',
  'config.reportMode.summary': '只报摘要',
  'config.summaryRender.label': '摘要呈现',
  'config.summaryRender.card': '圆点卡片',
  'config.summaryRender.blue': '无点卡片',
  'config.summaryRender.prose': '纯文本',
  'config.bodyMode.label': '正文显示',
  'config.bodyMode.always': '始终展开',
  'config.bodyMode.collapsed': '默认收起',
  'config.bodyMode.expanded': '默认展开',
  'config.showTime.label': '显示时间',
  'config.write.failed': '没写进去，再改一次试试。',
  'config.unavailable': '这份配置现在读不到。',
  'toggle.loading': '正在加载配置…',
  'toggle.readOnly': '当前配置为只读。',
};
const t = (key) => table[key] ?? key;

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
  configValue = {
    nudgeAfter: 10,
    collapsible: true,
    summaryOnly: false,
    summaryRender: 'blue',
    bodyExpandedByDefault: false,
    showTime: false,
    cardPlacement: 'boundary',
    defaultEnabled: true,
    sessionOverrides: {},
    ...value,
  };
  writes.length = 0;
  bodySnapshots.length = 0;
  configStatus = 'ready';
  configWritable = true;
  setDelay = 0;
  maxInFlight = 0;
  revision = hostRevision = 1;
  rejectMutation = false;
  mutationGate = undefined;
  thresholdWrite = undefined;
}

function renderCard({ meta = { title: '标题', message: '正文' }, ...props } = {}) {
  const hooks = Object.fromEntries(Object.entries(toolview.options.inject().hooks).map(([name, ref]) => [
    `use${name[0].toUpperCase()}${name.slice(1)}`,
    selector => selector(useSyncExternalStore(ref.subscribe, ref.getSnapshot)),
  ]));
  mount(createElement(toolview.component, {
    phase: 'result',
    block: { time: 1000, meta },
    openFile: () => {},
    ...hooks,
    t,
    ...props,
  }));
}

function renderConfigCard() {
  mount(createElement(configCard.component, { form, t }));
}

const bodyText = () => container.querySelector('.dsh-notify-body')?.textContent ?? undefined;
const timeText = () => container.querySelector('.dsh-notify-time')?.textContent ?? undefined;
const hasChevron = () => container.querySelector('.dsh-notify-chevron') !== null;
const chevronInDot = () => container.querySelector('.dsh-notify-dot .dsh-notify-chevron') !== null;
const hasToggle = () => container.querySelector('.dsh-notify-toggle') !== null;
const switchOf = (label) => container.querySelector(`[role="switch"][aria-label="${label}"]`) ?? undefined;
const groupOf = (label) => container.querySelector(`[role="group"][aria-label="${label}"]`) ?? undefined;
const pillOf = (groupLabel, text) => {
  const group = groupOf(groupLabel);
  if (group === undefined) return undefined;
  return [...group.querySelectorAll('button')].find((button) => button.textContent === text) ?? undefined;
};
const click = (element) => {
  act(() => { element.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true })); });
};
const thresholdInput = (mode = 'native') => container.querySelector(`input[aria-label="${table[`config.threshold.${mode}`]}"]`);
const changeThreshold = (value) => act(() => {
  const input = thresholdInput();
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(input, value);
  input.dispatchEvent(new window.Event('input', { bubbles: true }));
});
const blurThreshold = () => act(() => {
  thresholdInput().dispatchEvent(new window.FocusEvent('focusout', { bubbles: true }));
});

const flush = async () => { await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 0); }); }); };

await test('配置卡：两种催办分别开关，旧零值各自恢复对应默认值', async () => {
  reset({ nudgeAfter: 0 });
  renderConfigCard();
  assert.equal(container.querySelector('input[type="number"]'), null);
  click(switchOf('非 PTC 催办提醒'));
  await flush();
  assert.equal(configValue.nudgeAfterNative, 20);
  assert.equal(thresholdInput().min, '1');
  assert.equal(thresholdInput('ptc'), null);
  click(switchOf('PTC 催办提醒'));
  await flush();
  assert.equal(configValue.nudgeAfterPtc, 15);
  click(switchOf('非 PTC 催办提醒'));
  await flush();
  assert.equal(configValue.nudgeAfterNative, 0);
  assert.equal(configValue.nudgeAfterPtc, 15);
  assert.equal(configValue.nudgeAfter, 0);
});

await test('配置卡：加载时没有假值，只读时显示两个实值且不写入', async () => {
  reset({ nudgeAfterPtc: 19 });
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
  click(switchOf('非 PTC 催办提醒'));
  await flush();
  assert.deepEqual(writes, []);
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

await test('配置卡：阈值被拒绝后保留输入，其他设置保存后仍可用原值重试', async () => {
  reset();
  thresholdWrite = () => false;
  renderConfigCard();
  changeThreshold('14');
  blurThreshold();
  await flush();
  assert.equal(configValue.nudgeAfterNative, undefined);
  assert.equal(thresholdInput().value, '14');
  assert.equal(container.querySelector('[role="status"]').textContent, table['config.write.failed']);

  click(switchOf('显示时间'));
  await flush();
  assert.equal(thresholdInput().value, '14');
  assert.equal(container.querySelector('[role="status"]').textContent, table['config.write.failed']);

  thresholdWrite = undefined;
  blurThreshold();
  await flush();
  assert.equal(configValue.nudgeAfterNative, 14);
  assert.equal(thresholdInput().value, '14');
  assert.equal(container.querySelector('[role="status"]'), null);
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
  assert.equal(container.querySelector('[role="status"]'), null);

  blurThreshold();
  await flush();
  assert.equal(thresholdInput().value, '17');
  assert.equal(container.querySelector('[role="status"]').textContent, table['config.write.failed']);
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
  click(switchOf('非 PTC 催办提醒'));
  await flush();
  assert.equal(configValue.nudgeAfterNative, 20);
  assert.equal(thresholdInput().value, '20');
});

await test('只报摘要：按无点卡片渲染成卡片头，但不画圆点', () => {
  reset({ summaryOnly: true });
  renderCard();
  assert.equal(bodyText(), undefined, '摘要模式不该画正文');
  assert.equal(hasChevron(), false, '摘要模式不该有折叠键');
  assert.equal(hasToggle(), false, '摘要模式不该有折叠按钮');
  assert.ok(container.querySelector('.dsh-notify-card') !== null, '无点卡片按卡片头渲染');
  assert.equal(container.querySelector('.dsh-notify-card')?.getAttribute('data-tone'), 'blue');
  assert.equal(container.querySelector('.dsh-notify-dot'), null, '无点卡片不该画圆点');
  assert.equal(timeText(), undefined, '时间默认关');
  assert.equal(container.querySelector('.dsh-notify-title')?.textContent, '标题');
});

await test('只报摘要 + 圆点卡片：画圆点与标题行，没有正文', () => {
  reset({ summaryOnly: true, summaryRender: 'card' });
  renderCard();
  assert.ok(container.querySelector('.dsh-notify-card') !== null, '圆点卡片画卡片');
  assert.equal(container.querySelector('.dsh-notify-card')?.getAttribute('data-tone'), 'card');
  assert.ok(container.querySelector('.dsh-notify-dot') !== null, '圆点卡片要画圆点');
  assert.equal(container.querySelector('.dsh-notify-title')?.textContent, '标题');
  assert.equal(bodyText(), undefined, '摘要模式不该画正文');
});

await test('只报摘要：历史卡片没有标题时取正文首行当摘要', () => {
  reset({ summaryOnly: true });
  renderCard({ meta: { message: '第一行\n第二行' } });
  assert.equal(container.querySelector('.dsh-notify-title')?.textContent, '第一行');
  assert.equal(bodyText(), undefined, '摘要模式不该画正文');
});

await test('只报摘要 + 纯文本：不画卡片，标题按普通段落渲染', () => {
  reset({ summaryOnly: true, summaryRender: 'prose' });
  renderCard();
  assert.ok(container.querySelector('.dsh-notify-card') === null, '纯文本模式不该画卡片');
  assert.ok(container.querySelector('.dsh-notify-dot') === null, '纯文本模式不该画圆点');
  assert.ok(container.querySelector('.dsh-notify-time') === null, '纯文本模式不该画时间');
  assert.equal(container.querySelector('.dsh-notify-prose')?.getAttribute('data-tone'), 'prose');
  assert.equal(hasChevron(), false, '纯文本模式不该有折叠键');
  assert.match(container.textContent, /标题/);
});

await test('正文默认收起：折叠键长在圆点里，点圆点展开正文', () => {
  reset({ bodyExpandedByDefault: false });
  renderCard();
  assert.equal(bodyText(), undefined, '收起时不该画正文');
  assert.equal(hasToggle(), true, '收起时应当有折叠按钮');
  assert.equal(chevronInDot(), true, '折叠键应当在圆点里');
  click(container.querySelector('.dsh-notify-toggle'));
  assert.equal(bodyText(), '正文');
});

await test('正文默认展开：正文直接出现，圆点标成打开（悬停时箭头朝上）', () => {
  reset({ bodyExpandedByDefault: true });
  renderCard();
  assert.equal(bodyText(), '正文');
  assert.equal(container.querySelector('.dsh-notify-dot')?.hasAttribute('data-open'), true);
  assert.equal(chevronInDot(), true, '折叠键仍在圆点里，悬停时才显示');
});

await test('始终展开：没有折叠按钮与折叠键，正文始终展开', () => {
  reset({ collapsible: false, bodyExpandedByDefault: false });
  renderCard();
  assert.equal(hasToggle(), false, '始终展开不该有折叠按钮');
  assert.equal(hasChevron(), false, '始终展开不该有折叠键');
  assert.equal(bodyText(), '正文');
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

await test('配置卡：显示时间默认关，点开关写入 showTime', async () => {
  reset();
  renderConfigCard();
  const toggle = switchOf('显示时间');
  assert.ok(toggle !== undefined, '缺显示时间开关');
  assert.equal(toggle.getAttribute('aria-checked'), 'false', '默认应当是关的');
  click(toggle);
  await flush();
  assert.deepEqual(writes, [['showTime', true]]);
});

await test('配置卡：只报摘要 + 圆点卡片时有显示时间这一行', () => {
  reset({ summaryOnly: true, summaryRender: 'card' });
  renderConfigCard();
  assert.ok(switchOf('显示时间') !== undefined, '圆点卡片带时间');
});

await test('配置卡：只报摘要 + 无点卡片时也有显示时间这一行', () => {
  reset({ summaryOnly: true });
  renderConfigCard();
  assert.ok(switchOf('显示时间') !== undefined, '无点卡片带时间');
});

await test('配置卡：只报摘要 + 纯文本时没有显示时间这一行', () => {
  reset({ summaryOnly: true, summaryRender: 'prose' });
  renderConfigCard();
  assert.equal(switchOf('显示时间') === undefined, true, '纯文本模式不该有这一行');
});

await test('配置卡：汇报形态两选一，正文显示三选一', () => {
  reset();
  renderConfigCard();
  assert.ok(pillOf('汇报形态', '结构化正文') !== undefined, '缺结构化正文');
  assert.ok(pillOf('汇报形态', '只报摘要') !== undefined, '缺只报摘要');
  assert.ok(pillOf('正文显示', '始终展开') !== undefined, '缺始终展开');
  assert.ok(pillOf('正文显示', '默认收起') !== undefined, '缺默认收起');
  assert.ok(pillOf('正文显示', '默认展开') !== undefined, '缺默认展开');
  assert.equal(pillOf('正文显示', '默认收起').getAttribute('aria-pressed'), 'true', '默认应当是收起');
});

await test('配置卡：切到只报摘要写入 summaryOnly，正文显示整行消失', async () => {
  reset();
  renderConfigCard();
  click(pillOf('汇报形态', '只报摘要'));
  await flush();
  assert.deepEqual(writes, [['summaryOnly', true]]);
  assert.equal(groupOf('正文显示'), undefined, '摘要模式不该再画正文显示');
});

await test('配置卡：只报摘要时出现圆点卡片/无点卡片/纯文本，切换写入 summaryRender', async () => {
  reset({ summaryOnly: true });
  renderConfigCard();
  assert.ok(pillOf('摘要呈现', '圆点卡片') !== undefined, '缺圆点卡片');
  assert.ok(pillOf('摘要呈现', '无点卡片') !== undefined, '缺无点卡片');
  assert.ok(pillOf('摘要呈现', '纯文本') !== undefined, '缺纯文本');
  assert.equal(pillOf('摘要呈现', '无点卡片').getAttribute('aria-pressed'), 'true', '默认应当是无点卡片');
  click(pillOf('摘要呈现', '纯文本'));
  await flush();
  assert.deepEqual(writes, [['summaryRender', 'prose']]);
  click(pillOf('摘要呈现', '圆点卡片'));
  await flush();
  assert.deepEqual(writes, [['summaryRender', 'prose'], ['summaryRender', 'card']]);
});

await test('配置卡：圆点卡片值显示为圆点卡片选中', () => {
  reset({ summaryOnly: true, summaryRender: 'card' });
  renderConfigCard();
  assert.equal(pillOf('摘要呈现', '圆点卡片').getAttribute('aria-pressed'), 'true');
});

await test('配置卡：结构化正文时没有摘要呈现', () => {
  reset();
  renderConfigCard();
  assert.equal(groupOf('摘要呈现'), undefined);
});

await test('配置卡：切到默认展开两个字段一起写', async () => {
  reset();
  renderConfigCard();
  click(pillOf('正文显示', '默认展开'));
  await flush();
  assert.deepEqual(writes, [{ ops: bodyOps(true, true), expectedRevision: 1 }]);
});

await test('配置卡：切到始终展开两个字段一起写', async () => {
  reset();
  renderConfigCard();
  click(pillOf('正文显示', '始终展开'));
  await flush();
  assert.deepEqual(writes, [{ ops: bodyOps(false, false), expectedRevision: 1 }]);
});

await test('配置卡：从始终展开切到默认展开时只发布一次配置', async () => {
  reset({ collapsible: false });
  renderConfigCard();
  click(pillOf('正文显示', '默认展开'));
  await flush();
  assert.deepEqual(bodySnapshots, [[true, true]]);
});

await test('配置卡：宿主拒绝正文显示变更时保留两个原值，也能重试同一选项', async () => {
  reset({ bodyExpandedByDefault: true });
  rejectMutation = true;
  renderConfigCard();
  click(pillOf('正文显示', '始终展开'));
  await flush();
  assert.deepEqual(writes, [{ ops: bodyOps(false, false), expectedRevision: 1 }]);
  assert.deepEqual(bodyFields(configValue), [true, true]);
  assert.deepEqual(bodySnapshots, []);
  assert.equal(pillOf('正文显示', '默认展开').getAttribute('aria-pressed'), 'true');
  assert.equal(container.querySelector('[role="status"]').textContent, table['config.write.failed']);

  rejectMutation = false;
  click(pillOf('正文显示', '始终展开'));
  await flush();
  assert.deepEqual(bodySnapshots, [[false, false]]);
  assert.equal(container.querySelector('[role="status"]'), null);
});

await test('配置卡：正文显示变更遇到修订号冲突时保留宿主两字段', async () => {
  reset({ bodyExpandedByDefault: true });
  hostRevision += 1;
  renderConfigCard();
  click(pillOf('正文显示', '始终展开'));
  await flush();
  assert.deepEqual(writes, [{ ops: bodyOps(false, false), expectedRevision: 1 }]);
  assert.deepEqual(bodyFields(configValue), [true, true]);
  assert.deepEqual(bodySnapshots, []);
  assert.equal(pillOf('正文显示', '默认展开').getAttribute('aria-pressed'), 'true');
  assert.equal(container.querySelector('[role="status"]').textContent, table['config.write.failed']);
});

await test('配置卡：快速点过三种正文显示，每次用新的修订号提交整组字段', async () => {
  reset();
  const resume = Promise.withResolvers();
  mutationGate = resume.promise;
  renderConfigCard();
  click(pillOf('正文显示', '默认展开'));
  click(pillOf('正文显示', '始终展开'));
  click(pillOf('正文显示', '默认收起'));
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
  assert.equal(pillOf('正文显示', '默认收起').getAttribute('aria-pressed'), 'true');
});

await test('配置卡：写入排成一条队列，不并行', async () => {
  reset();
  setDelay = 5;
  maxInFlight = 0;
  renderConfigCard();
  click(switchOf('默认开启'));
  click(pillOf('正文显示', '默认展开'));
  await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 80); }); });
  assert.equal(maxInFlight, 1, '写入不该并行');
});

await test('配置晚到：默认展开在配置就绪后生效', () => {
  reset({ bodyExpandedByDefault: true });
  configStatus = 'loading';
  renderCard();
  assert.equal(bodyText(), undefined, '加载中先按收起');
  configStatus = 'ready';
  act(() => { for (const listener of listeners) listener(); });
  assert.equal(bodyText(), '正文');
});

await test('失败的工具行显示原因，即便开启纯文本也不画成功卡', () => {
  reset({ summaryOnly: true, summaryRender: 'prose' });
  renderCard({ block: {
    time: 1000,
    isError: true,
    content: [],
    error: { name: 'ValidationError', code: 'INVALID_ARGUMENTS' },
    meta: { title: '未送出的标题' },
  } });
  assert.match(container.textContent, /汇报失败/);
  assert.match(container.textContent, /ValidationError: INVALID_ARGUMENTS/);
  assert.doesNotMatch(container.textContent, /未送出的标题/);
  assert.equal(container.querySelector('.dsh-notify-prose, .dsh-notify-card'), null);
});

act(() => { viewRoot.unmount(); });
container.remove();

console.log(`${passed}/${total} passed`);
