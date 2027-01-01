import assert from 'node:assert/strict';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

import { installDom, loadClientBundle, primitivesStub } from '../../../tools/lib/dom-harness.mjs';
import { defaultPstackRoles } from '../src/pstack/roles.ts';

const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'));

const dom = installDom(JSDOM, { storage: true, raf: true });
const { createElement, act } = await import('react');
const { createRoot } = await import('react-dom/client');

const ENTRIES = [
  {
    id: '7fdfd285-55ac-4d3d-af7f-af08adb24769',
    status: 'applied',
    stage: 'apply',
    typeId: 3,
    matchedTypeId: 3,
    typeDescription: '执行任务并验证结果',
    taskText: 'Timeline: tree=tree-f9734f1c1e2a10e5; tasks=live. 运行测试。\n记录输出。',
    provider: 'magpie',
    model: 'deepseek/deepseek-flash',
    effort: 'high',
    at: Date.parse('2026-10-23T22:33:26+08:00'),
    latencyMs: 251,
    phaseTimingsMs: { apply: 0, preflight: 17, judge: 230, eligibility: 2, task: 2 },
    metrics: { judgeModel: 'decision-model-preview', optionCount: 3, subjectLength: 54 },
  },
  {
    status: 'kept',
    stage: 'preflight',
    typeId: null,
    matchedTypeId: 7,
    provider: 'a6api',
    model: 'kimi-k3',
    effort: 'medium',
    reason: 'unavailable-route',
    at: Date.parse('2026-10-23T22:30:04+08:00'),
    latencyMs: 249,
    phaseTimingsMs: { judge: 233, preflight: 16 },
    metrics: { judgeModel: 'decision-model-preview', optionCount: 4, subjectLength: 47 },
  },
  {
    typeId: null,
    provider: 'magpie',
    model: 'deepseek/deepseek-flash',
    effort: '',
    reason: 'unmatched',
    at: Date.parse('2026-10-23T22:27:04+08:00'),
    latencyMs: 229,
  },
  {
    status: 'skipped',
    stage: 'task',
    typeId: null,
    provider: '',
    model: '',
    effort: '',
    reason: 'explicit-route',
    at: Date.parse('2026-10-23T22:20:04+08:00'),
    latencyMs: 1,
    phaseTimingsMs: { eligibility: 1, task: 0 },
  },
  {
    typeId: 2,
    provider: 'a6api',
    model: 'kimi-k3',
    effort: 'high',
    at: Date.parse('2026-10-23T20:13:04+08:00'),
    latencyMs: 322,
  },
];

const clipboard = { text: null };
let clipboardWorks = true;

const primitives = primitivesStub({
  writeClipboard: async (text) => {
    clipboard.text = text;
    return clipboardWorks;
  },
  Modal: ({ open, onClose, closeLabel, title, description, children, footer }) => open
    ? createElement(
      'div',
      { role: 'dialog', 'data-title': title },
      createElement('button', { type: 'button', 'aria-label': closeLabel, onClick: onClose }, '×'),
      description === undefined ? null : createElement('p', null, description),
      children,
      footer === undefined ? null : createElement('div', { className: 'modal-footer' }, footer),
    )
    : null,
  Input: ({ className, ...rest }) => createElement('input', { ...rest, className }),
  IconChevronRightOutlineRegular: ({ className, ...rest }) => createElement('span', { className, 'aria-hidden': rest['aria-hidden'] }),
  IconCheckOutlineRegular: ({ className, ...rest }) => createElement('span', { className, 'aria-hidden': rest['aria-hidden'] }),
  IconChevronUpOutlineRegular: ({ size }) => createElement('span', { 'data-chevron': 'up', 'data-size': size }),
  IconChevronDownOutlineRegular: ({ size }) => createElement('span', { 'data-chevron': 'down', 'data-size': size }),
  Button: ({ children, variant, size, icon, ...attributes }) => createElement(
    'button',
    { type: 'button', ...attributes },
    children,
  ),
  Switch: ({ checked, onChange, label, disabled, className, autoFocus, describedBy }) => createElement('input', {
    type: 'checkbox',
    checked,
    disabled,
    className,
    autoFocus,
    ...(describedBy === undefined ? {} : { 'aria-describedby': describedBy }),
    'aria-label': label,
    onChange: (event) => onChange(event.target.checked),
  }),
  Tag: ({ children }) => createElement('span', null, children),
  CodeBlock: ({ code }) => createElement('pre', { 'data-code': code }, code),
  SegmentedTabs: ({ items, value, onChange, label }) => createElement(
    'div',
    { role: 'tablist', 'aria-label': label },
    items.map((item) => createElement(
      'button',
      { key: item.value, type: 'button', role: 'tab', 'aria-selected': item.value === value, onClick: () => onChange(item.value) },
      item.label,
    )),
  ),
  Menu: ({ anchor, open, items = [], footer = [], onSelect, search, portal, autoFocus, minWidthFromAnchor, selectedId }) => createElement(
    'div',
    { className: 'menu-stub' },
    anchor,
    open
      ? createElement(
        'div',
        {
          role: 'menu', 'data-host-menu-portal': String(portal === true), 'data-host-menu-autofocus': String(autoFocus === true),
          'data-host-menu-match-width': String(minWidthFromAnchor === true), 'data-host-menu-selection': selectedId,
        },
        search && createElement('input', {
          'aria-label': search.label,
          value: search.value,
          onChange: event => search.onChange(event.target.value),
        }),
        search?.clearLabel !== undefined && createElement('button', {
          type: 'button', 'aria-label': search.clearLabel, onClick: () => search.onChange(''),
        }),
        items.map((item) => item.type === 'label'
          ? createElement('div', { key: item.id, 'data-group-heading': '' }, item.text)
          : item.type === 'separator' ? createElement('hr', { key: item.id })
            : createElement('button', { key: item.id, type: 'button', role: 'menuitem', onClick: () => onSelect?.(item.id) }, item.label)),
        search && items.length === 0 && createElement('p', null, search.emptyMessage),
        footer.map((entry) => createElement('button', {
          key: entry.id, type: 'button', role: 'menuitem', 'data-menu-footer': '', onClick: () => onSelect?.(entry.id),
        }, entry.label)),
      )
      : null,
  ),
});

const exported = await loadClientBundle({ root, primitives });

let hostBase = {};
let hostUser = {
  logEnabled: true,
  takeoverMode: 'judge',
  forceRoute: true,
  endpointUrl: 'http://127.0.0.1:3425',
  judgeModel: 'bailian-decision/decision-model-preview',
  rows: [{ description: '机械修改', provider: 'magpie', model: 'deepseek/deepseek-flash', effort: 'low' }],
};
let hostRevision = 1;
let writeQueue = Promise.resolve();
let writeGeneration = 0;
let pendingRevision;
let pauseWrite;
let rejectLogWrite = false;
const writes = [];
const subscribers = new Set();
const hostSnapshot = () => ({
  status: 'ready', writable: true, revision: hostRevision,
  base: hostBase, user: hostUser,
  value: { ...hostBase, ...hostUser, sessionOverrides: { ...hostBase.sessionOverrides, ...hostUser.sessionOverrides } },
});
let snapshot = hostSnapshot();
function publishHost() {
  snapshot = hostSnapshot();
  for (const listener of subscribers) listener();
}
const hostForm = {
  getSnapshot: () => snapshot,
  subscribe: (listener) => {
    subscribers.add(listener);
    return () => subscribers.delete(listener);
  },
  mutate: (ops, expectedRevision) => {
    const generation = ++writeGeneration;
    const write = writeQueue.then(async () => {
      const revision = expectedRevision ?? pendingRevision ?? snapshot.revision;
      const pause = pauseWrite;
      pauseWrite = undefined;
      await pause;
      writes.push(ops);
      const accepted = revision === hostRevision && !(rejectLogWrite && ops.some(op => op.path[0] === 'logDetails'));
      if (accepted) {
        for (const op of ops) {
          const [field, id] = op.path;
          if (field === 'sessionOverrides') {
            const overrides = { ...hostUser.sessionOverrides };
            if (op.op === 'set') overrides[id] = op.value;
            else delete overrides[id];
            hostUser = { ...hostUser, sessionOverrides: overrides };
          } else if (op.op === 'set') hostUser = { ...hostUser, [field]: op.value };
        }
        hostRevision += 1;
      }
      if (generation === writeGeneration) {
        pendingRevision = undefined;
        publishHost();
      } else if (accepted) pendingRevision = hostRevision;
      return accepted;
    });
    writeQueue = write;
    return write;
  },
};

const registrations = [];
const openedBundles = [];
let pluginNavigation = { openBundle: (name) => { openedBundles.push(name); } };
const ctx = {
  effect: (fn) => { fn(); return () => {} },
  inject: (_names, fn) => { fn(ctx); return () => {} },
  get: (name) => name === 'pluginNavigation' ? pluginNavigation : undefined,
  slots: {
    inject: (_key, register) => { register(); return () => {} },
    register: (options, component) => { registrations.push({ options, component }); return () => {} },
  },
  configForms: {
    get: name => {
      assert.equal(name, 'dsh-subagent-judge-dispatch');
      return hostForm;
    },
    whileServed: (_namespaces, register) => register(new Set()),
  },
  remote: {
    models: { catalog: async () => ({ ok: true, value: { groups: [
      { id: 'magpie', name: 'Magpie', models: [
        { id: 'deepseek/deepseek-flash', name: 'DeepSeek', reasoning: { efforts: [{ id: 'low', name: 'Low' }, { id: 'default', name: 'Default' }] } },
        { id: 'plain', name: 'Plain model' },
      ] },
      { id: 'a6api', name: 'A6 API', models: [
        { id: 'kimi-k3', name: 'Kimi', reasoning: { efforts: [{ id: 'high', name: 'High' }] } },
        { id: 'proxy/flash', name: 'DeepSeek', reasoning: { efforts: [{ id: 'high', name: 'High' }] } },
      ] },
    ] } }) },
    credentials: {
      describe: async () => ({ ok: true, value: {} }),
      set: async () => ({ ok: true }),
      unset: async () => ({ ok: true }),
    },
  },
  locale: { register: () => () => {}, bind: () => (key) => key },
};
exported.apply(ctx);
const seat = registrations.find((entry) => entry.options.name === 'plugins.bundle.config');
assert.ok(seat !== undefined, '配置卡片没有注册');

const firstLog = Promise.withResolvers();
let logResponse = () => firstLog.promise;
let probeResponse = { ok: true, latencyMs: 7 };
globalThis.fetch = async (url) => {
  if (String(url).endsWith('/log')) return logResponse();
  if (String(url).endsWith('/probe')) return Response.json(probeResponse);
  return new Response(JSON.stringify({ ok: true }), { status: 200 });
};

const container = document.createElement('div');
document.body.appendChild(container);
const reactRoot = createRoot(container);
const Card = seat.component;
const { zh } = exported.__dictionaries;
const t = (key) => zh[key] ?? key;

const render = async () => {
  await act(async () => {
    reactRoot.render(createElement(Card, { t }));
  });
  await act(async () => { await new Promise((tick) => setTimeout(tick, 0)); });
};
await render();

const buttons = () => [...container.querySelectorAll('button')];
const buttonByText = (text) => buttons().find((node) => node.textContent?.trim() === text);
const buttonIn = (root, text) => [...(root?.querySelectorAll('button') ?? [])]
  .find((node) => node.textContent?.trim() === text);
const judgeSection = () => container.querySelector('[aria-labelledby="judge-connection-title"]');
const rowsSection = () => container.querySelector('[aria-labelledby="judge-rules-title"]');
const fixedSection = () => container.querySelector('section.dsh-judge-section[aria-labelledby="judge-fixed-model-title"]');
const defaultModeSection = () => container.querySelector('section.dsh-judge-section[aria-labelledby="judge-takeover-label"]');
const modeTab = (label) => [...container.querySelectorAll('[role="tab"]')].find((node) => node.textContent === label);
const logPanel = () => container.querySelector('.dsh-judge-log-panel');
const click = async (node) => {
  assert.ok(node !== undefined, '要点的那个控件应当在场');
  await act(async () => { node.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })); });
  await act(async () => { await new Promise((tick) => setTimeout(tick, 0)); });
};

async function selectTransfer(section, action) {
  const names = section === 'judge' ? judgeSection() : rowsSection();
  await click(buttonIn(names, zh[`transfer.${section}`]));
  await click(buttonIn(names, zh[`${section}.${action}`]));
}

const type = async (node, value) => {
  const proto = node instanceof dom.window.HTMLTextAreaElement
    ? dom.window.HTMLTextAreaElement.prototype
    : dom.window.HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(node, value);
    node.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  });
  await act(async () => { await new Promise((tick) => setTimeout(tick, 0)); });
};

let passed = 0;
let total = 0;
const test = async (label, fn) => {
  total += 1;
  try {
    await fn();
    passed += 1;
    console.log(`  ok   ${label}`);
  } catch (error) {
    console.error(`  FAIL ${label}: ${error.message}`);
    throw error;
  }
};

await test('配置页「新会话默认模式」下拉列出四种选择，切换后保存 enabled 与 takeoverMode', async () => {
  const previous = hostUser;
  try {
    const control = () => defaultModeSection().querySelector('button.dsh-judge-mode-trigger');
    assert.equal(defaultModeSection().querySelector('#judge-takeover-label')?.textContent, zh['newSessionDefault.label']);
    assert.equal(control()?.textContent, zh['takeoverMode.judge']);
    assert.equal(defaultModeSection().querySelector('.dsh-judge-mode-desc')?.textContent, zh['takeoverMode.judgeDesc']);
    assert.ok(defaultModeSection().compareDocumentPosition(container.querySelector('[role="tablist"]')) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING, '新会话默认模式在配置标签页上方');

    await click(control());
    let menu = defaultModeSection().querySelector('[role="menu"]');
    assert.ok(menu, '新会话默认模式应使用宿主菜单');
    assert.equal(menu.dataset.hostMenuPortal, 'true');
    assert.equal(menu.dataset.hostMenuAutofocus, 'true');
    assert.equal(menu.dataset.hostMenuMatchWidth, 'false', '菜单应按选项内容定宽');
    assert.equal(menu.dataset.hostMenuSelection, 'judge');
    assert.deepEqual([...menu.querySelectorAll('button[role="menuitem"]')].map(node => node.textContent.trim()), [
      zh['sessionToggle.stateOff'], zh['takeoverMode.judge'], zh['takeoverMode.fixed'], zh['takeoverMode.pstack'],
    ]);
    await click(buttonIn(menu, zh['takeoverMode.fixed']));
    assert.equal(control()?.textContent, zh['takeoverMode.fixed']);
    assert.equal(defaultModeSection().querySelector('.dsh-judge-mode-desc')?.textContent, zh['takeoverMode.fixedDesc']);
    assert.deepEqual(writes.at(-1), [{ op: 'set', path: ['takeoverMode'], value: 'fixed' }]);
    assert.equal(modeTab(zh['tab.judgeConfig']).getAttribute('aria-selected'), 'true', '切换默认模式不切配置页签');

    await click(control());
    menu = defaultModeSection().querySelector('[role="menu"]');
    await click(buttonIn(menu, zh['takeoverMode.judge']));
    assert.equal(control()?.textContent, zh['takeoverMode.judge']);
    assert.deepEqual(writes.at(-1), [{ op: 'set', path: ['takeoverMode'], value: 'judge' }]);
    assert.ok(document.activeElement === control(), '选择后焦点应回到新会话默认模式按钮');

    await click(control());
    menu = defaultModeSection().querySelector('[role="menu"]');
    await click(buttonIn(menu, zh['sessionToggle.stateOff']));
    assert.equal(control()?.getAttribute('aria-expanded'), 'false');
    assert.equal(control()?.textContent, zh['sessionToggle.stateOff']);
    assert.equal(defaultModeSection().querySelector('.dsh-judge-mode-desc')?.textContent, zh['takeoverMode.offDesc']);
    assert.deepEqual(writes.at(-1), [{ op: 'set', path: ['enabled'], value: false }]);
    assert.equal(modeTab(zh['sessionToggle.stateOff']), undefined, '关闭不占标签页');
    assert.equal(modeTab(zh['tab.judgeConfig']).getAttribute('aria-selected'), 'true', '关闭默认模式时保留当前配置页签');

    await click(control());
    menu = defaultModeSection().querySelector('[role="menu"]');
    await click(buttonIn(menu, zh['takeoverMode.judge']));
    assert.equal(control()?.textContent, zh['takeoverMode.judge']);
    assert.deepEqual(writes.at(-1), [{ op: 'set', path: ['enabled'], value: true }]);

    await click(control());
    menu = defaultModeSection().querySelector('[role="menu"]');
    await click(buttonIn(menu, zh['takeoverMode.pstack']));
    assert.equal(control()?.textContent, zh['takeoverMode.pstack']);
    assert.equal(defaultModeSection().querySelector('.dsh-judge-mode-desc')?.textContent, zh['takeoverMode.pstackDesc']);
    assert.deepEqual(writes.at(-1), [{ op: 'set', path: ['takeoverMode'], value: 'pstack' }]);
    assert.equal(modeTab(zh['tab.judgeConfig']).getAttribute('aria-selected'), 'true', '切换默认模式为 PStack 也不切配置页签');
    assert.equal(modeTab(zh['tab.pstack']).getAttribute('aria-selected'), 'false');
    assert.equal(container.querySelector(`[aria-label="${zh['ready.label']}"] strong`)?.textContent, zh['ready.pstack']);
  } finally {
    await act(async () => { hostUser = previous; publishHost(); });
  }
});

await test('配置页用配置标签页查看任务判断、固定模型与 PStack 席位，不改变新会话默认模式', async () => {
  const previous = hostUser;
  try {
    const tab = (label) => [...container.querySelectorAll('[role="tab"]')].find(node => node.textContent === label);
    const before = writes.length;
    const tabs = [...container.querySelectorAll('[role="tab"]')];
    assert.deepEqual(tabs.map(node => node.textContent), [
      zh['tab.judgeConfig'], zh['tab.fixedConfig'], zh['tab.pstack'],
    ]);
    assert.equal(container.querySelector('[role="tablist"]')?.getAttribute('aria-label'), zh['tab.modeConfig']);
    assert.equal(tab(zh['sessionToggle.stateOff']), undefined, '关闭不占标签页');
    assert.equal(tab(zh['tab.judgeConfig']).getAttribute('aria-selected'), 'true');
    const status = container.querySelector(`[aria-label="${zh['ready.label']}"]`);
    assert.ok(status.compareDocumentPosition(container.querySelector('[role="tablist"]')) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING, '共享就绪状态在配置标签页上方');
    assert.equal(defaultModeSection().querySelector('button.dsh-judge-mode-trigger')?.textContent, zh['takeoverMode.judge']);
    assert.ok(judgeSection());
    assert.equal(fixedSection(), null);
    assert.ok(logPanel(), '任务判断标签页显示日志');

    await click(tab(zh['tab.fixedConfig']));
    assert.equal(tab(zh['tab.fixedConfig']).getAttribute('aria-selected'), 'true');
    assert.equal(writes.length, before, '切换标签页只改变显示，不写默认模式');
    assert.equal(defaultModeSection().querySelector('button.dsh-judge-mode-trigger')?.textContent, zh['takeoverMode.judge']);
    assert.ok(fixedSection());
    assert.equal(judgeSection(), null);
    assert.equal(logPanel(), null, '固定模型不显示日志');

    await click(tab(zh['tab.judgeConfig']));
    assert.equal(writes.length, before, '返回任务判断标签页不写默认模式');
    assert.ok(judgeSection());
    assert.ok(logPanel());

    await click(tab(zh['tab.pstack']));
    assert.ok(container.querySelector('.dsh-pstack-role'));
    assert.equal(logPanel(), null, 'PStack 席位标签页不显示日志');
    assert.equal(writes.length, before, 'PStack 席位标签页不写默认模式');
    await click(tab(zh['tab.judgeConfig']));
  } finally {
    await act(async () => { hostUser = previous; publishHost(); });
  }
});

await test('模式配置项分标签页显示，固定模型只在固定标签页', async () => {
  const previous = hostUser;
  try {
    const tab = (label) => [...container.querySelectorAll('[role="tab"]')].find(node => node.textContent === label);
    if (tab(zh['tab.judgeConfig']).getAttribute('aria-selected') !== 'true') await click(tab(zh['tab.judgeConfig']));
    assert.ok(judgeSection());
    assert.ok(rowsSection());
    assert.ok(logPanel());
    assert.equal(fixedSection(), null);

    await click(tab(zh['tab.fixedConfig']));
    const fixed = () => fixedSection().querySelector('.dsh-judge-fixed-model');
    assert.ok(fixed());
    assert.ok(fixedSection().textContent.includes(zh['fixedModel.desc']));
    assert.equal(judgeSection(), null);
    assert.equal(rowsSection(), null);
    assert.equal(logPanel(), null);

    await click(fixed().querySelector('.dsh-judge-rule-model'));
    await click(buttonIn(fixed(), 'Kimi'));
    assert.equal(hostForm.getSnapshot().value.fixedRoute.provider, 'a6api');
    assert.equal(hostForm.getSnapshot().value.fixedRoute.model, 'kimi-k3');
    await click(fixed().querySelector('.dsh-judge-rule-effort'));
    await click(buttonIn(fixed(), 'High'));
    assert.equal(hostForm.getSnapshot().value.fixedRoute.effort, 'high');
    const unchanged = writes.length;
    await click(fixed().querySelector('.dsh-judge-rule-model'));
    await click(buttonIn(fixed(), 'Kimi'));
    await click(fixed().querySelector('.dsh-judge-rule-effort'));
    await click(buttonIn(fixed(), 'High'));
    assert.equal(writes.length, unchanged, '重复选择当前模型或强度不写入');

    await click(tab(zh['tab.judgeConfig']));
    assert.ok(judgeSection());
    assert.equal(fixedSection(), null);
  } finally {
    await act(async () => { hostUser = previous; publishHost(); });
  }
});

await test('强制路由开关始终在按任务类型指派配置中，切换立即写入 forceRoute', async () => {
  const toggle = () => judgeSection().querySelector('input[aria-label="' + zh['forceRoute.title'] + '"]');
  assert.ok(toggle(), '强制路由开关可见');
  assert.equal(toggle().checked, true);
  await click(toggle());
  assert.equal(toggle().checked, false);
  assert.deepEqual(writes.at(-1), [{ op: 'set', path: ['forceRoute'], value: false }]);
  await click(toggle());
  assert.equal(toggle().checked, true);
});

await test('判断模型和任务类型各有一句说明', () => {
  assert.ok(judgeSection().textContent.includes(zh['judge.modelDesc']));
  assert.ok(rowsSection().textContent.includes(zh['rows.intro']));
});

await test('配置、规则与固定模型各有对应操作，继续自动保存', async () => {
  assert.equal(buttonByText('保存'), undefined);
  assert.ok(buttonIn(judgeSection(), zh['transfer.judge']));
  assert.ok(buttonIn(judgeSection(), zh['judge.probe']));
  assert.ok(buttonIn(rowsSection(), zh['transfer.rows']));
  assert.ok(buttonIn(rowsSection(), zh['rows.add']));
  assert.ok(judgeSection().textContent.includes(zh['judge.notTested']));
  assert.ok(judgeSection().textContent.includes(zh['write.saved']));
  await click(modeTab(zh['tab.fixedConfig']));
  assert.ok(fixedSection().querySelector('.dsh-judge-fixed-model'));
  await click(modeTab(zh['tab.judgeConfig']));
});

await test('没读取官方授权也能按 DSH 模型目录显示可用规则数', () => {
  const status = () => container.querySelector(`[aria-label="${zh['ready.label']}"]`).textContent;
  assert.ok(status().includes(zh['ready.ready']));
  assert.ok(status().includes('1 条规则中有 1 条可用'));
});

await test('就绪只显示一行，未满足项带「前往」并聚焦对应区域', async () => {
  const status = () => container.querySelector(`[aria-label="${zh['ready.label']}"]`);
  assert.equal(status().querySelector('.dsh-judge-checklist'), null, '就绪时没有待办清单');
  const previous = hostUser;
  try {
    await act(async () => {
      hostUser = { ...previous, endpointUrl: '', judgeModel: '', rows: [] };
      publishHost();
    });
    const buttons = () => [...status().querySelectorAll('.dsh-judge-checklist button')];
    assert.equal(buttons().length, 3, '地址、模型和规则各一行');
    assert.deepEqual([...status().querySelectorAll('.dsh-judge-checklist li > span')].map(node => node.textContent),
      [zh['ready.address'], zh['ready.model'], zh['ready.rules']]);
    await click(buttons()[0]);
    assert.equal(document.activeElement, document.getElementById('judge-service-address'));
    await click(buttons()[1]);
    assert.equal(document.activeElement, document.getElementById('judge-service-model'));
    await click(buttons()[2]);
    assert.equal(document.activeElement, document.getElementById('judge-rules-title'));
    assert.equal(buttons().every(button => button.textContent === zh['ready.go']), true);
    await act(async () => {
      hostUser = { ...previous, takeoverMode: 'fixed', fixedRoute: { provider: '', model: '', effort: '' } };
      publishHost();
    });
    assert.ok(status().textContent.includes(zh['ready.fixedModel']));
    await click(status().querySelector('.dsh-judge-checklist button'));
    assert.equal(document.activeElement, document.getElementById('judge-fixed-model'));
  } finally {
    await act(async () => { hostUser = previous; publishHost(); });
  }
  await click(modeTab(zh['tab.judgeConfig']));
});

await test('文字格离开才写，写的是这一格的新值', async () => {
  const input = container.querySelector(`input[aria-label="${zh['judge.endpoint']}"]`);
  assert.ok(input !== null, '端点格子应当在场');
  const before = writes.length;
  await type(input, 'http://typed.invalid/v1/systemone');
  assert.equal(writes.length, before, '打字期间一个字节都不写');

  await act(async () => {
    input.dispatchEvent(new dom.window.FocusEvent('focusout', { bubbles: true }));
  });
  await act(async () => { await new Promise((tick) => setTimeout(tick, 0)); });
  assert.equal(writes.length, before + 1, '离开输入框就写一次');
  assert.deepEqual(writes.at(-1), [{ op: 'set', path: ['endpointUrl'], value: 'http://typed.invalid/v1/systemone' }]);
});

await test('先填密钥再改服务站点，清空输入并提示为新站点重新填写', async () => {
  const keyInput = () => document.getElementById('judge-service-key');
  const endpoint = document.getElementById('judge-service-address');
  const previous = endpoint.value;
  try {
    await type(keyInput(), 'sk-draft');
    assert.equal(keyInput().value, 'sk-draft');
    await type(endpoint, 'https://other-site.invalid/v1/systemone');
    assert.equal(keyInput().value, '');
    assert.ok(judgeSection().textContent.includes(zh['judge.keyOriginChanged']));
  } finally {
    await type(endpoint, previous);
    await type(keyInput(), 'x');
    await type(keyInput(), '');
  }
  assert.ok(!judgeSection().textContent.includes(zh['judge.keyOriginChanged']));
});

await test('试通结果放在按钮旁，修改连接后标记过期', async () => {
  await click(buttonIn(judgeSection(), zh['judge.probe']));
  assert.match(judgeSection().textContent, /连上了.*7/);
  assert.ok(judgeSection().querySelector('time[datetime]'));
  const input = document.getElementById('judge-service-model');
  await type(input, 'next-judge');
  assert.ok(judgeSection().textContent.includes(zh['judge.testStale']));
  await type(input, 'bailian-decision/decision-model-preview');
});

await test('试通失败时显示本地化原因和上游 HTTP 状态', async () => {
  const original = probeResponse;
  try {
    probeResponse = { ok: false, latencyMs: 17, reason: 'rate-limited', httpStatus: 429 };
    await click(buttonIn(judgeSection(), zh['judge.probe']));
    assert.ok(judgeSection().textContent.includes(zh['reason.rate-limited']));
    assert.match(judgeSection().textContent, /HTTP 429/);
    probeResponse = { ok: false, latencyMs: 5, reason: 'unexpected-reason' };
    await click(buttonIn(judgeSection(), zh['judge.probe']));
    assert.ok(judgeSection().textContent.includes(zh['reason.unknown']), '未知原因走显式兜底');
    assert.ok(!judgeSection().textContent.includes('reason.unexpected-reason'));
  } finally {
    probeResponse = original;
  }
});

await test('判断服务设置导出为纯 JSON，不带密钥', async () => {
  clipboard.text = null;
  clipboardWorks = true;
  await selectTransfer('judge', 'export');
  assert.deepEqual(JSON.parse(clipboard.text ?? 'null'), {
    endpointUrl: 'http://typed.invalid/v1/systemone',
    judgeModel: 'bailian-decision/decision-model-preview',
  }, '导出的是这一节的两项设置');
  assert.equal(container.textContent?.includes(zh['judge.exported']), true, '复制成功要说一声');
  clipboardWorks = false;
  await selectTransfer('judge', 'export');
  assert.equal(container.textContent?.includes(zh['judge.exportFailed']), true, '复制失败要如实说');
  clipboardWorks = true;
});

await test('判断服务导入先显示变动，确认后写入', async () => {
  await selectTransfer('judge', 'importOpen');
  const box = container.querySelector('textarea.dsh-judge-paste');
  assert.ok(box !== null, '导入弹窗里应当有一个粘贴框');
  await type(box, JSON.stringify({
    endpointUrl: 'http://imported.invalid',
    judgeModel: 'judge-y',
  }));
  const before = writes.length;
  await click(buttonByText(zh['import.check']));
  assert.equal(writes.length, before);
  assert.match(container.querySelector('.dsh-judge-import-changes').textContent, /typed\.invalid.*imported\.invalid/);
  await click(buttonByText(zh['judge.importApply']));

  assert.equal(
    container.querySelector('input[aria-label="' + zh['judge.endpoint'] + '"]').value,
    'http://imported.invalid',
    '地址换成了粘进来的那条',
  );
  assert.equal(
    container.querySelector('input[aria-label="' + zh['judge.model'] + '"]').value,
    'judge-y',
    '判断模型也跟着换了',
  );
  const ops = writes.at(-1) ?? [];
  assert.deepEqual(ops.map((op) => op.path[0]).sort(), ['endpointUrl', 'judgeModel']);
  assert.equal(container.querySelector('textarea.dsh-judge-paste'), null, '写入之后弹窗关掉');
});

await test('判断服务设置粘错时，三种坏输入各说各的话', async () => {
  await selectTransfer('judge', 'importOpen');
  const box = container.querySelector('textarea.dsh-judge-paste');
  await type(box, '{不是 JSON');
  await click(buttonByText(zh['import.check']));
  assert.equal(container.textContent?.includes(zh['judge.importBadJson']), true, '这不是 JSON 就要这么说');

  await type(box, '{"endpointUrl":1}');
  await click(buttonByText(zh['import.check']));
  assert.equal(container.textContent?.includes(zh['judge.importBadShape']), true, '字段不是文字就算形状不对');

  await type(box, '{"endpointUrl":"  "}');
  await click(buttonByText(zh['import.check']));
  assert.equal(container.textContent?.includes(zh['judge.importEmpty']), true, '既没地址也没模型不算一次导入');

  await click(buttonByText(zh['judge.importCancel']));
  assert.equal(container.querySelector('textarea.dsh-judge-paste'), null, '取消之后弹窗关掉');
});

await test('新规则说明缺少哪些字段，并可展开描述编辑器', async () => {
  const legacy = container.querySelector('.dsh-judge-rule');
  await click(buttonIn(legacy, zh['rows.editDescription']));
  const legacyEditor = legacy.querySelector('textarea');
  await click(buttonIn(rowsSection(), zh['rows.add']));
  const rows = [...container.querySelectorAll('.dsh-judge-rule')];
  const added = rows.at(-1);
  assert.equal(added?.querySelector('.dsh-judge-rule-number'), null);
  for (const key of ['rows.hintNoDescription', 'rows.hintNoModel', 'rows.hintNoEffort']) {
    assert.ok(added?.textContent.includes(zh[key]));
  }
  const stableId = hostForm.getSnapshot().value.rows[0].stableId;
  assert.ok(stableId);
  assert.equal(rows[0].querySelector('.dsh-judge-rule-id'), null, '展开编辑区不再渲染规则标识小字行');
  assert.equal(rows[0].textContent.includes(stableId), false);
  assert.ok(rows[0].querySelector('.dsh-judge-rule-count'), '保留描述字符计数');
  assert.ok(rows[0].querySelector('.dsh-judge-rule-editor'), '保留描述编辑器');
  assert.equal(rows[0].querySelector('textarea'), legacyEditor, '补写旧规则的 ID 时保留打开的编辑器');
  await click(buttonIn(rows[0], zh['rows.closeDescription']));
  assert.equal(rows[0].textContent.includes(stableId), false);
  await click(buttonIn(added, zh['rows.editDescription']));
  assert.equal(document.activeElement, added.querySelector('textarea'));
  await click(buttonIn(added, zh['rows.closeDescription']));
  assert.equal(added.querySelector('textarea'), null);
});

await test('导出把整份清单按纯 JSON 复制走', async () => {
  clipboard.text = null;
  clipboardWorks = true;
  await selectTransfer('rows', 'export');
  const parsed = JSON.parse(clipboard.text ?? 'null');
  assert.deepEqual(parsed, [
    { description: '机械修改', provider: 'magpie', model: 'deepseek/deepseek-flash', effort: 'low', enabled: true },
  ], '导出的是清单本身，不带编号');
  assert.equal(container.textContent?.includes(zh['rows.exported']), true, '复制成功要说一声');
});

await test('导出失败时如实报错，不装作复制好了', async () => {
  clipboardWorks = false;
  await selectTransfer('rows', 'export');
  assert.equal(container.textContent?.includes(zh['rows.exportFailed']), true);
  clipboardWorks = true;
});

await test('任务规则默认保留清单遗漏的规则，关闭保留后才列出删除项', async () => {
  await selectTransfer('rows', 'importOpen');
  const box = container.querySelector('textarea.dsh-judge-paste');
  assert.ok(box !== null, '导入弹窗里应当有一个粘贴框');

  const pasted = JSON.stringify([
    { description: '评审代码', provider: 'a6api', model: 'kimi-k3', effort: 'high' },
    { description: '跑测试', provider: 'magpie', model: 'deepseek/deepseek-flash', effort: 'low' },
  ]);
  await type(box, pasted);
  const before = writes.length;
  await click(buttonByText(zh['import.check']));
  assert.equal(writes.length, before);
  const preview = () => container.querySelector('.dsh-judge-import-changes').textContent;
  const preserve = container.querySelector(`input[aria-label="${zh['import.keepUnlisted']}"]`);
  assert.equal(preserve.checked, true);
  assert.match(preview(), /新增：评审代码.*新增：跑测试.*保留：机械修改.*保留：未填写描述/);
  await click(preserve);
  assert.equal(writes.length, before);
  assert.match(preview(), /移除：机械修改.*移除：未填写描述/);
  await click(buttonByText(zh['rows.importApply']));
  const rows = [...container.querySelectorAll('.dsh-judge-rule')];
  assert.deepEqual(rows.map(row => row.querySelector('.dsh-judge-rule-description').textContent.trim()), ['评审代码', '跑测试']);
  const rowsWrite = writes.at(-1)?.find((op) => op.path[0] === 'rows');
  assert.ok(rowsWrite !== undefined, '导入之后应当已经写了一次 rows');
  assert.deepEqual(rowsWrite.value.map(({ stableId, ...row }) => row), [
    { description: '评审代码', provider: 'a6api', model: 'kimi-k3', effort: 'high', enabled: true },
    { description: '跑测试', provider: 'magpie', model: 'deepseek/deepseek-flash', effort: 'low', enabled: true },
  ]);
});

await test('每行开关和上下移立即写入，规则编号与移动后的焦点更新', async () => {
  const getRows = () => [...container.querySelectorAll('.dsh-judge-rule')];
  const first = getRows()[0];
  assert.equal(first.querySelector('.dsh-judge-rule-number')?.textContent, '类型 1');
  await click(first.querySelector('input[type=checkbox]'));
  assert.equal(writes.at(-1)[0].value[0].enabled, false);
  assert.ok(first.textContent.includes(zh['rows.disabled']));
  assert.equal(first.querySelector('.dsh-judge-rule-number'), null);
  assert.equal(getRows()[1].querySelector('.dsh-judge-rule-number')?.textContent, '类型 1');
  const actions = first.querySelector('.dsh-judge-rule-actions');
  const orderBox = actions.querySelector('.dsh-judge-rule-order');
  const orderedButtons = [...actions.children];
  assert.equal(orderedButtons.length, 5, '操作区依次为开关、编辑、复制、排序组、删掉');
  assert.equal(orderedButtons[0].type, 'checkbox');
  assert.equal(orderedButtons[1].textContent, zh['rows.editDescription']);
  assert.equal(orderedButtons[2].textContent, zh['rows.duplicate']);
  assert.equal(orderedButtons[3], orderBox);
  assert.equal(orderedButtons[4].textContent, zh['rows.remove']);
  assert.deepEqual([...orderBox.querySelectorAll('button')].map((node) => node.getAttribute('data-direction')), ['up', 'down']);
  assert.ok(orderBox.querySelector('button[data-direction="down"] [data-chevron="down"]'));
  const down = first.querySelector('button[data-direction="down"]');
  assert.equal(down.getAttribute('aria-label'), `${zh['rows.moveDown']} 1`);
  assert.equal(down.getAttribute('title'), `${zh['rows.moveDown']} 1`);
  down.focus();
  await click(down);
  assert.deepEqual(writes.at(-1)[0].value.map(row => [row.description, row.enabled]), [['跑测试', true], ['评审代码', false]]);
  assert.equal(document.activeElement, getRows()[1].querySelector('button[data-direction="up"]'));
});

await test('展开后可编辑长描述，文字格只在离开后写入', async () => {
  const rule = container.querySelector('.dsh-judge-rule');
  const original = hostForm.getSnapshot().value.rows[0].description;
  await click(buttonIn(rule, zh['rows.editDescription']));
  const editor = rule.querySelector('textarea');
  const before = writes.length;
  const longDescription = ['测试', '运行现有测试并记录失败。'.repeat(20)].join('\n');
  await type(editor, longDescription);
  assert.equal(writes.length, before);
  await act(async () => { editor.blur(); });
  assert.equal(hostForm.getSnapshot().value.rows[0].description, longDescription);
  await click(buttonIn(rule, zh['rows.closeDescription']));
  await click(buttonIn(rule, zh['rows.editDescription']));
  assert.equal(rule.querySelector('textarea').value, longDescription);
  await type(rule.querySelector('textarea'), original);
  await click(buttonIn(rule, zh['rows.closeDescription']));
});

await test('规则可复制到原行之后并拿到新标识，也能一次全部停用和启用', async () => {
  const getRows = () => [...container.querySelectorAll('.dsh-judge-rule')];
  const previous = hostForm.getSnapshot().value.rows;
  try {
    const first = getRows()[0];
    const firstDescription = first.querySelector('.dsh-judge-rule-description').textContent.trim();
    await click(buttonIn(first, zh['rows.duplicate']));
    const afterDuplicate = hostForm.getSnapshot().value.rows;
    assert.equal(afterDuplicate.length, previous.length + 1);
    assert.equal(afterDuplicate[1].description, previous[0].description);
    assert.ok(afterDuplicate[1].stableId && afterDuplicate[1].stableId !== previous[0].stableId);
    assert.equal(getRows().length, previous.length + 1);
    assert.equal(getRows()[1].querySelector('.dsh-judge-rule-description').textContent.trim(), firstDescription);
    await click(buttonIn(rowsSection(), zh['rows.disableAll']));
    assert.ok(hostForm.getSnapshot().value.rows.every(row => row.enabled === false));
    assert.ok(getRows().every(row => row.textContent.includes(zh['rows.disabled'])));
    await click(buttonIn(rowsSection(), zh['rows.enableAll']));
    assert.ok(hostForm.getSnapshot().value.rows.every(row => row.enabled === true));
  } finally {
    await act(async () => { hostUser = { ...hostUser, rows: previous }; publishHost(); });
  }
});

await test('粘进来的不是清单时说清楚是哪一种问题', async () => {
  await selectTransfer('rows', 'importOpen');
  const box = container.querySelector('textarea.dsh-judge-paste');
  await type(box, '{不是 JSON');
  await click(buttonByText(zh['import.check']));
  assert.equal(container.textContent?.includes(zh['rows.importBadJson']), true, '这不是 JSON 就要这么说');

  await type(box, '[{"description": 1}]');
  await click(buttonByText(zh['import.check']));
  assert.equal(container.textContent?.includes(zh['rows.importBadShape']), true, '字段不是文字就算形状不对');

  await type(box, '[]');
  await click(buttonByText(zh['import.check']));
  assert.equal(container.textContent?.includes(zh['rows.importEmpty']), true, '空清单不算一次导入');

  await click(buttonByText(zh['judge.importCancel']));
  assert.equal(container.querySelector('textarea.dsh-judge-paste'), null, '取消之后弹窗关掉');
});

await test('模型菜单按供应商分组，可以按名称或 ID 筛选并保存同名模型的实际路线', async () => {
  const row = () => rowsSection().querySelector('.dsh-judge-rule');
  const trigger = () => row().querySelector('.dsh-judge-rule-model');
  const groups = () => [...row().querySelectorAll('[data-group-heading]')].map(group => group.textContent);
  const models = () => [...row().querySelectorAll('[role=menuitem]:not([data-menu-footer])')].map(model => model.textContent);
  const originalRows = hostUser.rows;
  const before = writes.length;
  try {
    await click(trigger());
    const search = row().querySelector(`[aria-label="${zh['rows.modelSearch']}"]`);
    assert.ok(search);
    assert.equal(row().querySelector(`button[aria-label="${zh['rows.modelSearchClear']}"]`), null);
    assert.equal(row().querySelector('[data-menu-footer]'), null);
    assert.deepEqual(groups(), ['Magpie', 'A6 API']);
    assert.deepEqual(models(), ['DeepSeek', 'Plain model', 'Kimi', 'DeepSeek']);

    await type(search, 'deepseek');
    assert.deepEqual(groups(), ['Magpie', 'A6 API']);
    assert.deepEqual(models(), ['DeepSeek', 'DeepSeek']);
    await type(search, 'does not exist');
    assert.deepEqual(groups(), []);
    assert.ok(row().textContent.includes(zh['rows.modelSearchEmpty']));
    const clear = row().querySelector('[data-menu-footer]');
    assert.equal(clear?.textContent, zh['rows.modelSearchClear']);
    await click(clear);
    assert.equal(trigger().getAttribute('aria-expanded'), 'true');
    assert.equal(search.value, '');
    assert.equal(row().querySelector('[data-menu-footer]'), null);
    assert.deepEqual(groups(), ['Magpie', 'A6 API']);
    await type(search, 'A6 API');
    assert.deepEqual(groups(), ['A6 API']);
    assert.deepEqual(models(), ['Kimi', 'DeepSeek']);
    await type(search, 'a6api proxy/flash');
    assert.deepEqual(groups(), ['A6 API']);
    assert.deepEqual(models(), ['DeepSeek']);
    assert.equal(writes.length, before, '搜索不会写入规则');
    await click(buttonIn(row(), 'DeepSeek'));
    assert.equal(writes.length, before + 1);
    assert.equal(hostForm.getSnapshot().value.rows[0].provider, 'a6api');
    assert.equal(hostForm.getSnapshot().value.rows[0].model, 'proxy/flash');
    assert.match(trigger().textContent, /DeepSeek · A6 API/);
    await click(trigger());
    assert.deepEqual(groups(), ['Magpie', 'A6 API']);
    await click(trigger());
  } finally {
    await act(async () => { hostUser = { ...hostUser, rows: originalRows }; publishHost(); });
  }
});

await test('强度菜单显示档位正式名称，首项为模型默认且不再提供可点的未选档位项', async () => {
  const firstRow = () => container.querySelector('.dsh-judge-rule');
  const field = () => firstRow().querySelector('button.dsh-judge-rule-effort');
  const value = () => field().textContent;
  const saved = () => hostForm.getSnapshot().value.rows[0];
  const choose = async (label) => {
    await click(field());
    await click(buttonIn(field().closest('.dsh-judge-rule-field'), label));
  };

  await click(field());
  const labels = [...field().closest('.dsh-judge-rule-field').querySelectorAll('[role=menuitem]')].map((node) => node.textContent);
  assert.deepEqual(labels, [zh['rows.useDefaultEffort'], 'Low', 'Default']);
  assert.equal(labels.includes(zh['rows.effortPlaceholder']), false, '菜单不含可点击的「还没选」项');
  await click(buttonIn(field().closest('.dsh-judge-rule-field'), 'Low'));
  assert.equal(saved().effort, 'low');
  assert.equal(value(), 'Low', '触发按钮显示目录 effort.name 而非原始 id');

  await choose(zh['rows.useDefaultEffort']);
  assert.equal(saved().useDefaultEffort, true);
  assert.equal(saved().effort, '');
  assert.equal(value(), zh['rows.effortDefault']);

  await choose('Default');
  assert.equal(Object.hasOwn(saved(), 'useDefaultEffort'), false);
  assert.equal(saved().effort, 'default');
  assert.equal(value(), 'Default');

  await click(firstRow().querySelector('.dsh-judge-rule-model'));
  await click(buttonIn(firstRow(), 'Plain model'));
  assert.equal(saved().model, 'plain');
  assert.ok(firstRow().textContent.includes(zh['rows.hintNoEffort']), '未选强度时说明原因');
  assert.equal(firstRow().querySelector('.dsh-judge-rule-number'), null);
  await choose(zh['rows.useDefaultEffort']);
  assert.equal(saved().useDefaultEffort, true);
  assert.equal(firstRow().querySelector('.dsh-judge-rule-number')?.textContent, '类型 1');
});

await test('目录外模型的强度兜底输入框只读，模型默认显示本地化文案且不写脏 default', async () => {
  const firstRow = () => container.querySelector('.dsh-judge-rule');
  const field = () => firstRow().querySelector('input.dsh-judge-rule-effort');
  const saved = () => hostForm.getSnapshot().value.rows[0];
  const blur = async () => {
    await act(async () => { field().dispatchEvent(new dom.window.FocusEvent('focusout', { bubbles: true })); });
  };

  await act(async () => {
    hostUser = { ...hostUser, rows: [{ ...hostUser.rows[0], provider: 'retired-provider', model: 'retired-model' }] };
    publishHost();
  });
  assert.match(firstRow().querySelector('.dsh-judge-rule-model').textContent, /retired-model · retired-provider/);
  assert.ok(firstRow().textContent.includes(zh['rows.hintModelUnavailableSkipped']));
  assert.equal(saved().useDefaultEffort, true);
  assert.equal(field().readOnly, true);
  assert.equal(field().value, zh['rows.useDefaultEffort']);
  assert.equal(field().value, '使用模型默认强度');
  assert.equal(field().placeholder, zh['rows.effortPlaceholder']);
  assert.equal(field().closest('.dsh-judge-rule-field').querySelector('[role=menu]'), null);

  await blur();
  assert.equal(saved().useDefaultEffort, true, '失焦不把 useDefaultEffort 改成字面值 default');
  assert.equal(saved().effort, '');

  await act(async () => {
    const nextRow = { ...hostUser.rows[0], effort: 'catalogue-unknown-effort' };
    delete nextRow.useDefaultEffort;
    hostUser = { ...hostUser, rows: [nextRow] };
    publishHost();
  });
  assert.equal(field().value, 'catalogue-unknown-effort', '有 effort 时显示原字符串');
  await blur();
  assert.equal(saved().provider, 'retired-provider');
  assert.equal(saved().model, 'retired-model');
  assert.equal(saved().effort, 'catalogue-unknown-effort');
  assert.equal(firstRow().textContent.includes(zh['rows.hintEffortUnavailable']), false);

  await act(async () => {
    hostUser = { ...hostUser, rows: [{ ...hostUser.rows[0], effort: '' }] };
    publishHost();
  });
  assert.equal(field().value, '');
  await blur();
  assert.equal(saved().effort, '');
  assert.equal(Object.hasOwn(saved(), 'useDefaultEffort'), false);

  await click(firstRow().querySelector('.dsh-judge-rule-model'));
  assert.doesNotMatch(firstRow().querySelector('[role=menu]').textContent, /retired-model/);
  await click(buttonIn(firstRow(), 'Plain model'));
  assert.equal(saved().model, 'plain');
  assert.equal(saved().effort, '');
  assert.equal(Object.hasOwn(saved(), 'useDefaultEffort'), false);
  assert.ok(firstRow().querySelector('button.dsh-judge-rule-effort'), '有效模型恢复原下拉');
});

const logRows = () => [...logPanel().querySelectorAll('[role="row"][data-result]')];
const logDialog = () => document.querySelector('[role="dialog"]');
const logFact = (key) => [...logDialog().querySelectorAll('.dsh-judge-log-facts > div')]
  .find((section) => section.querySelector('dt').textContent === zh[key])?.querySelector('dd');
const formatMs = (value) => zh.ms.replace('{value}', String(value));
const logOk = (entries, recovered = false) => new Response(JSON.stringify({ ok: true, entries, recovered }), { status: 200 });
const appliedTypeKey = '74346857-f5d9-4e48-8e57-f5fce934ae80';
const keptTypeKey = '866a58f2-9781-4dac-bf42-49f24e926732';

await test('日志首次读取时给出状态，读到后显示最近 10 条的范围和恢复提示', async () => {
  if (modeTab(zh['tab.judgeConfig']).getAttribute('aria-selected') !== 'true') await click(modeTab(zh['tab.judgeConfig']));
  assert.equal(logPanel().querySelector('.dsh-judge-log-message[role=status]')?.textContent, zh['log.loading']);
  assert.equal(buttonIn(logPanel(), zh['log.refreshing'])?.disabled, true);
  await act(async () => firstLog.resolve(logOk([
    { ...ENTRIES[0], typeKey: appliedTypeKey },
    { ...ENTRIES[1], matchedTypeKey: keptTypeKey },
    ...ENTRIES.slice(2),
  ], true)));
  assert.ok(logPanel().textContent.includes('最近 10 条'));
  assert.equal(logPanel().querySelector('.dsh-judge-log-warning[role=status]')?.textContent, zh['log.recovered']);
  assert.equal(logRows().length, ENTRIES.length);
  assert.equal(buttonIn(logPanel(), zh['log.refresh'])?.disabled, false);
  assert.ok(buttonIn(logPanel(), zh['log.copyAnalysis']));
});

await test('复制分析提示词使用磁盘日志范围，并反馈成功、失败和重试', async () => {
  const button = buttonIn(logPanel(), zh['log.copyAnalysis']);
  const status = logPanel().querySelector('.dsh-judge-log-copy-status');
  clipboardWorks = false;
  await click(button);
  assert.equal(status.textContent, zh['log.analysisCopyFailed']);
  clipboardWorks = true;
  await click(button);
  assert.equal(status.textContent, zh['log.analysisCopied']);
  assert.equal(clipboard.text, zh['log.analysisPrompt']);
  assert.match(clipboard.text, /judgements\.json.*最近 50 条/);
  assert.ok(!clipboard.text.includes(ENTRIES[0].taskText));
  assert.ok(!clipboard.text.includes(appliedTypeKey));
});

await test('复制日志 JSON 复制当前列表，并反馈成功和失败', async () => {
  const button = () => buttonIn(logPanel(), zh['log.copyJson']);
  const status = logPanel().querySelector('.dsh-judge-log-copy-status');
  clipboard.text = null;
  clipboardWorks = false;
  await click(button());
  assert.equal(status.textContent, zh['log.jsonCopyFailed']);
  clipboardWorks = true;
  await click(button());
  assert.equal(status.textContent, zh['log.jsonCopied']);
  const parsed = JSON.parse(clipboard.text ?? 'null');
  assert.equal(parsed.length, ENTRIES.length);
  assert.equal(parsed[0].typeKey, appliedTypeKey);
  assert.equal(parsed[1].matchedTypeKey, keptTypeKey);
  assert.equal(parsed[0].taskText, ENTRIES[0].taskText);
});

await test('日志把提供方、推理等级、时间和耗时分到各自的表格列', () => {
  const [applied, kept, legacyFallback, skipped, legacyApplied] = logRows();
  assert.deepEqual([...logPanel().querySelectorAll('[role="columnheader"]')].map(cell => cell.textContent),
    ['结果', '原因', '模型', '提供方', '推理等级', '时间', '耗时', '详情']);
  const values = row => [...row.querySelectorAll('[role="cell"]')].map(cell =>
    cell.querySelector('.dsh-judge-log-duration, .dsh-judge-log-reason strong')?.textContent ?? cell.lastChild.textContent);
  assert.equal(values(applied)[0], '已应用');
  assert.equal(values(kept)[0], zh['log.result.kept']);
  assert.equal(values(skipped)[0], zh['log.result.skipped']);
  assert.equal(exported.__dictionaries.en['log.result.applied'], 'Applied');
  assert.deepEqual(values(applied).slice(1, 5), ['匹配类型 3', ENTRIES[0].model, 'magpie', 'high']);
  assert.equal(applied.querySelector('time')?.dateTime, new Date(ENTRIES[0].at).toISOString());
  assert.equal(values(applied)[6], formatMs(251));
  assert.equal(applied.textContent.includes(ENTRIES[0].taskText), false);
  assert.equal(applied.textContent.includes(appliedTypeKey), false);
  assert.ok(kept.textContent.includes(zh['reason.unavailable-route']));
  assert.ok(skipped.textContent.includes(zh['reason.explicit-route']));
  assert.ok(skipped.textContent.includes(zh['log.modelMissing']));
  assert.ok(legacyFallback.textContent.includes(zh['log.result.kept']));
  assert.ok(legacyFallback.textContent.includes(zh['reason.unmatched']));
  assert.equal(values(legacyFallback)[4], zh['log.detailMissing']);
  assert.equal(values(legacyFallback)[6], formatMs(229));
  assert.ok(legacyApplied.textContent.includes(zh['log.result.applied']));
  assert.ok(legacyApplied.textContent.includes('匹配类型 2'));
});

await test('日志无需打开详情即可查看阶段、原因、总耗时和判断耗时', () => {
  const [applied, kept, legacy, skipped] = logRows();
  const subtitle = (row, column) => row.querySelector(`.dsh-judge-log-${column} .dsh-judge-log-secondary`)?.textContent;
  assert.equal(subtitle(applied, 'reason'), zh['log.phase.apply']);
  assert.equal(subtitle(kept, 'reason'), zh['log.phase.preflight']);
  assert.equal(subtitle(skipped, 'reason'), zh['log.phase.task']);
  assert.ok(subtitle(applied, 'timing').includes(formatMs(230)));
  assert.ok(subtitle(applied, 'timing').includes(zh['log.phase.judge']));
  assert.ok(subtitle(skipped, 'timing').includes(formatMs(0)));
  assert.equal(subtitle(legacy, 'reason'), undefined);
  assert.equal(subtitle(legacy, 'timing'), undefined);
  assert.equal(applied.querySelector('.dsh-judge-log-duration').textContent, formatMs(251));
});

await test('三个结果筛选都包含相符的旧记录', async () => {
  for (const [result, count] of [['applied', 2], ['kept', 2], ['skipped', 1]]) {
    const filter = buttonIn(logPanel(), result === 'applied' ? '已应用' : zh[`log.result.${result}`]);
    await click(filter);
    assert.equal(filter.getAttribute('aria-pressed'), 'true');
    assert.deepEqual(logRows().map((row) => row.dataset.result), Array(count).fill(result));
  }
  await click(buttonIn(logPanel(), zh['log.filterAll']));
  assert.equal(logRows().length, ENTRIES.length);
});

await test('详情显示当时的类型与规则标识、判断模型、原样正文和步骤耗时，关闭后回到详情按钮', async () => {
  const detailButton = buttonIn(logRows()[0], zh['log.detailButton']);
  await click(detailButton);
  assert.equal(logDialog()?.getAttribute('data-title'), zh['log.detailTitle']);
  assert.equal(logFact('log.detailModel')?.textContent, ENTRIES[0].metrics.judgeModel);
  assert.equal(logFact('log.detailType')?.textContent, `当时的类型 3${ENTRIES[0].typeDescription}`);
  assert.equal(logFact('log.detailTypeKey')?.textContent, appliedTypeKey);
  assert.equal(logFact('log.detailReason')?.textContent, '匹配类型 3');
  assert.equal(logFact('log.detailTask')?.textContent, ENTRIES[0].taskText);
  assert.ok(logFact('log.detailTask')?.textContent.startsWith('Timeline: tree='), '不再剥离任何任务前缀');
  assert.equal(logFact('log.totalDuration')?.textContent, formatMs(251));
  assert.deepEqual(
    [...logFact('log.detailTimings').querySelectorAll('dt, dd')].map((node) => node.textContent),
    ['eligibility', 'task', 'judge', 'preflight', 'apply'].flatMap((phase) => [
      zh[`log.phase.${phase}`], formatMs(ENTRIES[0].phaseTimingsMs[phase]),
    ]),
  );
  await click(logDialog().querySelector('button'));
  assert.equal(document.activeElement, detailButton);
});

await test('保留原模型也能查到曾匹配的类型和在哪一步停下', async () => {
  await click(buttonIn(logRows()[1], zh['log.detailButton']));
  assert.equal(logFact('log.detailType')?.textContent, `当时的类型 7${zh['log.typeDescriptionMissing']}`);
  assert.equal(logFact('log.detailTypeKey')?.textContent, keptTypeKey);
  assert.equal(logFact('log.detailReason')?.textContent, zh['reason.unavailable-route']);
  assert.equal(logFact('log.detailLastPhase')?.textContent, zh['log.phase.preflight']);
  assert.equal(logFact('log.detailTask')?.textContent, zh['log.detailMissing']);
  await click(logDialog().querySelector('button'));
});

await test('旧记录缺少的项目如实显示，未匹配时说明没有选中类型', async () => {
  await click(buttonIn(logRows()[2], zh['log.detailButton']));
  assert.equal(logFact('log.detailType')?.textContent, zh['log.detailUnmatched']);
  assert.equal(logFact('log.detailTypeKey'), undefined);
  assert.equal(logFact('log.detailReason')?.textContent, zh['reason.unmatched']);
  assert.equal(logFact('log.column.duration')?.textContent, formatMs(229));
  assert.equal(logFact('log.totalDuration'), undefined);
  for (const key of ['log.detailModel', 'log.detailTask', 'log.detailTimings']) {
    assert.equal(logFact(key)?.textContent, zh['log.detailMissing']);
  }
  await click(logDialog().querySelector('button'));
  await click(buttonIn(logRows()[4], zh['log.detailButton']));
  assert.equal(logFact('log.detailType')?.textContent, `当时的类型 2${zh['log.typeDescriptionMissing']}`);
  assert.equal(logFact('log.detailTypeKey'), undefined);
  await click(logDialog().querySelector('button'));
});

await test('刷新期间保留上次记录，失败可重试，空日志和无匹配分别提示', async () => {
  const pending = Promise.withResolvers();
  logResponse = () => pending.promise;
  await click(buttonIn(logPanel(), zh['log.refresh']));
  assert.equal(buttonIn(logPanel(), zh['log.refreshing'])?.disabled, true);
  assert.equal(logRows().length, ENTRIES.length);
  await act(async () => pending.resolve(new Response(null, { status: 503 })));
  assert.equal(logPanel().querySelector('[role=alert]')?.textContent, zh['log.refreshFailed']);
  assert.equal(logRows().length, ENTRIES.length);

  await click(buttonIn(logPanel(), zh['log.result.skipped']));
  logResponse = async () => logOk([ENTRIES[0]]);
  await click(buttonIn(logPanel(), zh['log.refresh']));
  assert.equal(logPanel().querySelector('[role=alert]'), null);
  assert.equal(logPanel().querySelector('.dsh-judge-log-message[role=status]')?.textContent, zh['log.filterEmpty']);
  assert.equal(logRows().length, 0);
  await click(buttonIn(logPanel(), zh['log.filterAll']));
  assert.equal(logRows().length, 1);

  logResponse = async () => logOk([]);
  await click(buttonIn(logPanel(), zh['log.refresh']));
  assert.equal(logPanel().querySelector('.dsh-judge-log-message[role=status]')?.textContent, zh['log.empty']);
});

await test('日志页在窗口 focus 时静默刷新，不进入加载态', async () => {
  const pending = Promise.withResolvers();
  let calls = 0;
  logResponse = () => { calls += 1; return pending.promise; };
  await act(async () => {
    dom.window.dispatchEvent(new dom.window.Event('focus'));
    await new Promise((tick) => setTimeout(tick, 0));
  });
  assert.equal(calls, 1);
  assert.equal(buttonIn(logPanel(), zh['log.refresh'])?.disabled, false, '静默刷新不显示加载中');
  assert.equal(buttonIn(logPanel(), zh['log.refreshing']), undefined);
  await act(async () => pending.resolve(logOk([{ ...ENTRIES[0], typeKey: appliedTypeKey }])));
  assert.equal(logRows().length, 1);
  assert.ok(logPanel().textContent.includes('匹配类型 3'));
  logResponse = async () => logOk([...ENTRIES]);
});

const { options: menuSeat, component: MenuToggle } = registrations.find(entry => entry.options.name === 'conversation.input.model.options');
const { options: paneSeat, component: MenuPane } = registrations.find(entry => entry.options.name === 'conversation.input.model.pane');
const toggleFailures = [];
const paneRequests = [];
const menuBaseProps = {
  ...menuSeat.inject(), t, sessionId: 'session-a', locked: false,
  reportFailure: (message) => toggleFailures.push(message),
  useSession: (select) => select({ subagent: null, blank: true, promptAttempted: false, running: false, inbox: { hasUnsettled: false } }),
  useSessions: (select) => select({ byId: {} }),
  openPane: (pane) => paneRequests.push(pane),
};
const renderMenu = async (overrides) => {
  await act(async () => { reactRoot.render(createElement(MenuToggle, { ...menuBaseProps, ...overrides })); });
  await act(async () => { await new Promise((tick) => setTimeout(tick, 0)); });
};
const paneBaseProps = {
  ...paneSeat.inject(), t, sessionId: 'session-a', locked: false,
  reportFailure: (message) => toggleFailures.push(message),
  useSession: (select) => select({ subagent: null, blank: true, promptAttempted: false, running: false, inbox: { hasUnsettled: false } }),
  useSessions: (select) => select({ byId: {} }),
  dismiss: () => {},
};
const renderPane = async (overrides) => {
  await act(async () => { reactRoot.render(createElement(MenuPane, { ...paneBaseProps, ...overrides })); });
  await act(async () => { await new Promise((tick) => setTimeout(tick, 0)); });
};
const choiceButton = (choice) => container.querySelector('button.dsh-judge-pane-choice[data-choice="' + choice + '"]');
const choiceButtons = () => [...container.querySelectorAll('button.dsh-judge-pane-choice')];
const checkedChoice = () => container.querySelector('button.dsh-judge-pane-choice[aria-checked="true"]')?.getAttribute('data-choice');
const summaryButton = () => container.querySelector('button.dsh-judge-summary');
const paneElement = () => container.querySelector('.dsh-judge-pane');
await test('模型菜单根行显示标签、当前选择与 chevron，打开对应设置 pane', async () => {
  await renderMenu({ sessionId: 'summary-a' });
  const summary = summaryButton();
  assert.ok(summary, '根行应当渲染');
  assert.equal(summary.getAttribute('role'), 'menuitem');
  assert.equal(summary.getAttribute('data-model-menu-pane'), 'subagent-judge-dispatch');
  assert.equal(summary.querySelector('.dsh-judge-summary-label')?.textContent, zh['sessionToggle.label']);
  assert.equal(summary.querySelector('.dsh-judge-summary-state')?.textContent, zh['takeoverMode.judge']);
  assert.equal(summary.querySelector('.dsh-judge-summary-state')?.hasAttribute('data-enabled'), true);
  assert.equal(summary.querySelector('.dsh-judge-summary-chevron')?.getAttribute('aria-hidden'), 'true');
  assert.equal(summary.querySelector('input'), null, '根行不再塞 Switch');
  assert.equal(summary.querySelector('button'), null, '根行不再塞配置按钮');
  assert.equal(summary.disabled, false);
  paneRequests.length = 0;
  await click(summary);
  assert.deepEqual(paneRequests, [{ key: 'subagent-judge-dispatch', title: zh['sessionToggle.label'] }]);

  await renderMenu({ sessionId: 'summary-child', useSession: (select) => select({ subagent: {} }) });
  assert.equal(summaryButton(), null, '子代理不显示根行');
  await renderMenu({ sessionId: 'summary-listed', useSessions: (select) => select({ byId: { 'summary-listed': { origin: 'subagent' } } }) });
  assert.equal(summaryButton(), null, '列出的子代理不显示根行');

  const previous = hostUser;
  try {
    await act(async () => {
      hostUser = { ...previous, sessionOverrides: { ...(previous.sessionOverrides ?? {}), 'summary-offline': 'off' } };
      publishHost();
    });
    await renderMenu({ sessionId: 'summary-offline' });
    assert.equal(summaryButton()?.querySelector('.dsh-judge-summary-state')?.textContent, zh['sessionToggle.stateOff']);
    assert.equal(summaryButton()?.querySelector('.dsh-judge-summary-state')?.hasAttribute('data-enabled'), false);
    await act(async () => {
      hostUser = { ...hostUser, sessionOverrides: { ...hostUser.sessionOverrides, 'summary-judge': 'judge', 'summary-fixed': 'fixed' } };
      publishHost();
    });
    await renderMenu({ sessionId: 'summary-judge' });
    assert.equal(summaryButton()?.querySelector('.dsh-judge-summary-state')?.textContent, zh['takeoverMode.judge']);
    await renderMenu({ sessionId: 'summary-fixed' });
    assert.equal(summaryButton()?.querySelector('.dsh-judge-summary-state')?.textContent, zh['takeoverMode.fixed']);
  } finally {
    await act(async () => { hostUser = previous; publishHost(); });
  }
});

await test('根行在配置加载或不可用时显示状态文字并禁用，锁定也禁用', async () => {
  const fakeForm = (status) => ({
    getSnapshot: () => ({ status, writable: false, revision: 1 }),
    subscribe: () => () => {},
    mutate: async () => false,
  });
  await renderMenu({ sessionId: 'loading-root', form: fakeForm('loading') });
  assert.equal(summaryButton()?.disabled, true);
  assert.equal(summaryButton()?.querySelector('.dsh-judge-summary-state')?.textContent, zh['sessionToggle.stateLoading']);
  assert.equal(summaryButton()?.querySelector('.dsh-judge-summary-state')?.hasAttribute('data-enabled'), false);
  await renderMenu({ sessionId: 'unavailable-root', form: fakeForm('unavailable') });
  assert.equal(summaryButton()?.disabled, true);
  assert.equal(summaryButton()?.querySelector('.dsh-judge-summary-state')?.textContent, zh['sessionToggle.stateUnavailable']);
  await renderMenu({ sessionId: 'error-root', form: fakeForm('error') });
  assert.equal(summaryButton()?.disabled, true);
  assert.equal(summaryButton()?.querySelector('.dsh-judge-summary-state')?.textContent, zh['sessionToggle.stateError']);
  await renderMenu({ sessionId: 'locked-root', locked: true });
  assert.equal(summaryButton()?.disabled, true);
  assert.equal(summaryButton()?.querySelector('.dsh-judge-summary-state')?.textContent, zh['takeoverMode.judge']);
});

await test('设置 pane 只列出四种选择，不再重复摘要与说明，配置按钮先 dismiss 再 openBundle', async () => {
  const previous = hostUser;
  try {
    await renderPane({ sessionId: 'pane-a' });
    assert.ok(paneElement());
    const buttons = choiceButtons();
    assert.equal(buttons.length, 4);
    assert.deepEqual(buttons.map(button => button.getAttribute('data-choice')), ['off', 'judge', 'fixed', 'pstack']);
    assert.deepEqual(buttons.map(button => button.querySelector('.dsh-judge-pane-choice-label')?.textContent), [
      zh['sessionToggle.stateOff'], zh['takeoverMode.judge'], zh['takeoverMode.fixed'], zh['takeoverMode.pstack'],
    ]);
    assert.equal(buttons.every(button => button.getAttribute('role') === 'menuitemradio'), true);
    assert.equal(checkedChoice(), 'judge');
    assert.equal(buttons.filter(button => button.getAttribute('aria-checked') === 'true').length, 1);
    assert.equal(document.activeElement, choiceButton('judge'), '选中的选项拿初始焦点');
    assert.ok(choiceButton('judge')?.querySelector('.dsh-judge-pane-choice-check'));
    assert.equal(paneElement()?.querySelector('.dsh-judge-pane-summary'), null, 'pane 不显示摘要');
    assert.equal(paneElement()?.querySelector('.dsh-judge-pane-desc'), null, 'pane 不显示说明');
    assert.equal(paneElement()?.querySelector('.dsh-judge-pane-note'), null, '新会话不显示锁定说明');
    assert.equal(choiceButton('judge')?.hasAttribute('aria-describedby'), false, '选项不再挂说明');

    const calls = [];
    await renderPane({
      sessionId: 'pane-a',
      dismiss: () => calls.push('dismiss'),
      openBundle: (name) => calls.push('open:' + name),
    });
    const configure = container.querySelector('button[aria-label="' + zh['sessionToggle.configureLabel'] + '"]');
    assert.equal(configure?.textContent.trim(), zh['sessionToggle.configure']);
    await click(configure);
    assert.deepEqual(calls, ['dismiss', 'open:@lynn123411/dsh-subagent-modes']);
    await renderPane({ sessionId: 'pane-a', openBundle: undefined });
    assert.equal(container.querySelector('.dsh-judge-pane-config'), null, '缺 pluginNavigation 时隐藏配置按钮');

    await renderPane({ sessionId: 'pane-child', useSession: (select) => select({ subagent: {} }) });
    assert.equal(paneElement(), null, '子代理不显示设置 pane');
    await renderPane({ sessionId: 'pane-listed', useSessions: (select) => select({ byId: { 'pane-listed': { origin: 'subagent' } } }) });
    assert.equal(paneElement(), null, '列出的子代理不显示设置 pane');

    await act(async () => {
      hostUser = { ...previous, takeoverMode: 'fixed', fixedRoute: { provider: '', model: '', effort: '' } };
      publishHost();
    });
    await renderPane({ sessionId: 'pane-fixed' });
    assert.equal(checkedChoice(), 'fixed');
    assert.equal(paneElement()?.querySelector('.dsh-judge-pane-summary'), null);
    await act(async () => {
      hostUser = { ...hostUser, fixedRoute: { provider: 'magpie', model: 'deepseek/deepseek-flash', effort: 'low' } };
      publishHost();
    });
    await renderPane({ sessionId: 'pane-fixed' });
    assert.equal(checkedChoice(), 'fixed');
  } finally {
    await act(async () => { hostUser = previous; publishHost(); });
  }
});

await test('设置 pane 在加载、只读或锁定时禁用全部选项', async () => {
  const loadingForm = {
    getSnapshot: () => ({ status: 'loading', writable: false, revision: 1 }),
    subscribe: () => () => {},
    mutate: async () => false,
  };
  await renderPane({ sessionId: 'pane-loading', form: loadingForm });
  assert.equal(choiceButtons().every(button => button.disabled), true);
  assert.equal(paneElement()?.querySelector('.dsh-judge-pane-summary'), null);
  const errorForm = {
    getSnapshot: () => ({ status: 'error', error: 'bad transform', writable: false, revision: 1 }),
    subscribe: () => () => {},
    mutate: async () => false,
  };
  await renderPane({ sessionId: 'pane-error', form: errorForm });
  assert.equal(choiceButtons().every(button => button.disabled), true);
  assert.equal(paneElement()?.querySelector('.dsh-judge-pane-summary'), null);
  const readonlyForm = {
    getSnapshot: () => ({ ...hostForm.getSnapshot(), writable: false }),
    subscribe: hostForm.subscribe,
    mutate: hostForm.mutate,
  };
  await renderPane({ sessionId: 'pane-readonly', form: readonlyForm });
  assert.equal(choiceButtons().every(button => button.disabled), true);
  await renderPane({ sessionId: 'pane-locked', locked: true });
  assert.equal(choiceButtons().every(button => button.disabled), true);
});

await test('会话开始后禁用子代理模式切换并说明需新建会话', async () => {
  const previous = hostUser;
  try {
    const before = writes.length;
    const started = (select) => select({ subagent: null, blank: false, promptAttempted: true, running: false, inbox: { hasUnsettled: false } });
    await renderPane({ sessionId: 'pane-started', useSession: started });
    assert.equal(choiceButtons().every(button => button.disabled), true);
    assert.equal(checkedChoice(), 'judge');
    assert.equal(paneElement()?.querySelector('.dsh-judge-pane-note')?.textContent, zh['sessionToggle.lockedAfterStart']);
    await click(choiceButton('fixed'));
    assert.equal(writes.length, before, '已开始会话不写入');

    const awaiting = (select) => select({ subagent: null, blank: true, promptAttempted: true, running: false, inbox: { hasUnsettled: false } });
    await renderPane({ sessionId: 'pane-awaiting', useSession: awaiting });
    assert.equal(choiceButtons().every(button => button.disabled), true, '首条消息已提交但尚未进入 turn 时也锁定');

    const running = (select) => select({ subagent: null, blank: true, promptAttempted: false, running: true, inbox: { hasUnsettled: false } });
    await renderPane({ sessionId: 'pane-running', useSession: running });
    assert.equal(choiceButtons().every(button => button.disabled), true, '会话运行中锁定');

    const unsettled = (select) => select({ subagent: null, blank: true, promptAttempted: false, running: false, inbox: { hasUnsettled: true } });
    await renderPane({ sessionId: 'pane-unsettled', useSession: unsettled });
    assert.equal(choiceButtons().every(button => button.disabled), true, '有未结算输入时锁定');
  } finally {
    await act(async () => { hostUser = previous; publishHost(); });
  }
});

await test('设置 pane 保存单个会话的四种选择，选择后收起整个列表', async () => {
  const previous = hostUser;
  try {
    const dismissed = [];
    const dismiss = () => dismissed.push('dismiss');
    await renderPane({ sessionId: 'pane-pick', dismiss });
    assert.equal(checkedChoice(), 'judge');
    await click(choiceButton('fixed'));
    assert.deepEqual(writes.at(-1), [{ op: 'set', path: ['sessionOverrides', 'pane-pick'], value: 'fixed' }]);
    assert.equal(checkedChoice(), 'fixed');
    assert.equal(dismissed.length, 1, '选中模式后收起整个列表');
    await renderPane({ sessionId: 'pane-other' });
    assert.equal(checkedChoice(), 'judge');
    await renderPane({ sessionId: 'pane-pick', dismiss });
    assert.equal(checkedChoice(), 'fixed');
    await click(choiceButton('judge'));
    assert.deepEqual(writes.at(-1), [{ op: 'unset', path: ['sessionOverrides', 'pane-pick'] }]);
    assert.equal(checkedChoice(), 'judge');
    assert.equal(dismissed.length, 2);
    await click(choiceButton('off'));
    assert.deepEqual(writes.at(-1), [{ op: 'set', path: ['sessionOverrides', 'pane-pick'], value: 'off' }]);
    assert.equal(checkedChoice(), 'off');
    assert.equal(dismissed.length, 3);
    await click(choiceButton('pstack'));
    assert.deepEqual(writes.at(-1), [{ op: 'set', path: ['sessionOverrides', 'pane-pick'], value: 'pstack' }]);
    assert.equal(checkedChoice(), 'pstack');
    assert.equal(dismissed.length, 4);
    const unchanged = writes.length;
    await click(choiceButton('pstack'));
    assert.equal(writes.length, unchanged, '点当前选择不写');
    assert.equal(dismissed.length, 5, '点当前选择也收起整个列表');
  } finally {
    await act(async () => { hostUser = previous; publishHost(); });
  }
});

await test('旧布尔会话选择仍读作开启或关闭', async () => {
  const previous = hostUser;
  try {
    await act(async () => {
      hostUser = { ...previous, sessionOverrides: { ...(previous.sessionOverrides ?? {}), 'legacy-on': true, 'legacy-off': false } };
      publishHost();
    });
    await renderPane({ sessionId: 'legacy-on' });
    assert.equal(checkedChoice(), 'judge');
    await renderPane({ sessionId: 'legacy-off' });
    assert.equal(checkedChoice(), 'off');
  } finally {
    await act(async () => { hostUser = previous; publishHost(); });
  }
});

await test('前一会话仍在保存时切换会话，旧 revision 被拒后可以重试', async () => {
  const { promise, resolve: releaseWrite } = Promise.withResolvers();
  const previous = hostUser;
  try {
    pauseWrite = promise;
    await renderPane({ sessionId: 'queued-a' });
    assert.equal(checkedChoice(), 'judge');
    await click(choiceButton('fixed'));
    assert.equal(choiceButton('fixed')?.disabled, true, '第一笔写入还未返回');
    await renderPane({ sessionId: 'queued-b' });
    assert.equal(choiceButton('fixed')?.disabled, false);
    await click(choiceButton('fixed'));
    assert.equal(choiceButton('fixed')?.disabled, true, '第二笔写入也已入队');
    await act(async () => {
      releaseWrite();
      await writeQueue;
    });
    assert.deepEqual(toggleFailures.splice(0), [zh['sessionToggle.failed']]);
    assert.equal(checkedChoice(), 'judge');
    await click(choiceButton('fixed'));
    assert.equal(checkedChoice(), 'fixed');
    await renderPane({ sessionId: 'queued-a' });
    assert.equal(checkedChoice(), 'fixed');
    assert.deepEqual(hostForm.getSnapshot().user.sessionOverrides, { 'queued-a': 'fixed', 'queued-b': 'fixed' });
  } finally {
    await act(async () => { hostUser = previous; publishHost(); });
  }
});

await test('继承配置变动后，旧 revision 的 unset 不会清掉会话选择', async () => {
  const previousBase = hostBase;
  const previousUser = hostUser;
  const { promise, resolve: releaseWrite } = Promise.withResolvers();
  try {
    await act(async () => {
      hostBase = { enabled: true };
      hostUser = { ...hostUser, enabled: true, sessionOverrides: { 'stale-unset': 'off' } };
      publishHost();
    });
    pauseWrite = promise;
    const earlier = hostForm.mutate([{ op: 'set', path: ['logEnabled'], value: true }]);
    await renderPane({ sessionId: 'stale-unset' });
    assert.equal(checkedChoice(), 'off');
    await click(choiceButton('judge'));
    await act(async () => {
      hostBase = { enabled: true, sessionOverrides: { 'stale-unset': 'off' } };
      hostRevision += 1;
      publishHost();
      releaseWrite();
      await writeQueue;
      assert.equal(await earlier, false);
    });
    assert.deepEqual(writes.at(-1), [{ op: 'unset', path: ['sessionOverrides', 'stale-unset'] }]);
    assert.deepEqual(toggleFailures.splice(0), [zh['sessionToggle.failed']]);
    assert.equal(hostForm.getSnapshot().user.sessionOverrides['stale-unset'], 'off');
    await click(choiceButton('judge'));
    assert.deepEqual(writes.at(-1), [{ op: 'set', path: ['sessionOverrides', 'stale-unset'], value: 'judge' }]);
    assert.equal(checkedChoice(), 'judge');
  } finally {
    releaseWrite();
    await act(async () => {
      await writeQueue;
      hostBase = previousBase;
      hostUser = previousUser;
      publishHost();
    });
  }
});

await test('会话设置仍在保存时，配置卡也能保存另一项设置', async () => {
  const { promise, resolve: releaseWrite } = Promise.withResolvers();
  const previous = hostUser;
  try {
    pauseWrite = promise;
    await renderPane({ sessionId: 'queued-with-card' });
    await click(choiceButton('fixed'));
    assert.equal(choiceButton('fixed')?.disabled, true, '会话设置还在写入');
    await render();
    const control = container.querySelector('input[aria-label="' + zh['switch.log.title'] + '"]');
    const before = control.checked;
    await click(control);
    assert.equal(exported.dispatchCardStore.getState().writing, 'logEnabled');
    await act(async () => {
      releaseWrite();
      await writeQueue;
    });
    assert.equal(hostForm.getSnapshot().value.sessionOverrides['queued-with-card'], 'fixed');
    assert.equal(hostForm.getSnapshot().value.logEnabled, !before, '配置卡的写入也应当落地');
    assert.deepEqual(exported.dispatchCardStore.getState().writeErrors, {});
  } finally {
    await act(async () => { hostUser = previous; publishHost(); });
  }
});

await test('正文开关按已保存的状态显示，拒绝写入只在日志区报错和重试', async () => {
  const logSettings = () => container.querySelector('[aria-labelledby="judge-log-settings-title"]');
  await act(async () => {
    hostUser = { ...hostUser, logEnabled: true, logDetails: true };
    publishHost();
  });
  rejectLogWrite = true;
  await click(logSettings().querySelector(`input[aria-label="${zh['switch.logDetails.title']}"]`));
  assert.equal(logSettings().querySelector(`input[aria-label="${zh['switch.logDetails.title']}"]`).checked, true);
  assert.ok(logSettings().querySelector('[role="alert"]'));
  assert.equal(judgeSection().querySelector('[role="alert"]'), null);
  rejectLogWrite = false;
  await click(buttonIn(logSettings(), zh['write.retry']));
  assert.equal(logSettings().querySelector('[role="alert"]'), null);
  assert.equal(logSettings().querySelector(`input[aria-label="${zh['switch.logDetails.title']}"]`).checked, false);
  assert.equal(hostForm.getSnapshot().value.logDetails, false);
});

await test('PStack 页签编辑 9 个角色席位并保存 pstackRoles', async () => {
  const tab = (label) => [...container.querySelectorAll('[role="tab"]')].find(node => node.textContent === label);
  const pstackTab = () => [...container.querySelectorAll('[role="tab"]')].find(node => node.textContent?.startsWith(zh['tab.pstack']));
  await click(tab(zh['tab.pstack']));
  const roles = () => [...container.querySelectorAll('.dsh-pstack-role')];
  assert.equal(roles().length, 9);
  const first = roles()[0];
  assert.equal(container.querySelector('.dsh-pstack-savebar'), null, '干净状态不显示保存栏');
  assert.equal(first.querySelectorAll('.dsh-pstack-seat').length, 0, '角色默认收起，先看用途和当前路线');
  assert.ok(first.textContent.includes(zh['pstack.role.feature-refactoring.name']));
  assert.ok(first.textContent.includes(zh['pstack.role.feature-refactoring.desc']));
  assert.ok(first.textContent.includes(zh['pstack.inherit']));
  assert.equal(first.querySelector('input[type="checkbox"]'), null, '继承父模型不再用开关表达');
  await click(buttonIn(first, zh['pstack.edit']));
  assert.equal(first.querySelectorAll('.dsh-pstack-seat').length, 1);
  assert.equal(first.querySelector('.dsh-pstack-role-summary'), null, '展开后不再重复显示路线摘要');
  assert.equal(first.querySelector('.dsh-pstack-seat-actions'), null, '单席位不显示移动和删除图标');
  const modelButton = first.querySelector(`button[aria-label*="${zh['pstack.model']}"]`);
  assert.match(modelButton?.getAttribute('aria-label') ?? '', new RegExp(zh['pstack.inherit']));
  await click(modelButton);
  const modelMenu = container.querySelector('[role="menu"]');
  const modelSearch = modelMenu.querySelector(`[aria-label="${zh['rows.modelSearch']}"]`);
  assert.ok(modelSearch, '模型菜单带搜索框');
  await type(modelSearch, 'does not exist');
  assert.equal(modelMenu.querySelectorAll('button[role="menuitem"]:not([data-menu-footer])').length, 0, '搜索时先隐藏父模型选项，便于显示无匹配');
  assert.ok(modelMenu.textContent.includes(zh['rows.modelSearchEmpty']));
  await type(modelSearch, '');
  const modelItems = [...modelMenu.querySelectorAll('button[role="menuitem"]')];
  assert.ok(modelItems.some(item => item.textContent === zh['pstack.inherit']), '模型菜单提供跟随父模型选项');
  const picked = modelItems.find(item => item.textContent === 'DeepSeek');
  assert.ok(picked, '模型菜单直接列出具体模型');
  await click(picked);
  assert.ok(first.querySelector(`button[aria-label*="${zh['pstack.effort']}"]`), '指定模型后才出现推理强度');
  const selectedModelButton = first.querySelector(`button[aria-label*="${zh['pstack.model']}"]`);
  assert.equal(selectedModelButton?.textContent, 'DeepSeek', 'PStack 模型按钮只显示模型名');
  assert.match(selectedModelButton?.getAttribute('title') ?? '', /Magpie/);
  assert.match(selectedModelButton?.getAttribute('aria-label') ?? '', /Magpie/);
  assert.equal(pstackTab()?.textContent, `${zh['tab.pstack']} · ${zh['pstack.unsavedShort']}`, '有草稿时页签显示未保存');
  assert.ok(container.querySelector('.dsh-pstack-savebar')?.textContent.includes(zh['pstack.unsaved']), '有草稿时出现保存栏');
  await click(buttonIn(first, zh['pstack.addSeat']));
  assert.equal(first.querySelectorAll('.dsh-pstack-seat').length, 2);
  assert.ok(first.querySelector('.dsh-pstack-seat-actions'), '多席位时才显示移动和删除图标');
  await click(tab(zh['tab.judgeConfig']));
  assert.equal(pstackTab()?.textContent, `${zh['tab.pstack']} · ${zh['pstack.unsavedShort']}`, '切走后未保存标记仍在');
  await click(pstackTab());
  const reopened = roles()[0];
  assert.equal(reopened.querySelectorAll('.dsh-pstack-seat').length, 0, '切换页签保留草稿但收起编辑区');
  assert.ok(reopened.textContent.includes(zh['pstack.seatCountMixed'].replace('{n}', '2').replace('{routed}', '1')));
  await click(buttonIn(reopened, zh['pstack.edit']));
  assert.equal(reopened.querySelectorAll('.dsh-pstack-seat').length, 2, '切换页签保留未保存草稿');
  await click(buttonByText(zh['pstack.save']));
  const last = writes.at(-1);
  assert.equal(last?.[0]?.path?.[0], 'pstackRoles');
  assert.equal(last[0].value['feature-refactoring'].length, 2);
  assert.equal(last[0].value['feature-refactoring'][0].inherit, false);
  assert.equal(last[0].value['feature-refactoring'][0].model, 'deepseek/deepseek-flash');
  assert.equal(last[0].value['feature-refactoring'][1].inherit, true);
  assert.ok(container.querySelector('.dsh-pstack-savebar')?.textContent.includes(zh['pstack.saved']), '保存后底部短暂显示已保存');
  assert.equal(pstackTab()?.textContent, zh['tab.pstack'], '保存后页签去掉未保存标记');
  await click(buttonByText(zh['pstack.reset']));
  assert.ok(buttonByText(zh['pstack.resetConfirm']), '恢复需要二次确认');
  await click(buttonIn(roles()[0], zh['pstack.collapse']));
  assert.ok(buttonByText(zh['pstack.reset']), '展开或收起角色会解除恢复确认');
  await click(buttonByText(zh['pstack.reset']));
  await click(buttonByText(zh['pstack.resetConfirm']));
  assert.equal(writes.at(-1)?.[0]?.value?.['feature-refactoring']?.length, 1, '确认恢复后直接保存默认席位');
  assert.equal(writes.at(-1)?.[0]?.value?.['feature-refactoring']?.[0]?.inherit, true);
  await click(tab(zh['tab.judgeConfig']));
});

await test('PStack 收起角色显示问题计数和修正入口', async () => {
  const previous = hostUser;
  try {
    const roles = defaultPstackRoles();
    roles['bug-fix'] = [{ inherit: false, provider: 'magpie', model: 'missing-model', effort: '' }];
    await act(async () => {
      hostUser = { ...previous, pstackRoles: roles };
      publishHost();
    });
    const tab = (label) => [...container.querySelectorAll('[role="tab"]')].find(node => node.textContent === label);
    await click(tab(zh['tab.pstack']));
    const role = [...container.querySelectorAll('.dsh-pstack-role')].find(node => node.querySelector('code')?.textContent === 'bug-fix');
    assert.ok(role);
    assert.equal(role.querySelector('.dsh-pstack-role-issue')?.textContent, zh['pstack.roleIssueCount'].replace('{n}', '1'));
    const fix = buttonIn(role, zh['pstack.reviewIssues']);
    assert.ok(fix, '收起角色直接提供修正入口');
    await click(fix);
    assert.equal(role.querySelectorAll('.dsh-pstack-seat').length, 1);
    assert.ok(role.querySelector('.dsh-pstack-issue')?.textContent.includes(zh['pstack.invalidModelUnavailable']));
    assert.equal(role.querySelector('.dsh-pstack-role-summary'), null, '展开后不再显示摘要');
  } finally {
    await act(async () => { hostUser = previous; publishHost(); });
  }
});

await act(async () => { reactRoot.unmount(); });
console.log(`${passed}/${total} passed`);
