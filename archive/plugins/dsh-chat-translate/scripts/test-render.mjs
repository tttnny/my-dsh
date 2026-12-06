import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { JSDOM } from 'jsdom';
import { installDom, loadClientBundle, primitivesStub } from '../../../../tools/lib/dom-harness.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const dom = installDom(JSDOM);
const { createElement, act } = await import('react');
const { createRoot } = await import('react-dom/client');

const primitives = primitivesStub({
  MarkdownText: ({ text, textInteractionSource }) =>
    createElement(
      'div',
      { className: 'md', ...(textInteractionSource ? { 'data-text-interaction-source': '' } : {}) },
      text
    ),
  Tooltip: ({ children }) => children,
  IconRefreshOutlineRegular: () => createElement('span', { className: 'icon-refresh' }),
  DisclosureRow: ({ title, collapsedContent, children }) =>
    createElement('div', null, title, collapsedContent, children),
});

const exported = await loadClientBundle({ root, primitives });

const registrations = [];
const ctx = {
  effect: (fn) => {
    fn();
    return () => {};
  },
  inject: () => ({}),
  get: () => undefined,
  slots: {
    inject: (_key, register) => {
      register();
      return () => {};
    },
    register: (options, component) => {
      registrations.push({ options, component });
      return () => {};
    },
    entries: () => [],
  },
  configForms: { get: () => null, whileServed: (_ns, register) => register(new Set()) },
  locale: { register: () => () => {}, bind: () => (key) => key },
  remote: { credentials: null },
};
exported.apply(ctx);

const row = registrations.find((entry) => entry.options.key === 'assistant-step');
assert.ok(row !== undefined, '助手行渲染器没有注册进 conversation.chat.node');


const { settingsStore, chatTranslate, createTranslateStore } = exported;

function attachSettings(model = 'test-model') {
  settingsStore.attach(
    {
      getSnapshot: () => ({
        status: 'ready',
        value: { enabled: true, baseUrl: 'https://api.example.com/v1', model },
        writable: true,
        revision: 1,
      }),
      subscribe: () => () => {},
      mutate: async () => true,
    },
    { describe: async () => ({ ok: true, value: { TRANSLATE_API_KEY: { configured: true } } }) }
  );
}
attachSettings();
await act(async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
});
assert.equal(
  settingsStore.getState().committed.aiConfigured,
  true,
  '测试前置：通道应视为已配置'
);

let replyCalls = 0;
let holdNextReply = false;
let releaseHeldReply = null;
let nextReplyUnconfigured = false;
globalThis.fetch = async (url, init) => {
  if (!String(url).includes('translate-reply')) throw new Error(`unexpected fetch: ${url}`);
  replyCalls += 1;
  const blocks = JSON.parse(init.body).blocks;
  if (nextReplyUnconfigured) {
    nextReplyUnconfigured = false;
    return {
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        results: blocks.map((block) => ({
          translated: block,
          ok: false,
          detail: 'TRANSLATE_API_KEY is not configured',
          reason: 'not-configured',
        })),
      }),
    };
  }
  if (holdNextReply) {
    holdNextReply = false;
    return new Promise((resolve) => {
      releaseHeldReply = () =>
        resolve({
          ok: true,
          status: 200,
          json: async () => ({
            ok: true,
            results: blocks.map((block) => ({ translated: `【译】${block}`, ok: true })),
          }),
        });
    });
  }
  return {
    ok: true,
    status: 200,
    json: async () => ({
      ok: true,
      results: blocks.map((block) =>
        block.startsWith('Broken block')
          ? { translated: block, ok: false, detail: 'channel timed out after 20000ms' }
          : { translated: `【译】${block}`, ok: true }
      ),
    }),
  };
};

const ROW_KEYS = ['ax1', 'ax2'];
const TEXTS = [['Hello world'], ['Broken block']];
for (let i = 0; i < ROW_KEYS.length; i++) {
  chatTranslate.ensure(ROW_KEYS[i], TEXTS[i]);
}
await act(async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
});


const translate = (key) => key;

function renderRow(rowKey, text, container, store, overrides = {}) {
  const componentProps = {
    node: {
      data: { status: 'settled', turn: 1, step: 1, blocks: [{ kind: 'text', text }] },
      anchorSeq: rowKey.slice(1),
    },
    groupPart: 'response',
    useDisclosure: () => ({ expanded: false, setExpanded: () => {}, toggle: () => {} }),
    useTurnData: () => undefined,
    turnProcess: undefined,
    openFile: () => {},
    renderFactorySlot: () => null,
    loadImage: undefined,
    fileMentions: () => undefined,
    usePresentation: (select) => select({ settledReasoningPreview: false, foldedReplies: 'all' }),
    t: translate,
    ...overrides,
  };
  const root = createRoot(container);
  const props = { ...componentProps };
  if (store !== undefined) props.store = store;
  act(() => {
    root.render(createElement(row.component, props));
  });
  return root;
}

let passed = 0;
let total = 0;
async function test(name, fn) {
  total++;
  try {
    await fn();
    console.log(`  ok   ${name}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL ${name}: ${err.message}`);
    throw err;
  }
}

function clickAt(element) {
  act(() => {
    element.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true }));
  });
}

const move = (target, clientX, clientY) =>
  act(() => {
    target.dispatchEvent(
      new dom.window.MouseEvent('mousemove', { clientX, clientY, bubbles: true, cancelable: true })
    );
  });

function leaveTo(element, related) {
  act(() => {
    element.dispatchEvent(
      new dom.window.MouseEvent('mouseout', { bubbles: true, cancelable: true, relatedTarget: related })
    );
  });
}

let hintBox = { width: 0, height: 0 };
Object.defineProperty(dom.window.HTMLElement.prototype, 'offsetWidth', {
  configurable: true,
  get() {
    return hintBox.width;
  },
});
Object.defineProperty(dom.window.HTMLElement.prototype, 'offsetHeight', {
  configurable: true,
  get() {
    return hintBox.height;
  },
});

function dragFromTo(from, to) {
  act(() => {
    from.dispatchEvent(new dom.window.MouseEvent('mousedown', { bubbles: true, cancelable: true }));
  });
  const selection = dom.window.getSelection();
  const range = dom.window.document.createRange();
  const proseBody = to.querySelector('.md') ?? to;
  range.selectNodeContents(proseBody);
  selection.removeAllRanges();
  selection.addRange(range);
  act(() => {
    to.dispatchEvent(new dom.window.MouseEvent('mouseup', { bubbles: true, cancelable: true }));
    const commonAncestor = to.contains(from) ? to : to.parentElement ?? to;
    commonAncestor.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true }));
  });
}

const containerA = document.createElement('div');
document.body.appendChild(containerA);
const rootA = renderRow('ax1', 'Hello world', containerA);

await test('成功块：正文无标记线、无缩进，左缘只有一条 10px 窄带', () => {
  const blockEl = containerA.querySelector('.dsh-ct-prose');
  assert.ok(blockEl !== null, '正文块没有渲染');
  assert.match(blockEl.className, /dsh-ct-prose-translated/, '成功块挂语义状态类');
  assert.ok(!/indent/.test(blockEl.className), '正文不再有缩进类，排版回到原生');
  assert.ok(!/clickable|retryable/.test(blockEl.className), '正文块类名里没有可点态');
  const hotspot = containerA.querySelector('.dsh-ct-hotspot');
  assert.ok(hotspot !== null, '成功块就该有左缘窄带');
  assert.equal(hotspot.tagName, 'BUTTON', '窄带应是可聚焦的 button');
  assert.equal(containerA.querySelector('.dsh-ct-retry'), null, '成功块没有 ↻');
  assert.equal(containerA.textContent.includes('【译】Hello world'), true, '应显示译文');
});

await test('窄带仍是切换的唯一入口，块里没有别的可点物', () => {
  const hotspot = containerA.querySelector('.dsh-ct-hotspot');
  assert.ok(hotspot !== null, '成功块应有窄带');
  assert.equal(hotspot.tagName, 'BUTTON', '窄带应是可聚焦的 button（Tooltip 不套外壳，锚点就是它）');
  assert.equal(hotspot.parentElement.className.includes('dsh-ct-prose'), true, '窄带直接挂在正文块下');
  const block = containerA.querySelector('.dsh-ct-prose');
  assert.deepEqual(
    [...block.children].map((child) => child.className),
    ['dsh-ct-hotspot', 'md'],
    '块下只有窄带与正文：没有工具条、没有别的浮层'
  );
  assert.equal(block.querySelectorAll('button').length, 1, '块里只有窄带一个可点物');
});

await test('悬停气泡：没人悬停时不显形，鼠标移到正文上也不显形', () => {
  const block = containerA.querySelector('.dsh-ct-prose');
  const bubble = document.body.querySelector('.dsh-ct-hint');
  assert.ok(bubble !== null, '成功块在 body 下常挂一条气泡');
  assert.equal(bubble.getAttribute('aria-hidden'), 'true', '气泡是纯装饰，读屏忽略');
  assert.equal(bubble.closest('.dsh-ct-prose'), null, '气泡不在正文块里：块自己的裁剪与叠层困不住它');
  assert.equal(bubble.textContent, 'hotspotShowOriginal', '读译文时气泡报「查看原文」');
  assert.equal(bubble.getAttribute('data-visible'), null, '还没悬停：气泡不显形');

  hintBox = { width: 70, height: 20 };
  move(block.querySelector('.md'), 700, 400);
  assert.equal(bubble.getAttribute('data-visible'), null, '鼠标在正文上：气泡不出现');
  assert.equal(bubble.style.left, '', '鼠标在正文上：气泡位置不动');
});

await test('悬停气泡贴着光标右边，并跟着光标在带子上走', () => {
  const strip = containerA.querySelector('.dsh-ct-hotspot');
  const bubble = document.body.querySelector('.dsh-ct-hint');
  hintBox = { width: 70, height: 20 };

  move(strip, 240, 90);
  assert.equal(bubble.style.left, '252px', '气泡左边缘落在光标右边 12px');
  assert.equal(bubble.style.top, '90px', '气泡与光标同高（自身上下居中于光标）');
  assert.equal(bubble.getAttribute('data-side'), 'right', '默认落在光标右侧');
  assert.equal(bubble.getAttribute('data-visible'), 'true', '悬停在带上：气泡显形');

  move(strip, 300, 120);
  assert.equal(bubble.style.left, '312px', '气泡跟着光标走');
  assert.equal(bubble.style.top, '120px');

  leaveTo(strip, containerA.querySelector('.md'));
  assert.equal(bubble.getAttribute('data-visible'), null, '离开透明带就收起');
  const parked = [bubble.style.left, bubble.style.top];
  move(containerA.querySelector('.md'), 700, 400);
  assert.deepEqual([bubble.style.left, bubble.style.top], parked, '鼠标在正文上：气泡不跟');
});

await test('悬停气泡贴边时让开：右边放不下翻到左边，上下贴边收回视口内', () => {
  const strip = containerA.querySelector('.dsh-ct-hotspot');
  const bubble = document.body.querySelector('.dsh-ct-hint');
  hintBox = { width: 70, height: 20 };

  move(strip, 980, 400);
  assert.equal(bubble.style.left, '968px', '右边放不下：翻到光标左边（980 - 12）');
  assert.equal(bubble.getAttribute('data-side'), 'left', '样式层据此把气泡往左让开自身宽度');

  move(strip, 240, 4);
  assert.equal(bubble.style.top, '22px', '贴着上缘：气泡收回视口内');
  move(strip, 240, 766);
  assert.equal(bubble.style.top, '746px', '贴着下缘：同样收回视口内');
  leaveTo(strip, containerA.querySelector('.md'));
});

await test('点正文（单击落字）不切换译文/原文', () => {
  const proseBody = containerA.querySelector('.md');
  clickAt(proseBody);
  assert.equal(proseBody.textContent, '【译】Hello world', '点正文后渲染源应仍是译文');
  assert.match(containerA.querySelector('.dsh-ct-prose').className, /dsh-ct-prose-translated/);
});

await test('从窄带按下、往右拖进正文选字松手：不切换', () => {
  const hotspot = containerA.querySelector('.dsh-ct-hotspot');
  const blockEl = containerA.querySelector('.dsh-ct-prose');
  dragFromTo(hotspot, blockEl);
  assert.equal(containerA.textContent.includes('【译】Hello world'), true, '拖选手势不该切换');
  dom.window.getSelection().removeAllRanges();
});

await test('已有非空选区时点窄带：仍算选字，不切换', () => {
  const hotspot = containerA.querySelector('.dsh-ct-hotspot');
  const range = dom.window.document.createRange();
  range.selectNodeContents(containerA.querySelector('.md'));
  dom.window.getSelection().removeAllRanges();
  dom.window.getSelection().addRange(range);
  clickAt(hotspot);
  assert.equal(containerA.textContent.includes('【译】Hello world'), true, '有选区时点窄带不该切换');
  dom.window.getSelection().removeAllRanges();
});

await test('点窄带切回原文，再点切回译文；状态类始终不变', () => {
  const hotspot = containerA.querySelector('.dsh-ct-hotspot');
  clickAt(hotspot);
  assert.equal(containerA.textContent.includes('【译】Hello world'), false, '点窄带应切回原文');
  assert.match(
    containerA.querySelector('.dsh-ct-prose').className,
    /dsh-ct-prose-translated/,
    '「读原文」不是另一种标记：这一段仍然翻成过'
  );
  assert.ok(containerA.querySelector('.dsh-ct-hotspot') !== null, '读原文时窄带仍在，还能切回来');
  clickAt(containerA.querySelector('.dsh-ct-hotspot'));
  assert.equal(containerA.textContent.includes('【译】Hello world'), true, '再点应切回译文');
});

await test('键盘 Enter 在窄带上等效于点击（且只动作一次）', () => {
  const hotspot = containerA.querySelector('.dsh-ct-hotspot');
  hotspot.focus();
  assert.equal(document.activeElement, hotspot, '窄带应可聚焦——键盘焦点落在它上面');
  act(() => {
    hotspot.dispatchEvent(
      new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    );
  });
  assert.equal(containerA.textContent.includes('【译】Hello world'), false, 'Enter 应切到原文');
  act(() => {
    hotspot.dispatchEvent(
      new dom.window.KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true })
    );
  });
  assert.equal(containerA.textContent.includes('【译】Hello world'), true, 'Space 应切回译文');
});

act(() => rootA.unmount());

await test('行卸载：气泡随 portal 一起撤走，body 下不留残骸', () => {
  assert.equal(document.body.querySelector('.dsh-ct-hint'), null, '正文块卸载后气泡不应还挂在 body 下');
});

const containerB = document.createElement('div');
document.body.appendChild(containerB);
const rootB = renderRow('ax2', 'Broken block', containerB);

await test('失败块：一个真 ↻ 按钮、没有窄带，正文不响应点击', () => {
  const blockEl = containerB.querySelector('.dsh-ct-prose');
  assert.match(blockEl.className, /dsh-ct-prose-failed/, '失败块挂语义状态类');
  assert.equal(containerB.querySelector('.dsh-ct-hotspot'), null, '失败段不放窄带：一段只有一个动作');
  const retry = containerB.querySelector('.dsh-ct-retry');
  assert.ok(retry !== null, '失败块的 ↻ 应常驻，不靠悬停显形');
  assert.equal(retry.tagName, 'BUTTON', '↻ 应是真按钮（自己的点击目标）');
  assert.equal(retry.getAttribute('data-busy'), null, '落定的失败块：↻ 静止可点');
  assert.equal(
    containerB.querySelectorAll('button').length,
    1,
    '失败块里只有 ↻ 一个可点物：没有窄带、也没有别的浮层'
  );
  assert.equal(document.body.querySelector('.dsh-ct-hint'), null, '失败块里没有气泡（没有带子就没有提示）');
  assert.match(
    retry.getAttribute('aria-label'),
    /channel timed out after 20000ms/,
    '↻ 的读屏标签必须带上服务端给的失败原因'
  );
  const before = replyCalls;
  clickAt(containerB.querySelector('.md'));
  assert.equal(replyCalls, before, '点正文不该触发补跑');
});

await test('设置没配好：显示可读说明，没有补跑按钮或翻译请求', async () => {
  const containerE = document.createElement('div');
  document.body.appendChild(containerE);
  const sentBefore = replyCalls;
  const text = 'unconfigured probe text';
  await act(async () => { attachSettings(''); });
  const rootE = renderRow('ax9', text, containerE);
  assert.ok(!containerE.querySelector('button, [role="button"], [tabindex]'), '未配置提示不能成为操作控件');
  const notice = containerE.querySelector('.dsh-ct-unconfigured');
  assert.ok(notice !== null && !notice.closest('[hidden], [aria-hidden="true"]'));
  assert.match(notice.textContent, /notConfiguredHint/);
  assert.equal(replyCalls, sentBefore, '设置未齐时不发首跑请求');

  nextReplyUnconfigured = true;
  await act(async () => { attachSettings(); });
  assert.equal(replyCalls, sentBefore + 1, '客户端设置齐备后才请求');
  assert.ok(!containerE.querySelector('button, [role="button"], [tabindex]'), '宿主报告未配置时也不能提供补跑');
  assert.match(containerE.querySelector('.dsh-ct-unconfigured').textContent, /TRANSLATE_API_KEY is not configured/);
  await act(async () => { attachSettings('reconfigured-model'); });
  assert.equal(replyCalls, sentBefore + 2, '宿主报告未配置后，改好设置即可重新翻译');
  assert.equal(containerE.querySelector('.md').textContent, `【译】${text}`);
  act(() => rootE.unmount());
});

await test('点 ↻ = 只重发失败的那些块（真的又发了一次请求）', () => {
  const before = replyCalls;
  holdNextReply = true;
  clickAt(containerB.querySelector('.dsh-ct-retry'));
  assert.equal(replyCalls, before + 1, '点 ↻ 应发起一次补跑请求');
});

await test('补跑在途：↻ 原地转圈、同一个节点、再点是空操作', () => {
  const retry = containerB.querySelector('.dsh-ct-retry');
  assert.ok(retry !== null, '补跑期间 ↻ 不该消失');
  assert.equal(retry.getAttribute('data-busy'), 'true', '在途应标记 data-busy（转圈且不给手型）');
  assert.ok(containerB.querySelector('.dsh-ct-retry-spin') !== null, '转的是图标本身，按钮位置不动');
  assert.match(retry.getAttribute('aria-label'), /channel timed out after 20000ms/, '在途标签同样报败因');
  const before = replyCalls;
  clickAt(retry);
  assert.equal(replyCalls, before, '在途再点是空操作');
});

await test('补跑落定后回到可切换的成功态', async () => {
  assert.ok(typeof releaseHeldReply === 'function', '补跑请求应还悬着');
  await act(async () => {
    releaseHeldReply();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  const retry = containerB.querySelector('.dsh-ct-retry');
  assert.equal(retry, null, '成功后 ↻ 退场');
  assert.match(containerB.querySelector('.dsh-ct-prose').className, /dsh-ct-prose-translated/, '补跑成功后回到成功态');
  assert.ok(containerB.querySelector('.dsh-ct-hotspot') !== null, '成功后左缘换成窄带');
  assert.equal(containerB.textContent.includes('【译】Broken block'), true, '应显示重跑得到的译文');
});

await test('失败→在途的迁移不重挂载 ↻：键盘焦点不掉回 body', async () => {
  const containerD = document.createElement('div');
  document.body.appendChild(containerD);
  const rootD = renderRow('ax4', 'Broken block again', containerD);
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

  const before = containerD.querySelector('.dsh-ct-retry');
  before.focus();
  assert.ok(document.activeElement === before, '前置：↻ 应已获得焦点');

  holdNextReply = true;
  act(() => {
    before.dispatchEvent(
      new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    );
  });

  const after = containerD.querySelector('.dsh-ct-retry');
  assert.ok(after === before, '补跑期间不得重挂载 ↻（同一个 DOM 节点）');
  assert.ok(document.activeElement === after, '补跑期间键盘焦点必须还留在 ↻ 上');
  assert.equal(after.getAttribute('data-busy'), 'true', '此时应是转圈态');

  await act(async () => {
    releaseHeldReply();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  act(() => rootD.unmount());
});

act(() => rootB.unmount());

const containerC = document.createElement('div');
document.body.appendChild(containerC);
const rootC = renderRow('ax3', 'Broken block once more', containerC);
await act(async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
});

await test('失败块：键盘 Enter 在 ↻ 上取消默认点击，且只发一次请求', async () => {
  const retry = containerC.querySelector('.dsh-ct-retry');
  assert.match(containerC.querySelector('.dsh-ct-prose').className, /dsh-ct-prose-failed/, '前置：首跑应已落定为失败');
  const before = replyCalls;
  holdNextReply = true;
  const enter = new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
  act(() => { retry.dispatchEvent(enter); });
  assert.equal(enter.defaultPrevented, true, 'Enter 要取消浏览器对按钮的默认激活');
  assert.equal(replyCalls, before + 1, 'Enter 应只发起一次补跑');
  await act(async () => { releaseHeldReply(); });
});

act(() => rootC.unmount());

const containerJ = document.createElement('div');
document.body.appendChild(containerJ);
const sentBatchesJ = [];
const storeJ = createTranslateStore(async (blocks) => {
  sentBatchesJ.push([...blocks]);
  return blocks.map((block) => ({ translated: block, ok: false, detail: 'channel timed out after 20000ms' }));
});
const rootJ = renderRow('ax10', 'ignored', containerJ, storeJ, {
  node: {
    data: {
      status: 'settled',
      turn: 1,
      step: 1,
      blocks: [
        { kind: 'text', text: 'Two failed blocks: first' },
        { kind: 'text', text: 'Two failed blocks: second' },
      ],
    },
    anchorSeq: '10',
  },
});
await act(async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
});

await test('一行两块失败：点哪一块的 ↻ 就只重发那一块', async () => {
  const retries = containerJ.querySelectorAll('.dsh-ct-retry');
  assert.equal(retries.length, 2, '两块失败各留一个 ↻');
  sentBatchesJ.length = 0;
  clickAt(retries[1]);
  assert.equal(sentBatchesJ.length, 1, '点一次 ↻ 只发一次补跑请求');
  assert.deepEqual(sentBatchesJ[0], ['Two failed blocks: second'], '补跑只带被点的那一块，另一块原地不动');
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
});

act(() => rootJ.unmount());


const containerD = dom.window.document.createElement('div');
document.body.appendChild(containerD);
const factoryCalls = [];
const rootD = renderRow('ax4', 'Caption', containerD, undefined, {
  node: {
    data: {
      status: 'settled',
      turn: 1,
      step: 1,
      blocks: [
        { kind: 'text', text: 'Caption' },
        { kind: 'image', attachment: { id: 'img-1' } },
        { kind: 'image', attachment: { id: 'img-2' } },
      ],
    },
    anchorSeq: '4',
  },
  renderFactorySlot: (name, props) => {
    factoryCalls.push({ name, props });
    return createElement('div', { className: 'factory-images' });
  },
  loadImage: (attachment) => `blob:${attachment.id}`,
});
await act(async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
});

await test('连续图片组走宿主 conversation.images.content Factory，带上会话授权加载器', () => {
  assert.ok(factoryCalls.length >= 1, '图片组应当调 Factory');
  const last = factoryCalls[factoryCalls.length - 1];
  assert.equal(last.name, 'conversation.images.content');
  assert.deepEqual(last.props.images, [{ attachment: { id: 'img-1' } }, { attachment: { id: 'img-2' } }]);
  assert.equal(last.props.align, 'start');
  assert.equal(typeof last.props.loadImage, 'function', '加载器要原样交给画廊');
  assert.ok(containerD.querySelector('.factory-images'), 'Factory 的产物要落到行里');
});

act(() => rootD.unmount());

const containerE = dom.window.document.createElement('div');
document.body.appendChild(containerE);
const rootE = renderRow('ax5', 'Settled prose', containerE, undefined, {
  node: {
    data: { status: 'settled', turn: 1, step: 1, blocks: [{ kind: 'text', text: 'Settled prose' }], finalNode: { seq: 9, messageId: 'm-9' } },
    anchorSeq: '5',
  },
});
await act(async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
});
await test('落定且带 messageId 的正文带选区引用源标记', () => {
  assert.ok(containerE.querySelector('.md[data-text-interaction-source]'), '宿主据此认出可引用的源');
});
act(() => rootE.unmount());

const containerF = dom.window.document.createElement('div');
document.body.appendChild(containerF);
const rootF = renderRow('ax6', 'Streaming prose', containerF, undefined, {
  node: {
    data: { status: 'running', turn: 1, step: 1, blocks: [{ kind: 'text', text: 'Streaming prose' }] },
    anchorSeq: '6',
  },
});
await act(async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
});
await test('流式正文不带选区引用源标记', () => {
  assert.equal(containerF.querySelector('.md[data-text-interaction-source]'), null);
});
act(() => rootF.unmount());

function renderReasoningRow(rowKey, foldedReplies, container, overrides = {}) {
  return renderRow(rowKey, 'thinking...', container, undefined, {
    node: {
      data: { status: 'settled', turn: 1, step: 1, blocks: [{ kind: 'reasoning', text: 'thinking about it' }] },
      anchorSeq: rowKey.slice(1),
    },
    groupPart: 'reasoning',
    turnProcess: {
      foldable: true,
      open: false,
      setOpen: () => {},
      spec: { answerStep: 1, inlineReasoning: true },
    },
    usePresentation: (select) => select({ settledReasoningPreview: false, foldedReplies }),
    ...overrides,
  });
}

const containerG = dom.window.document.createElement('div');
document.body.appendChild(containerG);
const rootG = renderReasoningRow('ax7', 'all', containerG);
await act(async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
});
await test('保留全部回复时，折叠轮的思考行不被隐藏', () => {
  assert.equal(containerG.querySelector('[data-turn-process-inline]'), null);
});
act(() => rootG.unmount());

const containerH = dom.window.document.createElement('div');
document.body.appendChild(containerH);
const rootH = renderReasoningRow('ax8', 'final', containerH);
await act(async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
});
await test('只保留结论时，折叠轮的思考行被隐藏', () => {
  assert.ok(containerH.querySelector('[data-turn-process-inline]'), '与宿主 AssistantNodeView 同形');
});
act(() => rootH.unmount());

const containerI = dom.window.document.createElement('div');
document.body.appendChild(containerI);
const groupCalls = [];
const rootI = renderReasoningRow('ax9', 'final', containerI, {
  useGroupAction: (hidden, reveal) => {
    groupCalls.push({ hidden, reveal });
    return { current: null };
  },
});
await act(async () => {
  await new Promise((resolve) => setTimeout(resolve, 0));
});
await test('座位下发折叠钩子时，思考行的隐藏交给它而不是本地实现', () => {
  assert.ok(groupCalls.length >= 1, '宿主钩子应当被调用');
  assert.equal(groupCalls[0].hidden, true, '最终的隐藏态要传给宿主钩子');
  assert.equal(typeof groupCalls[0].reveal, 'function', '揭示回调也要一并交出');
});
act(() => rootI.unmount());

await test('改模型后当前行保留译文，另一个会话的同锚点同正文按新配置首跑', async () => {
  const first = document.createElement('div');
  const next = document.createElement('div');
  document.body.append(first, next);
  const text = 'Same anchor and text in different sessions';
  const firstRoot = renderRow('a100', text, first, undefined, row.options.inject('session-one'));
  await act(async () => {});
  assert.equal(first.querySelector('.md').textContent, `【译】${text}`);
  const before = replyCalls;

  await act(async () => { attachSettings('new-model'); });
  assert.equal(first.querySelector('.md').textContent, `【译】${text}`);
  assert.equal(replyCalls, before, '配置变更不重发当前行');

  const nextRoot = renderRow('a100', text, next, undefined, row.options.inject('session-two'));
  await act(async () => {});
  assert.equal(next.querySelector('.md').textContent, `【译】${text}`);
  assert.equal(replyCalls, before + 1, '新会话不能沿用旧行状态');
  act(() => {
    firstRoot.unmount();
    nextRoot.unmount();
  });
  first.remove();
  next.remove();
});

console.log(`${passed}/${total} passed`);
process.exit(passed === total ? 0 : 1);
