/**
 * 渲染自检：用真 react 把配置卡片画进 jsdom，锁住这次界面的四件事。
 *
 *   1. 没有保存按钮：试通在判断服务那节的标题行里，导入、导出、加一行按这个顺序排在
 *      任务类型那节的标题行右端；预览同时用到判断模型与类型清单，单独排在卡片最下面
 *      那一条栏里；行上只有「删掉」，没有「查看」；
 *   2. 文字格离开才写、开关拨了就写；行的问题写在编号列下方；
 *   3. 判断日志那张表是六列：结果、选择、主代理、子代理、时间、耗时——结果在最左，
 *      模型·强度合成一格，供应商只在悬停时补上；
 *   4. 点一行开出来的弹窗只讲一件事：这次发给判断模型的完整内容。结果、选择、
 *      主代理这些行上已经有了，弹窗不再各列一遍；那段正文自己换行，高了在框里滚动。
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
/** Tooltip 替身给每个气泡发一个 id，锚点靠它指过来。 */
let nextTipId = 0;
const { createElement, cloneElement, Fragment, act } = await import('react');
const { createRoot } = await import('react-dom/client');
const { createPortal } = await import('react-dom');

/** 一份按宿主形状返回的日志：一条判成、一条没判成。 */
const ENTRIES = [
  {
    typeId: 3,
    typeDescription: '执行任务并验证结果',
    taskText: '运行测试。\n记录输出。',
    provider: 'magpie',
    model: 'deepseek/deepseek-flash',
    effort: 'high',
    at: Date.parse('2026-10-23T17:33:26+08:00'),
    latencyMs: 251,
    metrics: { judgeModel: 'decision-model-preview', optionCount: 3, subjectLength: 54 },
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
  Button: ({ children, onClick, disabled, 'aria-label': ariaLabel }) => createElement(
    'button',
    { type: 'button', disabled: disabled === true ? true : undefined, onClick, 'aria-label': ariaLabel },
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
  // 真 Tooltip 把锚点原样渲染，气泡另挂在 body 上、用 aria-describedby 指过去。
  // 替身要保住这条：否则「截断时才有气泡」这类断言只能靠猜。
  Tooltip: ({ label, children }) => {
    nextTipId += 1;
    const id = `tip-${nextTipId}`;
    const anchor = cloneElement(children, { 'aria-describedby': id });
    // 气泡走 portal：真 Tooltip 的 `portal` 就是这样，留在行里会变成第 7 个格子。
    return createElement(
      Fragment,
      null,
      anchor,
      createPortal(createElement('span', { id, role: 'tooltip' }, label), document.body),
    );
  },
});

const exported = await loadClientBundle({ root, primitives });

/** 表单替身保留宿主的写入队列、revision 检查和会话配置的分层。 */
let hostBase = {
  allowedModels: [
    { provider: 'magpie', model: 'deepseek/deepseek-flash' },
    { provider: 'magpie', model: 'plain' },
    { provider: 'magpie', model: 'unlisted' },
    { provider: 'a6api', model: 'kimi-k3' },
  ],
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
      const accepted = revision === hostRevision;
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
    get: () => hostForm,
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

// 日志那条路由由插件的 remote 走 fetch；这里把宿主那三条读拦下来。
globalThis.fetch = async (url) => {
  if (String(url).endsWith('/log')) {
    return new Response(JSON.stringify({ ok: true, entries: ENTRIES }), { status: 200 });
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
const judgeSection = () => container.querySelector('.dsh-judge-section');
const rowsSection = () => container.querySelector('.dsh-judge-table')?.closest('.dsh-judge-section');
const click = async (node) => {
  assert.ok(node !== undefined, '要点的那个控件应当在场');
  await act(async () => { node.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })); });
  await act(async () => { await new Promise((tick) => setTimeout(tick, 0)); });
};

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

await test('没有保存按钮：试通在判断服务标题行，导入导出与加一行在任务类型标题行，预览在卡片最下面', () => {
  // 断言要有牙齿：字典里没有那个键，页面上也没有那颗按钮——重新加回保存按钮时这里必须红。
  assert.equal(zh['save.button'], undefined, '字典里不该再有「保存」这个键');
  assert.equal(
    buttons().some((node) => node.textContent?.trim() === '保存'),
    false,
    '卡片上不该有保存按钮',
  );

  const probe = buttonByText(zh['judge.probe']);
  assert.ok(probe !== undefined, '试通按钮应当在场');
  const judgeHead = probe.closest('.dsh-judge-section')?.querySelector('.dsh-judge-head');
  assert.ok(judgeHead?.contains(probe), '试通落在判断服务那一节的标题行里');
  // 判断服务那一节的三件动作按「导入、导出、试通」排：前两件是同一份设置的两个方向，
  // 试通是问一句能不能用。
  assert.deepEqual(
    [...(judgeHead?.querySelectorAll('button') ?? [])].map((node) => node.textContent?.trim()),
    [zh['judge.importOpen'], zh['judge.export'], zh['judge.probe']],
    '判断服务标题行按「导入、导出、试通」排',
  );

  // 三件都是整张表的动作，排在任务类型那一节的标题行右端；
  // 顺序固定：先导入再导出，最后才是往表尾续一条的「加一行」。
  const rowsHead = rowsSection()?.querySelector('.dsh-judge-head');
  assert.deepEqual(
    [...(rowsHead?.querySelectorAll('button') ?? [])].map((node) => node.textContent?.trim()),
    [zh['rows.importOpen'], zh['rows.export'], zh['rows.add']],
    '标题行右端按「导入、导出、加一行」排',
  );
  assert.notEqual(rowsHead, judgeHead, '两节的标题行各是各的');

  // 行上只剩「删掉」：说明放不下时点进格子看，不再单开一个弹窗。
  const rowButtons = [...(container.querySelector('.dsh-judge-table tbody tr')?.querySelectorAll('button') ?? [])]
    .map((node) => node.textContent?.trim());
  assert.deepEqual(rowButtons, ['⠿', zh['rows.remove']]);
  assert.equal(container.querySelector('.dsh-judge-table thead')?.textContent?.includes('编号'), false);
  assert.ok(container.querySelector('.dsh-judge-table tbody input[type=checkbox]'));

  // 预览同时用到判断模型与类型清单，哪一节都不独占，单独排在两节之外。
  const preview = buttonByText(zh['preview.open']);
  assert.ok(preview !== undefined, '预览按钮应当在场');
  assert.equal(preview.closest('.dsh-judge-section'), null, '预览不该挂在某一节里面');
  assert.ok(preview.closest('.dsh-judge-footer') !== null, '预览应当落在卡片最下面那条栏里');
});

await test('任务类型一节说明官方配置位置', () => {
  assert.ok(rowsSection()?.textContent?.includes(zh['rows.dependsOn']));
  assert.ok(buttonIn(rowsSection(), '去设置') === undefined);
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

await test('判断服务设置导出为纯 JSON，不带密钥', async () => {
  clipboard.text = null;
  clipboardWorks = true;
  await click(buttonIn(judgeSection(), zh['judge.export']));
  assert.deepEqual(JSON.parse(clipboard.text ?? 'null'), {
    endpointUrl: 'http://typed.invalid/v1/systemone',
    judgeModel: 'bailian-decision/decision-model-preview',
  }, '导出的是这一节的两项设置');
  assert.equal(container.textContent?.includes(zh['judge.exported']), true, '复制成功要说一声');
  clipboardWorks = false;
  await click(buttonIn(judgeSection(), zh['judge.export']));
  assert.equal(container.textContent?.includes(zh['judge.exportFailed']), true, '复制失败要如实说');
  clipboardWorks = true;
});

await test('判断服务设置的导入是粘贴，粘进来的整份替换并立即写入', async () => {
  await click(buttonIn(judgeSection(), zh['judge.importOpen']));
  const box = container.querySelector('textarea.dsh-judge-paste');
  assert.ok(box !== null, '导入弹窗里应当有一个粘贴框');
  await type(box, JSON.stringify({
    endpointUrl: 'http://imported.invalid',
    judgeModel: 'judge-y',
  }));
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
  await click(buttonIn(judgeSection(), zh['judge.importOpen']));
  const box = container.querySelector('textarea.dsh-judge-paste');
  await type(box, '{不是 JSON');
  await click(buttonByText(zh['judge.importApply']));
  assert.equal(container.textContent?.includes(zh['judge.importBadJson']), true, '这不是 JSON 就要这么说');

  await type(box, '{"endpointUrl":1}');
  await click(buttonByText(zh['judge.importApply']));
  assert.equal(container.textContent?.includes(zh['judge.importBadShape']), true, '字段不是文字就算形状不对');

  await type(box, '{"endpointUrl":"  "}');
  await click(buttonByText(zh['judge.importApply']));
  assert.equal(container.textContent?.includes(zh['judge.importEmpty']), true, '既没地址也没模型不算一次导入');

  await click(buttonByText(zh['judge.importCancel']));
  assert.equal(container.querySelector('textarea.dsh-judge-paste'), null, '取消之后弹窗关掉');
});

await test('行的问题写在编号列下方', async () => {
  await click(buttonIn(rowsSection(), zh['rows.add']));
  const rows = [...container.querySelectorAll('.dsh-judge-table tbody tr')];
  const added = rows.at(-1);
  const numberCell = added?.children[1]?.textContent ?? '';
  assert.ok(numberCell.includes(zh['rows.incomplete']), '新行还没填全，编号列要说「不生效」');
  assert.ok(numberCell.includes(zh['rows.hintNoDescription']), '新行没有描述，编号列要说出来');
});

await test('导出把整份清单按纯 JSON 复制走', async () => {
  clipboard.text = null;
  clipboardWorks = true;
  await click(buttonIn(rowsSection(), zh['rows.export']));
  const parsed = JSON.parse(clipboard.text ?? 'null');
  assert.deepEqual(parsed, [
    { description: '机械修改', provider: 'magpie', model: 'deepseek/deepseek-flash', effort: 'low', enabled: true },
  ], '导出的是清单本身，不带编号');
  assert.equal(container.textContent?.includes(zh['rows.exported']), true, '复制成功要说一声');
});

await test('导出失败时如实报错，不装作复制好了', async () => {
  clipboardWorks = false;
  await click(buttonIn(rowsSection(), zh['rows.export']));
  assert.equal(container.textContent?.includes(zh['rows.exportFailed']), true);
  clipboardWorks = true;
});

await test('导入是粘贴，粘进来的清单直接替换并立即写入', async () => {
  await click(buttonIn(rowsSection(), zh['rows.importOpen']));
  const box = container.querySelector('textarea.dsh-judge-paste');
  assert.ok(box !== null, '导入弹窗里应当有一个粘贴框');

  const pasted = JSON.stringify([
    { description: '评审代码', provider: 'a6api', model: 'kimi-k3', effort: 'high' },
    { description: '跑测试', provider: 'magpie', model: 'deepseek/deepseek-flash', effort: 'low' },
  ]);
  await type(box, pasted);
  await click(buttonByText(zh['rows.importApply']));

  const rows = [...container.querySelectorAll('.dsh-judge-table tbody tr')];
  // 第二格是描述；模型与强度各有自己的格子。
  assert.deepEqual(
    rows.map((line) => line.children[1].querySelector('textarea').value),
    ['评审代码', '跑测试'],
    '表里换成了粘进来的两条',
  );
  assert.deepEqual(
    rows.map((line) => line.children[2].querySelector('input').value),
    ['kimi-k3', 'deepseek/deepseek-flash'],
    '模型格显示完整模型 ID',
  );
  assert.deepEqual(
    rows.map((line) => line.children[3].querySelector('input').value),
    ['high', 'low'],
    '强度也跟着换了',
  );
  // 导入即写入：文档里那一份 rows 就是粘进来的两条。
  const rowsWrite = writes.at(-1)?.find((op) => op.path[0] === 'rows');
  assert.ok(rowsWrite !== undefined, '导入之后应当已经写了一次 rows');
  assert.deepEqual(rowsWrite.value.map(({ stableId, ...row }) => row), [
    { description: '评审代码', provider: 'a6api', model: 'kimi-k3', effort: 'high', enabled: true },
    { description: '跑测试', provider: 'magpie', model: 'deepseek/deepseek-flash', effort: 'low', enabled: true },
  ]);
});

await test('每行开关和拖拽排序写入清单', async () => {
  const getRows = () => [...container.querySelectorAll('.dsh-judge-table tbody tr')];
  const first = getRows()[0];
  await click(first.querySelector('input[type=checkbox]'));
  await act(async () => { await new Promise((tick) => setTimeout(tick, 0)); });
  assert.equal(writes.at(-1)[0].value[0].enabled, false);
  const handle = first.querySelector('.dsh-judge-drag');
  const dataTransfer = { effectAllowed: '', setData() {} };
  await act(async () => {
    const start = new dom.window.Event('dragstart', { bubbles: true });
    Object.defineProperty(start, 'dataTransfer', { value: dataTransfer });
    handle.dispatchEvent(start);
    getRows()[1].dispatchEvent(new dom.window.Event('drop', { bubbles: true, cancelable: true }));
    await new Promise((tick) => setTimeout(tick, 0));
  });
  assert.deepEqual(writes.at(-1)[0].value.map(row => [row.description, row.enabled]), [['跑测试', true], ['评审代码', false]]);
});

await test('粘进来的不是清单时说清楚是哪一种问题', async () => {
  await click(buttonIn(rowsSection(), zh['rows.importOpen']));
  const box = container.querySelector('textarea.dsh-judge-paste');
  await type(box, '{不是 JSON');
  await click(buttonByText(zh['rows.importApply']));
  assert.equal(container.textContent?.includes(zh['rows.importBadJson']), true, '这不是 JSON 就要这么说');

  await type(box, '[{"description": 1}]');
  await click(buttonByText(zh['rows.importApply']));
  assert.equal(container.textContent?.includes(zh['rows.importBadShape']), true, '字段不是文字就算形状不对');

  await type(box, '[]');
  await click(buttonByText(zh['rows.importApply']));
  assert.equal(container.textContent?.includes(zh['rows.importEmpty']), true, '空清单不算一次导入');

  await click(buttonByText(zh['rows.importCancel']));
  assert.equal(container.querySelector('textarea.dsh-judge-paste'), null, '取消之后弹窗关掉');
});

await test('强度菜单将模型默认与适配器的 default 档位分开，非推理模型也能选择默认', async () => {
  const firstRow = () => container.querySelector('.dsh-judge-table tbody tr');
  const field = () => firstRow().children[3].querySelector('input');
  const saved = () => hostForm.getSnapshot().value.rows[0];
  const choose = async (label) => {
    await click(field());
    await click(buttonIn(firstRow().children[3], label));
  };

  await choose(zh['rows.useDefaultEffort']);
  assert.equal(saved().useDefaultEffort, true);
  assert.equal(saved().effort, '');
  assert.equal(field().value, zh['rows.effortDefault']);

  await choose('default');
  assert.equal(Object.hasOwn(saved(), 'useDefaultEffort'), false);
  assert.equal(saved().effort, 'default');
  assert.equal(field().value, 'default');

  await click(firstRow().children[2].querySelector('input'));
  await click(buttonIn(firstRow(), 'magpie/plain'));
  assert.equal(saved().model, 'plain');
  assert.equal(firstRow().classList.contains('dsh-judge-row-off'), true, '未选强度时是草稿');
  await choose(zh['rows.useDefaultEffort']);
  assert.equal(saved().useDefaultEffort, true);
  assert.equal(firstRow().classList.contains('dsh-judge-row-off'), false, '非推理模型使用默认后可参与判断');
});

await test('模型目录缺少该路线时还能手填强度或选择模型默认', async () => {
  const firstRow = () => container.querySelector('.dsh-judge-table tbody tr');
  const field = () => firstRow().children[3].querySelector('input');
  const saved = () => hostForm.getSnapshot().value.rows[0];
  const choose = async (label) => {
    await click(firstRow().querySelector(`button[aria-label="${zh['rows.effortChoices']} 1"]`));
    await click(buttonIn(firstRow().children[3], label));
  };

  await click(firstRow().children[2].querySelector('input'));
  await click(buttonIn(firstRow(), 'magpie/unlisted'));
  assert.equal(saved().useDefaultEffort, true, '换模型后继续使用该模型的默认值');
  assert.equal(field().readOnly, true);
  await choose(zh['rows.effortPlaceholder']);
  assert.equal(field().readOnly, false);
  await type(field(), 'catalogue-unknown-effort');
  await act(async () => { field().dispatchEvent(new dom.window.FocusEvent('focusout', { bubbles: true })); });
  assert.equal(saved().effort, 'catalogue-unknown-effort');
  await choose(zh['rows.useDefaultEffort']);
  assert.equal(saved().useDefaultEffort, true);
});

await test('点开日志页后，四列按顺序摆好', async () => {
  await click([...container.querySelectorAll('[role="tab"]')].find((node) => node.textContent === zh['tab.log']));
  const head = container.querySelector('.dsh-judge-log-head');
  assert.ok(head !== null, '日志表应当画出来了');
  assert.deepEqual(
    [...head.children].map((cell) => cell.textContent),
    [zh['log.colResult'], zh['log.colChoice'], zh['log.colTime'], zh['log.colLatency']],
    '列的顺序就是读者扫一眼的顺序：结果最左，然后是选择、时间、耗时',
  );
});

await test('日志页复制分析提示词并反馈结果', async () => {
  const head = container.querySelector('.dsh-judge-section .dsh-judge-head');
  assert.deepEqual([...head.querySelectorAll('button')].map(node => node.textContent.trim()), [zh['log.copyAnalysis'], zh['log.refresh']]);
  clipboard.text = null;
  clipboardWorks = true;
  await click(buttonByText(zh['log.copyAnalysis']));
  assert.equal(clipboard.text, zh['log.analysisPrompt']);
  assert.match(clipboard.text, /最近 100 条/);
  assert.match(clipboard.text, /judgements\.json/);
  assert.match(clipboard.text, /失败原因/);
  assert.equal(container.querySelector('[role=status]')?.textContent, zh['log.analysisCopied']);
  clipboardWorks = false;
  await click(buttonByText(zh['log.copyAnalysis']));
  assert.equal(container.querySelector('[role=status]')?.textContent, zh['log.analysisCopyFailed']);
  clipboardWorks = true;
});

await test('「结果」列标出历史编号与未判成', async () => {
  const rows = [...container.querySelectorAll('.dsh-judge-log-row:not(.dsh-judge-log-head)')];
  assert.equal(rows.length, 2);
  assert.equal(rows[0].children[0].textContent, '当时的类型 3');
  assert.equal(document.getElementById(rows[0].children[0].getAttribute('aria-describedby'))?.textContent, zh['log.legacyType']);
  assert.equal(rows[1].children[0].textContent, '未判成');
  // 没判成的原因不在这一列里展开：悬停才说，列宽留给编号。
  assert.equal(rows[1].children[0].getAttribute('title'), null, '不用原生 title，那样键盘够不到');
  const described = rows[1].children[0].getAttribute('aria-describedby');
  assert.ok(described !== null, '这一格应当挂着 Tooltip');
  assert.equal(document.getElementById(described)?.textContent, zh['reason.unmatched']);
});

await test('「选择」列只写模型与强度，悬停才带上供应商', () => {
  const rows = [...container.querySelectorAll('.dsh-judge-log-row:not(.dsh-judge-log-head)')];
  assert.equal(rows[0].children[1].textContent, 'deepseek/deepseek-flash · high');
  const described = rows[0].children[1].getAttribute('aria-describedby');
  assert.ok(described !== null, '这一格应当挂着 Tooltip');
  assert.equal(
    document.getElementById(described)?.textContent,
    'magpie · deepseek/deepseek-flash · high',
    '悬停的那一段才把供应商写在前面',
  );
  // 没判成时强度可能读不到，不能留下悬空的分隔点。
  assert.equal(rows[1].children[1].textContent, 'deepseek/deepseek-flash');
  const missing = rows[1].children[1].getAttribute('aria-describedby');
  assert.equal(document.getElementById(missing)?.textContent, 'magpie · deepseek/deepseek-flash');
});

await test('未判成的那一格只写「未判成」，原因留给悬停', () => {
  const rows = [...container.querySelectorAll('.dsh-judge-log-row:not(.dsh-judge-log-head)')];
  const cell = rows[1].children[0];
  assert.equal(cell.textContent, '未判成');
  // 原因不在格子文字里、也不在原生 title 上——气泡走宿主的 Tooltip，
  // 它的文案在 `aria-describedby` 指向的那个 span 里。
  assert.equal(cell.getAttribute('title'), null, '不用原生 title，那样键盘够不到');
  const anchor = cell.parentElement?.getAttribute('aria-describedby') ?? cell.getAttribute('aria-describedby');
  assert.ok(anchor !== null && anchor !== undefined, '这一格应当挂着 Tooltip');
  assert.equal(document.getElementById(anchor)?.textContent, zh['reason.unmatched']);
});

await test('放不下的那几格要能截断，不写出格', () => {
  const rows = [...container.querySelectorAll('.dsh-judge-log-row:not(.dsh-judge-log-head)')];
  assert.ok(rows[0].children[1].classList.contains('dsh-judge-cell-clip'), '这一格要能截断');
});

await test('点一行显示判断模型、类型描述和任务正文', async () => {
  const rows = [...container.querySelectorAll('.dsh-judge-log-row:not(.dsh-judge-log-head)')];
  await click(rows[0]);
  const dialog = document.querySelector('[role="dialog"]');
  assert.ok(dialog !== null, '弹窗应当打开');
  assert.equal(dialog.getAttribute('data-title'), zh['log.detailTitle']);
  assert.deepEqual([...dialog.querySelectorAll('dt')].map((node) => node.textContent), [
    zh['log.detailModel'], zh['log.detailType'], zh['log.detailTask'],
  ]);
  assert.deepEqual([...dialog.querySelectorAll('dd')].map((node) => node.textContent), [
    ENTRIES[0].metrics.judgeModel, ENTRIES[0].typeDescription, ENTRIES[0].taskText,
  ]);
});

await test('旧日志中缺少的详情有提示，未判成时明确显示未选中类型', async () => {
  await click(document.querySelector('[role="dialog"] button'));
  const rows = [...container.querySelectorAll('.dsh-judge-log-row:not(.dsh-judge-log-head)')];
  await click(rows[1]);
  const dialog = document.querySelector('[role="dialog"]');
  assert.ok(dialog !== null);
  assert.deepEqual([...dialog.querySelectorAll('dd')].map((node) => node.textContent), [
    zh['log.detailMissing'], zh['log.detailUnmatched'], zh['reason.unmatched'], zh['log.detailMissing'],
  ]);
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
  const control = container.querySelector(`input[aria-label="${zh['switch.log.title']}"]`);
  const before = control.checked;
  await click(control);
  assert.equal(exported.dispatchCardStore.getState().writing, 'judge');
  await act(async () => {
    releaseWrite();
    await writeQueue;
  });
  assert.equal(hostForm.getSnapshot().value.sessionOverrides['queued-with-card'], false);
  assert.equal(hostForm.getSnapshot().value.logEnabled, !before, '配置卡的写入也应当落地');
  assert.equal(exported.dispatchCardStore.getState().writeFailed, '');
});

await act(async () => { reactRoot.unmount(); });
console.log(`${passed}/${total} passed`);
