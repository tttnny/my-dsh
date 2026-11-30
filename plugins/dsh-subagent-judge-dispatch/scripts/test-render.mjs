/**
 * 渲染自检：用真 react 把配置卡片画进 jsdom，锁住这次界面的四件事。
 *
 *   1. 没有保存按钮：试通在判断服务那节的标题行里，导入、导出、加一行按这个顺序排在
 *      任务类型那节的标题行右端；预览同时用到判断模型与类型清单，单独排在卡片最下面
 *      那一条栏里；行上只有「删掉」，没有「查看」；
 *   2. 文字格离开才写、开关拨了就写；行的问题写在编号列下方；
 *   3. 日志直接显示结果、原因、模型、推理等级、时间和耗时，可以筛选或刷新；
 *   4. 日志详情显示当时的类型、判断模型、步骤耗时和已保存的正文，兼容旧记录。
 *
 * `@deepseek-ai/dsh-client-ui-primitives` 是替身：真组件是浏览器里的 ESM、带 .css
 * 导入，Node 里跑不起来。替身只把 children 与 aria 原样渲染，所以这里验的是本插件
 * 自己的视图结构；真组件的外观与浮层定位要在浏览器里看（`tools/gui-shot.mjs`）。
 *
 * 跑法：node scripts/test-render.mjs
 */
import assert from 'node:assert/strict';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

import { installDom, loadClientBundle, primitivesStub } from '../../../tools/lib/dom-harness.mjs';

const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'));

const dom = installDom(JSDOM, { storage: true, raf: true });
const { createElement, act } = await import('react');
const { createRoot } = await import('react-dom/client');

/** 宿主返回的最新记录，覆盖三种结果和没有状态的旧记录。 */
const ENTRIES = [
  {
    id: '7fdfd285-55ac-4d3d-af7f-af08adb24769',
    status: 'applied',
    stage: 'apply',
    typeId: 3,
    matchedTypeId: 3,
    typeDescription: '执行任务并验证结果',
    taskText: '运行测试。\n记录输出。',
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

/** 剪贴板替身：记下最后一次写进去的文本，写成功与否由 `clipboardWorks` 决定。 */
const clipboard = { text: null };
let clipboardWorks = true;

/** ui-primitives 替身：只还原本测试关心的渲染结果。 */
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
  Button: ({ children, variant, size, icon, ...attributes }) => createElement(
    'button',
    { type: 'button', ...attributes },
    children,
  ),
  Switch: ({ checked, onChange, label, disabled }) => createElement('input', {
    type: 'checkbox',
    checked,
    disabled,
    'aria-label': label,
    onChange: (event) => onChange(event.target.checked),
  }),
  Tag: ({ children }) => createElement('span', null, children),
  CodeBlock: ({ code }) => createElement('pre', { 'data-code': code }, code),
  SegmentedTabs: ({ items, value, onChange }) => createElement(
    'div',
    { role: 'tablist' },
    items.map((item) => createElement(
      'button',
      { key: item.value, type: 'button', role: 'tab', 'aria-selected': item.value === value, onClick: () => onChange(item.value) },
      item.label,
    )),
  ),
  // 真 Menu 把 anchor 渲染在原处、展开时把行挂到浮层上；替身把展开的行渲染在
  // anchor 后面，让「点开选一项」这条路径在 Node 里也走得通。
  Menu: ({ anchor, open, items = [], onSelect }) => createElement(
    'div',
    { className: 'menu-stub' },
    anchor,
    open
      ? createElement(
        'div',
        { role: 'menu' },
        items.filter((item) => item.type !== 'label').map((item) => createElement(
          'button',
          { key: item.id, type: 'button', onClick: () => onSelect?.(item.id) },
          item.label,
        )),
      )
      : null,
  ),
});

const exported = await loadClientBundle({ root, primitives });

/** 表单替身保留宿主的写入队列、revision 检查和会话配置的分层。 */
let hostBase = {};
let allowed = {
  enabled: true,
  allowedModels: [
    { provider: 'magpie', model: 'deepseek/deepseek-flash' },
    { provider: 'magpie', model: 'plain' },
    { provider: 'magpie', model: 'unlisted' },
    { provider: 'a6api', model: 'kimi-k3' },
  ],
};
const allowedListeners = new Set();
function publishAllowed(patch) {
  allowed = { ...allowed, ...patch };
  for (const listener of allowedListeners) listener();
}
const allowedForm = {
  getSnapshot: () => ({ status: 'ready', value: allowed, writable: false }),
  subscribe: listener => { allowedListeners.add(listener); return () => allowedListeners.delete(listener); },
};
let hostUser = {
  logEnabled: true,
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

/** 本测试直接拿座位组件来画，不关心注册细节。 */
const registrations = [];
/** 插件页导航替身：记下「回到插件页列表」被叫了几次。 */
const ctx = {
  effect: (fn) => { fn(); return () => {} },
  inject: (_names, fn) => { fn(ctx); return () => {} },
  slots: {
    inject: (_key, register) => { register(); return () => {} },
    register: (options, component) => { registrations.push({ options, component }); return () => {} },
  },
  configForms: {
    get: name => name === 'subagent-model-selection-settings' ? allowedForm : hostForm,
    whileServed: (_namespaces, register) => register(new Set()),
  },
  remote: {
    session: { modelCatalog: async () => ({ ok: true, value: { groups: [
      { id: 'magpie', name: 'Magpie', models: [
        { id: 'deepseek/deepseek-flash', name: 'DeepSeek', reasoning: { efforts: [{ id: 'low' }, { id: 'default' }] } },
        { id: 'plain', name: 'Plain model' },
      ] },
      { id: 'a6api', name: 'A6 API', models: [
        { id: 'kimi-k3', name: 'Kimi', reasoning: { efforts: [{ id: 'high' }] } },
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

let logResponse = async () => new Response(JSON.stringify({ ok: true, entries: ENTRIES }), { status: 200 });
let sampleResponse = { ok: true, route: { model: 'fake-model', provider: 'sample-provider' }, typeId: 1 };
const serviceCalls = [];
globalThis.fetch = async (url, init) => {
  if (String(url).endsWith('/log')) return logResponse();
  if (String(url).endsWith('/probe')) return Response.json({ ok: true, latencyMs: 7 });
  if (String(url).endsWith('/preview') || String(url).endsWith('/sample')) {
    const input = init?.body ? JSON.parse(init.body) : {};
    serviceCalls.push({ url, input });
    return String(url).endsWith('/preview') ? Response.json({ ok: true, preview: JSON.stringify(input) })
      : Response.json(sampleResponse);
  }
  return new Response(JSON.stringify({ ok: true }), { status: 200 });
};

const container = document.createElement('div');
document.body.appendChild(container);
const reactRoot = createRoot(container);
const Card = seat.component;
/** 座位上的 `t`：用插件自己的字典，验的是读者真会看到的那句话。 */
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
/** 两节各有一颗「导入」「导出」，按节找按钮，别拿 DOM 顺序当依据。 */
const buttonIn = (root, text) => [...(root?.querySelectorAll('button') ?? [])]
  .find((node) => node.textContent?.trim() === text);
const judgeSection = () => container.querySelector('[aria-labelledby="judge-connection-title"]');
const rowsSection = () => container.querySelector('[aria-labelledby="judge-rules-title"]');
const sampleSection = () => container.querySelector('[aria-labelledby="judge-sample-title"]');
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

/**
 * 往受控输入框里打字。
 *
 * React 记着上一次渲染时节点上的值，直接赋 `node.value` 会被它当成「没变」而
 * 丢掉这次 input；走原型上的原生 setter 赋值，React 读到的是真的变化。
 */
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

await test('配置页默认开关初始打开，点击立即写入原有 enabled 字段', async () => {
  const control = container.querySelector(`input[aria-label="${zh['switch.rewrite.title']}"]`);
  assert.equal(control?.checked, true);
  await click(control);
  assert.equal(control.checked, false);
  assert.deepEqual(writes.at(-1), [{ op: 'set', path: ['enabled'], value: false }]);
  await click(control);
  assert.equal(control.checked, true);
});

await test('配置、规则与试判各有对应操作，继续自动保存', () => {
  assert.equal(buttonByText('保存'), undefined);
  assert.ok(buttonIn(judgeSection(), zh['transfer.judge']));
  assert.ok(buttonIn(judgeSection(), zh['judge.probe']));
  assert.ok(buttonIn(rowsSection(), zh['transfer.rows']));
  assert.ok(buttonIn(rowsSection(), zh['rows.add']));
  assert.ok(buttonIn(sampleSection(), zh['preview.open']));
  assert.ok(buttonIn(sampleSection(), zh['sample.send']));
  assert.ok(judgeSection().textContent.includes(zh['judge.notTested']));
  assert.ok(judgeSection().textContent.includes(zh['write.saved']));
});

await test('页首先提示官方授权没开，开启后显示实际可用规则数', async () => {
  const status = () => container.querySelector(`[aria-label="${zh['ready.label']}"]`).textContent;
  await act(async () => { publishAllowed({ enabled: false }); });
  assert.ok(status().includes(zh['ready.authorization.disabled']));
  assert.ok(buttonIn(sampleSection(), zh['sample.send']).disabled);
  await act(async () => { publishAllowed({ enabled: true }); });
  assert.ok(status().includes(zh['ready.ready']));
  assert.ok(status().includes('1 条规则中有 1 条可用'));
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

await test('试通结果放在按钮旁，修改连接后标记过期', async () => {
  await click(buttonIn(judgeSection(), zh['judge.probe']));
  assert.match(judgeSection().textContent, /连上了.*7/);
  assert.ok(judgeSection().querySelector('time[datetime]'));
  const input = document.getElementById('judge-service-model');
  await type(input, 'next-judge');
  assert.ok(judgeSection().textContent.includes(zh['judge.testStale']));
  await type(input, 'bailian-decision/decision-model-preview');
});

await test('样例先预览同一份正文与标签，点击发送才试判', async () => {
  await type(document.getElementById('judge-sample-label'), '只读检查');
  await type(document.getElementById('judge-sample-text'), '核对一份样例');
  assert.match(sampleSection().textContent, /http:\/\/typed\.invalid/);
  await click(buttonIn(sampleSection(), zh['preview.open']));
  assert.equal(serviceCalls.length, 1);
  assert.equal(serviceCalls[0].input.label, '只读检查');
  assert.equal(serviceCalls[0].input.task, '核对一份样例');
  assert.match(document.querySelector('[role="dialog"] pre').textContent, /核对一份样例/);
  await click([...document.querySelectorAll('[role="dialog"] button')][0]);
  await click(buttonIn(sampleSection(), zh['sample.send']));
  assert.equal(serviceCalls.length, 2);
  assert.deepEqual(serviceCalls[1].input, { task: '核对一份样例', label: '只读检查', expectedOrigin: 'http://typed.invalid' });
  assert.match(sampleSection().textContent, /fake-model/);
  await type(document.getElementById('judge-sample-text'), '另一份样例');
  assert.doesNotMatch(sampleSection().textContent, /fake-model/);
});

await test('旧推理等级标作不可用时仍能试判并看到宿主给出的原因', async () => {
  const originalRows = hostUser.rows;
  const originalResponse = sampleResponse;
  try {
    await act(async () => {
      hostUser = { ...hostUser, rows: [{ ...originalRows[0], effort: 'retired-effort' }] };
      publishHost();
    });
    sampleResponse = { ok: false, reason: 'unavailable-route' };
    assert.match(container.querySelector(`[aria-label="${zh['ready.label']}"]`).textContent, /0 条可用/);
    assert.equal(buttonIn(sampleSection(), zh['sample.send']).disabled, false);
    await click(buttonIn(sampleSection(), zh['sample.send']));
    assert.ok(sampleSection().textContent.includes(zh['reason.unavailable-route']));
  } finally {
    sampleResponse = originalResponse;
    await act(async () => { hostUser = { ...hostUser, rows: originalRows }; publishHost(); });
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
  assert.ok(rows[0].querySelector('.dsh-judge-rule-id').textContent.includes(stableId));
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
  // 导入即写入：文档里那一份 rows 就是粘进来的两条。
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
  const down = buttonIn(first, zh['rows.moveDown']);
  down.focus();
  await click(down);
  assert.deepEqual(writes.at(-1)[0].value.map(row => [row.description, row.enabled]), [['跑测试', true], ['评审代码', false]]);
  assert.equal(document.activeElement, buttonIn(getRows()[1], zh['rows.moveUp']));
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

  await click(buttonByText(zh['rows.importCancel']));
  assert.equal(container.querySelector('textarea.dsh-judge-paste'), null, '取消之后弹窗关掉');
});

await test('强度菜单将模型默认与适配器的 default 档位分开，非推理模型也能选择默认', async () => {
  const firstRow = () => container.querySelector('.dsh-judge-rule');
  const field = () => firstRow().querySelector('button.dsh-judge-rule-effort');
  const value = () => field().querySelector('.dsh-judge-rule-choice-value').textContent;
  const saved = () => hostForm.getSnapshot().value.rows[0];
  const choose = async (label) => {
    await click(field());
    await click(buttonIn(field().closest('.dsh-judge-rule-field'), label));
  };

  await choose(zh['rows.useDefaultEffort']);
  assert.equal(saved().useDefaultEffort, true);
  assert.equal(saved().effort, '');
  assert.equal(value(), zh['rows.effortDefault']);

  await choose('default');
  assert.equal(Object.hasOwn(saved(), 'useDefaultEffort'), false);
  assert.equal(saved().effort, 'default');
  assert.equal(value(), 'default');

  await click(firstRow().querySelector('.dsh-judge-rule-model'));
  await click(buttonIn(firstRow(), 'magpie/plain'));
  assert.equal(saved().model, 'plain');
  assert.ok(firstRow().textContent.includes(zh['rows.hintNoEffort']), '未选强度时说明原因');
  assert.equal(firstRow().querySelector('.dsh-judge-rule-number'), null);
  await choose(zh['rows.useDefaultEffort']);
  assert.equal(saved().useDefaultEffort, true);
  assert.equal(firstRow().querySelector('.dsh-judge-rule-number')?.textContent, '类型 1');
});

await test('模型目录缺少该路线时还能手填强度或选择模型默认', async () => {
  const firstRow = () => container.querySelector('.dsh-judge-rule');
  const field = () => firstRow().querySelector('input.dsh-judge-rule-effort');
  const saved = () => hostForm.getSnapshot().value.rows[0];
  const choose = async (label) => {
    await click(firstRow().querySelector(`button[aria-label="${zh['rows.effortChoices']} 1"]`));
    await click(buttonIn(field().closest('.dsh-judge-rule-field'), label));
  };

  await click(firstRow().querySelector('.dsh-judge-rule-model'));
  await click(buttonIn(firstRow(), 'magpie/unlisted'));
  assert.equal(saved().useDefaultEffort, true, '换模型后继续使用该模型的默认值');
  assert.equal(field().readOnly, true);
  await choose(zh['rows.effortPlaceholder']);
  assert.equal(field().readOnly, false);
  await type(field(), 'catalogue-unknown-effort');
  await act(async () => { field().dispatchEvent(new dom.window.FocusEvent('focusout', { bubbles: true })); });
  assert.equal(saved().effort, 'catalogue-unknown-effort');
  assert.equal(firstRow().textContent.includes(zh['rows.hintEffortUnavailable']), false);
  await choose(zh['rows.useDefaultEffort']);
  assert.equal(saved().useDefaultEffort, true);
});

const logPanel = () => container.querySelector('.dsh-judge-log-panel');
const logRows = () => [...logPanel().querySelectorAll('[role="row"][data-result]')];
const logDialog = () => document.querySelector('[role="dialog"]');
const logFact = (key) => [...logDialog().querySelectorAll('.dsh-judge-log-facts > div')]
  .find((section) => section.querySelector('dt').textContent === zh[key])?.querySelector('dd');
const formatMs = (value) => zh.ms.replace('{value}', String(value));
const logOk = (entries) => new Response(JSON.stringify({ ok: true, entries }), { status: 200 });
const appliedTypeKey = '74346857-f5d9-4e48-8e57-f5fce934ae80';
const keptTypeKey = '866a58f2-9781-4dac-bf42-49f24e926732';

await test('日志首次读取时给出状态，读到后显示最近 10 条的范围', async () => {
  const pending = Promise.withResolvers();
  logResponse = () => pending.promise;
  await click([...container.querySelectorAll('[role="tab"]')].find((node) => node.textContent === zh['tab.log']));
  assert.equal(logPanel().querySelector('.dsh-judge-log-message[role=status]')?.textContent, zh['log.loading']);
  assert.equal(buttonIn(logPanel(), zh['log.refreshing'])?.disabled, true);
  await act(async () => pending.resolve(logOk([
    { ...ENTRIES[0], typeKey: appliedTypeKey },
    { ...ENTRIES[1], matchedTypeKey: keptTypeKey },
    ...ENTRIES.slice(2),
  ])));
  assert.ok(logPanel().textContent.includes('最近 10 条'));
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
  assert.match(clipboard.text, /judgements\.json.*最近 100 条/);
  assert.ok(!clipboard.text.includes(ENTRIES[0].taskText));
  assert.ok(!clipboard.text.includes(appliedTypeKey));
});

await test('日志把提供方、推理等级、时间和耗时分到各自的表格列', () => {
  const [applied, kept, legacyFallback, skipped, legacyApplied] = logRows();
  assert.deepEqual([...logPanel().querySelectorAll('[role="columnheader"]')].map(cell => cell.textContent),
    ['结果', '原因', '模型', '提供方', '推理等级', '时间', '耗时', '详情']);
  const values = row => [...row.querySelectorAll('[role="cell"]')].map(cell => cell.lastChild.textContent);
  assert.equal(values(applied)[0], '已应用规则');
  assert.equal(values(kept)[0], zh['log.result.kept']);
  assert.equal(values(skipped)[0], zh['log.result.skipped']);
  assert.equal(exported.__dictionaries.en['log.result.applied'], 'Rule applied');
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

await test('三个结果筛选都包含相符的旧记录', async () => {
  for (const [result, count] of [['applied', 2], ['kept', 2], ['skipped', 1]]) {
    const filter = buttonIn(logPanel(), result === 'applied' ? '已应用规则' : zh[`log.result.${result}`]);
    await click(filter);
    assert.equal(filter.getAttribute('aria-pressed'), 'true');
    assert.deepEqual(logRows().map((row) => row.dataset.result), Array(count).fill(result));
  }
  await click(buttonIn(logPanel(), zh['log.filterAll']));
  assert.equal(logRows().length, ENTRIES.length);
});

await test('详情显示当时的类型与规则标识、判断模型、正文和步骤耗时，关闭后回到详情按钮', async () => {
  const detailButton = buttonIn(logRows()[0], zh['log.detailButton']);
  await click(detailButton);
  assert.equal(logDialog()?.getAttribute('data-title'), zh['log.detailTitle']);
  assert.equal(logFact('log.detailModel')?.textContent, ENTRIES[0].metrics.judgeModel);
  assert.equal(logFact('log.detailType')?.textContent, `当时的类型 3${ENTRIES[0].typeDescription}`);
  assert.equal(logFact('log.detailTypeKey')?.textContent, appliedTypeKey);
  assert.equal(logFact('log.detailReason')?.textContent, '匹配类型 3');
  assert.equal(logFact('log.detailTask')?.textContent, ENTRIES[0].taskText);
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

const { options: menuSeat, component: MenuToggle } = registrations.find(entry => entry.options.name === 'conversation.input.model.options');
const toggleFailures = [];
const menuProps = {
  ...menuSeat.inject(), t, sessionId: 'session-a', locked: false,
  reportFailure: (message) => toggleFailures.push(message),
  useSession: (select) => select({ subagent: null }),
  useSessions: (select) => select({ byId: {} }),
};
const renderMenu = async (overrides) => {
  await act(async () => { reactRoot.render(createElement(MenuToggle, { ...menuProps, ...overrides })); });
};
const toggle = () => container.querySelector(`input[aria-label="${zh['sessionToggle.label']}"]`);

await test('只有根会话显示开关，保存单个会话的选择并允许回到默认值', async () => {
  await renderMenu();
  assert.equal(toggle()?.checked, true);
  await click(toggle());
  assert.equal(toggle()?.checked, false);
  assert.deepEqual(writes.at(-1), [{ op: 'set', path: ['sessionOverrides', 'session-a'], value: false }]);
  await renderMenu({ sessionId: 'session-b' });
  assert.equal(toggle()?.checked, true);
  await renderMenu({ useSession: (select) => select({ subagent: {} }) });
  assert.equal(toggle(), null);
  await renderMenu({ useSessions: (select) => select({ byId: { 'session-a': { origin: 'subagent' } } }) });
  assert.equal(toggle(), null);
  await renderMenu();
  assert.equal(toggle()?.checked, false);
  await click(toggle());
  assert.equal(toggle()?.checked, true);
  assert.deepEqual(writes.at(-1), [{ op: 'unset', path: ['sessionOverrides', 'session-a'] }]);
});

await test('会话继承了与默认值相反的设置时，开关仍能切到选中的状态', async () => {
  const previousBase = hostBase;
  const previousUser = hostUser;
  hostBase = { enabled: false, sessionOverrides: { inherited: true, 'other-inherited': true } };
  hostUser = { ...hostUser, enabled: false, sessionOverrides: { 'other-override': true } };
  try {
    await act(async () => { publishHost(); });
    await renderMenu({ sessionId: 'inherited' });
    assert.equal(toggle()?.checked, true);
    await click(toggle());
    assert.deepEqual(toggleFailures, []);
    assert.equal(toggle()?.checked, false, '宿主接受写入后应当显示用户选中的关闭');
    assert.deepEqual(hostForm.getSnapshot().value.sessionOverrides, {
      inherited: false, 'other-inherited': true, 'other-override': true,
    });
  } finally {
    hostBase = previousBase;
    hostUser = previousUser;
    await act(async () => { publishHost(); });
  }
});

await test('前一会话仍在保存时切换会话，两次开关选择都能保存', async () => {
  const { promise, resolve: releaseWrite } = Promise.withResolvers();
  pauseWrite = promise;
  await renderMenu({ sessionId: 'queued-a' });
  assert.equal(toggle()?.checked, true);
  await click(toggle());
  assert.equal(toggle()?.disabled, true, '第一笔写入还未返回');
  await renderMenu({ sessionId: 'queued-b' });
  assert.equal(toggle()?.disabled, false);
  await click(toggle());
  assert.equal(toggle()?.disabled, true, '第二笔写入也已入队');
  await act(async () => {
    releaseWrite();
    await writeQueue;
  });
  assert.deepEqual(toggleFailures, []);
  assert.equal(toggle()?.checked, false);
  await renderMenu({ sessionId: 'queued-a' });
  assert.equal(toggle()?.checked, false);
  assert.deepEqual(hostForm.getSnapshot().user.sessionOverrides, { 'queued-a': false, 'queued-b': false });
});

await test('会话设置仍在保存时，配置卡也能保存另一项设置', async () => {
  const { promise, resolve: releaseWrite } = Promise.withResolvers();
  pauseWrite = promise;
  await renderMenu({ sessionId: 'queued-with-card' });
  await click(toggle());
  assert.equal(toggle()?.disabled, true, '会话设置还在写入');
  await render();
  await click([...container.querySelectorAll('[role="tab"]')].find(tab => tab.textContent === zh['tab.log']));
  const control = container.querySelector(`input[aria-label="${zh['switch.log.title']}"]`);
  const before = control.checked;
  await click(control);
  assert.equal(exported.dispatchCardStore.getState().writing, 'logEnabled');
  await act(async () => {
    releaseWrite();
    await writeQueue;
  });
  assert.equal(hostForm.getSnapshot().value.sessionOverrides['queued-with-card'], false);
  assert.equal(hostForm.getSnapshot().value.logEnabled, !before, '配置卡的写入也应当落地');
  assert.deepEqual(exported.dispatchCardStore.getState().writeErrors, {});
});

await test('正文开关按已保存的状态显示，拒绝写入只在日志区报错和重试', async () => {
  const logSettings = () => container.querySelector('[aria-labelledby="judge-log-settings-title"]');
  const tab = (label) => [...container.querySelectorAll('[role="tab"]')].find(node => node.textContent === label);
  await act(async () => {
    hostUser = { ...hostUser, logEnabled: true, logDetails: true };
    publishHost();
  });
  rejectLogWrite = true;
  await click(logSettings().querySelector(`input[aria-label="${zh['switch.logDetails.title']}"]`));
  assert.equal(logSettings().querySelector(`input[aria-label="${zh['switch.logDetails.title']}"]`).checked, true);
  assert.ok(logSettings().querySelector('[role="alert"]'));
  await click(tab(zh['tab.design']));
  assert.equal(judgeSection().querySelector('[role="alert"]'), null);
  await click(tab(zh['tab.log']));
  rejectLogWrite = false;
  await click(buttonIn(logSettings(), zh['write.retry']));
  assert.equal(logSettings().querySelector('[role="alert"]'), null);
  assert.equal(logSettings().querySelector(`input[aria-label="${zh['switch.logDetails.title']}"]`).checked, false);
  assert.equal(hostForm.getSnapshot().value.logDetails, false);
});

await act(async () => { reactRoot.unmount(); });
console.log(`${passed}/${total} passed`);
