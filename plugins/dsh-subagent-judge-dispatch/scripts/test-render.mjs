import assert from 'node:assert/strict';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

import { installDom, loadClientBundle, primitivesStub } from '../../../tools/lib/dom-harness.mjs';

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
  IconChevronDownOutlineRegular: () => createElement('span', { 'data-host-chevron': '' }),
  Button: ({ children, variant, size, icon, ...attributes }) => createElement(
    'button',
    { type: 'button', 'data-host-button-variant': variant, 'data-host-button-size': size ?? 'md', ...attributes },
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
const ctx = {
  effect: (fn) => { fn(); return () => {} },
  inject: (_names, fn) => { fn(ctx); return () => {} },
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
        { id: 'deepseek/deepseek-flash', name: 'DeepSeek', reasoning: { efforts: [{ id: 'low' }, { id: 'default' }] } },
        { id: 'plain', name: 'Plain model' },
      ] },
      { id: 'a6api', name: 'A6 API', models: [
        { id: 'kimi-k3', name: 'Kimi', reasoning: { efforts: [{ id: 'high' }] } },
        { id: 'proxy/flash', name: 'DeepSeek', reasoning: { efforts: [{ id: 'high' }] } },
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
let probeResponse = { ok: true, latencyMs: 7 };
let sampleResponse = { ok: true, route: { model: 'fake-model', provider: 'sample-provider' }, typeId: 1 };
const serviceCalls = [];
globalThis.fetch = async (url, init) => {
  if (String(url).endsWith('/log')) return logResponse();
  if (String(url).endsWith('/probe')) return Response.json(probeResponse);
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

await test('模型选择策略默认任务类型优先，切换后仅保存策略', async () => {
  const control = judgeSection().querySelector('button.dsh-judge-mode-trigger');
  assert.ok(control, '模型选择策略应使用宿主按钮');
  assert.equal(control.dataset.hostButtonVariant, 'outline');
  assert.equal(control.dataset.hostButtonSize, 'md');
  assert.ok(control.querySelector('[data-host-chevron]'), '模型选择策略应使用宿主箭头图标');
  assert.equal(control.textContent, zh['takeoverMode.force']);
  assert.equal(control.getAttribute('aria-haspopup'), 'menu');
  for (const mode of ['when-unspecified', 'force']) {
    await click(control);
    assert.equal(control.getAttribute('aria-expanded'), 'true');
    const menu = judgeSection().querySelector('[role="menu"]');
    assert.ok(menu, '模型选择策略应使用宿主菜单');
    assert.equal(menu.dataset.hostMenuPortal, 'true');
    assert.equal(menu.dataset.hostMenuAutofocus, 'true');
    assert.equal(menu.dataset.hostMenuMatchWidth, 'false', '菜单应按选项内容定宽');
    const selected = menu.dataset.hostMenuSelection;
    assert.equal(control.textContent, zh[`takeoverMode.${selected}`]);
    await click(buttonIn(menu, zh[`takeoverMode.${mode}`]));
    assert.equal(control.getAttribute('aria-expanded'), 'false');
    assert.equal(control.textContent, zh[`takeoverMode.${mode}`]);
    assert.ok(document.activeElement === control, '选择后焦点应回到模型选择策略按钮');
    assert.deepEqual(writes.at(-1), [{ op: 'set', path: ['takeoverMode'], value: mode }]);
  }
});

await test('固定模式显示独立模型选择，选中后写入 fixedRoute 并隐藏试判', async () => {
  const control = judgeSection().querySelector('button.dsh-judge-mode-trigger');
  await click(control);
  await click(buttonIn(judgeSection(), zh['takeoverMode.fixed']));
  assert.equal(control.textContent, zh['takeoverMode.fixed']);
  assert.ok(judgeSection().textContent.includes(zh['fixedModel.desc']));

  const fixed = () => judgeSection().querySelector('.dsh-judge-fixed-model');
  assert.ok(fixed(), '固定模式应显示固定模型选择');
  assert.equal(judgeSection().querySelector('input[aria-label="' + zh['judge.endpoint'] + '"]'), null, '固定模式不显示判断服务地址');
  assert.equal(buttonIn(judgeSection(), zh['judge.probe']), undefined, '固定模式不显示判断服务试通');
  await click(fixed().querySelector('.dsh-judge-rule-model'));
  await click(buttonIn(fixed(), 'Kimi'));
  assert.equal(hostForm.getSnapshot().value.fixedRoute.provider, 'a6api');
  assert.equal(hostForm.getSnapshot().value.fixedRoute.model, 'kimi-k3');

  await click(fixed().querySelector('.dsh-judge-rule-effort'));
  await click(buttonIn(fixed(), 'high'));
  assert.equal(hostForm.getSnapshot().value.fixedRoute.effort, 'high');
  assert.equal(container.querySelector('[aria-labelledby="judge-rules-title"]'), null, '固定模式不显示任务类型');
  assert.equal(container.querySelector('[aria-labelledby="judge-sample-title"]'), null, '固定模式不显示试判');

  await click(control);
  await click(buttonIn(judgeSection(), zh['takeoverMode.force']));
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

await test('没读取官方授权也能按 DSH 模型目录显示可用规则数', () => {
  const status = () => container.querySelector(`[aria-label="${zh['ready.label']}"]`).textContent;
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

await test('试通失败时显示本地化原因和上游 HTTP 状态', async () => {
  const original = probeResponse;
  try {
    probeResponse = { ok: false, latencyMs: 17, reason: 'rate-limited', httpStatus: 429 };
    await click(buttonIn(judgeSection(), zh['judge.probe']));
    assert.ok(judgeSection().textContent.includes(zh['reason.rate-limited']));
    assert.match(judgeSection().textContent, /HTTP 429/);
  } finally {
    probeResponse = original;
  }
});

await test('样例先预览同一份正文与标签，点击发送才试判', async () => {
  await type(document.getElementById('judge-sample-label'), '只读检查');
  await type(document.getElementById('judge-sample-text'), '核对一份样例');
  const disclosure = sampleSection().querySelector('#judge-sample-disclosure');
  assert.deepEqual([...disclosure.querySelectorAll('p')].map(line => line.textContent), [
    '样例正文、任务标签及可用规则会发送到 http://typed.invalid。',
    '试判验证进程内子代理的候选模型。试判不会派出子代理或写日志。',
  ]);
  assert.equal(buttonIn(sampleSection(), zh['sample.send']).getAttribute('aria-describedby'), disclosure.id);
  await click(buttonIn(sampleSection(), zh['preview.open']));
  assert.equal(serviceCalls.length, 1);
  assert.equal(serviceCalls[0].input.label, '只读检查');
  assert.equal(serviceCalls[0].input.task, '核对一份样例');
  assert.match(document.querySelector('[role="dialog"] pre').textContent, /核对一份样例/);
  await click([...document.querySelectorAll('[role="dialog"] button')][0]);
  await click(buttonIn(sampleSection(), zh['sample.send']));
  assert.equal(serviceCalls.length, 2);
  assert.deepEqual(serviceCalls[1].input, { task: '核对一份样例', label: '只读检查', expectedOrigin: 'http://typed.invalid' });
  assert.equal(sampleSection().querySelector('[role="status"] strong').textContent, '进程内子代理可以使用此模型');
  assert.match(sampleSection().textContent, /fake-model/);
  await type(document.getElementById('judge-sample-text'), '另一份样例');
  assert.doesNotMatch(sampleSection().textContent, /fake-model/);
});

await test('样例发送前仅展示 HTTP(S) origin，拒绝内含凭据或非 HTTP(S) 的地址', async () => {
  const input = document.getElementById('judge-service-address');
  const previous = input.value;
  const send = () => buttonIn(sampleSection(), zh['sample.send']);
  const disclosure = () => sampleSection().querySelector('#judge-sample-disclosure').textContent;
  try {
    await type(input, 'https://example.invalid:8443/private?token=hidden#fragment');
    assert.match(disclosure(), /https:\/\/example\.invalid:8443。/);
    assert.doesNotMatch(disclosure(), /private|token|hidden|fragment/);
    for (const address of ['https://user:secret@example.invalid', 'file:///private']) {
      await type(input, address);
      assert.ok(send().disabled);
      assert.ok(disclosure().includes(zh['sample.destinationMissing']));
      assert.doesNotMatch(disclosure(), /user|secret|private/);
    }
  } finally {
    await type(input, previous);
  }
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
  await click(buttonIn(firstRow(), 'Plain model'));
  assert.equal(saved().model, 'plain');
  assert.ok(firstRow().textContent.includes(zh['rows.hintNoEffort']), '未选强度时说明原因');
  assert.equal(firstRow().querySelector('.dsh-judge-rule-number'), null);
  await choose(zh['rows.useDefaultEffort']);
  assert.equal(saved().useDefaultEffort, true);
  assert.equal(firstRow().querySelector('.dsh-judge-rule-number')?.textContent, '类型 1');
});

await test('目录缺少已保存路线时保留其模型和强度，仍可选择替代模型', async () => {
  const firstRow = () => container.querySelector('.dsh-judge-rule');
  const field = () => firstRow().querySelector('input.dsh-judge-rule-effort');
  const saved = () => hostForm.getSnapshot().value.rows[0];
  const choose = async (label) => {
    await click(firstRow().querySelector(`button[aria-label="${zh['rows.effortChoices']} 1"]`));
    await click(buttonIn(field().closest('.dsh-judge-rule-field'), label));
  };

  await act(async () => {
    hostUser = { ...hostUser, rows: [{ ...hostUser.rows[0], provider: 'retired-provider', model: 'retired-model' }] };
    publishHost();
  });
  assert.match(firstRow().querySelector('.dsh-judge-rule-model').textContent, /retired-model · retired-provider/);
  assert.ok(firstRow().textContent.includes(zh['rows.hintModelUnavailable']));
  assert.equal(saved().useDefaultEffort, true);
  assert.equal(field().readOnly, true);
  await choose(zh['rows.effortPlaceholder']);
  assert.equal(field().readOnly, false);
  await type(field(), 'catalogue-unknown-effort');
  await act(async () => { field().dispatchEvent(new dom.window.FocusEvent('focusout', { bubbles: true })); });
  assert.equal(saved().provider, 'retired-provider');
  assert.equal(saved().model, 'retired-model');
  assert.equal(saved().effort, 'catalogue-unknown-effort');
  assert.equal(firstRow().textContent.includes(zh['rows.hintEffortUnavailable']), false);
  await choose(zh['rows.useDefaultEffort']);
  assert.equal(saved().useDefaultEffort, true);
  await click(firstRow().querySelector('.dsh-judge-rule-model'));
  assert.doesNotMatch(firstRow().querySelector('[role=menu]').textContent, /retired-model/);
  await click(buttonIn(firstRow(), 'Plain model'));
  assert.equal(saved().model, 'plain');
  assert.equal(saved().useDefaultEffort, true, '换模型后继续使用该模型的默认值');
});

const logPanel = () => container.querySelector('.dsh-judge-log-panel');
const logRows = () => [...logPanel().querySelectorAll('[role="row"][data-result]')];
const logDialog = () => document.querySelector('[role="dialog"]');
const logFact = (key) => [...logDialog().querySelectorAll('.dsh-judge-log-facts > div')]
  .find((section) => section.querySelector('dt').textContent === zh[key])?.querySelector('dd');
const formatMs = (value) => zh.ms.replace('{value}', String(value));
const logOk = (entries, recovered = false) => new Response(JSON.stringify({ ok: true, entries, recovered }), { status: 200 });
const appliedTypeKey = '74346857-f5d9-4e48-8e57-f5fce934ae80';
const keptTypeKey = '866a58f2-9781-4dac-bf42-49f24e926732';

await test('日志首次读取时给出状态，读到后显示最近 10 条的范围和恢复提示', async () => {
  const pending = Promise.withResolvers();
  logResponse = () => pending.promise;
  await click([...container.querySelectorAll('[role="tab"]')].find((node) => node.textContent === zh['tab.log']));
  assert.equal(logPanel().querySelector('.dsh-judge-log-message[role=status]')?.textContent, zh['log.loading']);
  assert.equal(buttonIn(logPanel(), zh['log.refreshing'])?.disabled, true);
  await act(async () => pending.resolve(logOk([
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
  assert.match(clipboard.text, /judgements\.json.*最近 100 条/);
  assert.ok(!clipboard.text.includes(ENTRIES[0].taskText));
  assert.ok(!clipboard.text.includes(appliedTypeKey));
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

await test('详情显示当时的类型与规则标识、判断模型、正文和步骤耗时，关闭后回到详情按钮', async () => {
  const detailButton = buttonIn(logRows()[0], zh['log.detailButton']);
  await click(detailButton);
  assert.equal(logDialog()?.getAttribute('data-title'), zh['log.detailTitle']);
  assert.equal(logFact('log.detailModel')?.textContent, ENTRIES[0].metrics.judgeModel);
  assert.equal(logFact('log.detailType')?.textContent, `当时的类型 3${ENTRIES[0].typeDescription}`);
  assert.equal(logFact('log.detailTypeKey')?.textContent, appliedTypeKey);
  assert.equal(logFact('log.detailReason')?.textContent, '匹配类型 3');
  assert.equal(logFact('log.detailTask')?.textContent, '运行测试。\n记录输出。');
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

await test('前一会话仍在保存时切换会话，旧 revision 被拒后可以重试', async () => {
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
  assert.deepEqual(toggleFailures.splice(0), [zh['sessionToggle.failed']]);
  assert.equal(toggle()?.checked, true);
  await click(toggle());
  assert.equal(toggle()?.checked, false);
  await renderMenu({ sessionId: 'queued-a' });
  assert.equal(toggle()?.checked, false);
  assert.deepEqual(hostForm.getSnapshot().user.sessionOverrides, { 'queued-a': false, 'queued-b': false });
});

await test('继承配置变动后，旧 revision 的 unset 不会清掉会话选择', async () => {
  const previousBase = hostBase;
  const previousUser = hostUser;
  const { promise, resolve: releaseWrite } = Promise.withResolvers();
  try {
    await act(async () => {
      hostBase = { enabled: true };
      hostUser = { ...hostUser, enabled: true, sessionOverrides: { 'stale-unset': false } };
      publishHost();
    });
    pauseWrite = promise;
    const earlier = hostForm.mutate([{ op: 'set', path: ['logEnabled'], value: true }]);
    await renderMenu({ sessionId: 'stale-unset' });
    assert.equal(toggle()?.checked, false);
    await click(toggle());
    await act(async () => {
      hostBase = { enabled: true, sessionOverrides: { 'stale-unset': false } };
      hostRevision += 1;
      publishHost();
      releaseWrite();
      await writeQueue;
      assert.equal(await earlier, false);
    });
    assert.deepEqual(writes.at(-1), [{ op: 'unset', path: ['sessionOverrides', 'stale-unset'] }]);
    assert.deepEqual(toggleFailures.splice(0), [zh['sessionToggle.failed']]);
    assert.equal(hostForm.getSnapshot().user.sessionOverrides['stale-unset'], false);
    await click(toggle());
    assert.deepEqual(writes.at(-1), [{ op: 'set', path: ['sessionOverrides', 'stale-unset'], value: true }]);
    assert.equal(toggle()?.checked, true);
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
