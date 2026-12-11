import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { importBlockStart, shortFormId } from '../src/form-model.js';
import { zh } from '../src/client/locales.js';

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), '..');

globalThis.document = {
  querySelector: () => null,
  createElement: () => ({ dataset: {}, textContent: '' }),
  head: { appendChild: () => {} },
};

let buttons = [];
let switches = [];
const primitives = {
  IconQuestionOutlineRegular: () => null,
  IconInspectOutlineRegular: () => null,
  IconDownloadOutlineRegular: () => null,
  IconBranchOutlineRegular: () => null,
  IconCheckOutlineRegular: () => createElement('span', { 'data-icon': 'check' }),
  MarkdownText: ({ text, variant }) => createElement(
    'div',
    { 'data-markdown': String(variant ?? 'body') },
    text,
  ),
  MarkdownDelegateProvider: ({ children }) => createElement('div', { 'data-markdown-delegate': 'yes' }, children),
  Button: (props) => {
    buttons.push(props);
    return createElement(
      'button',
      { disabled: props.disabled === true, type: 'button', title: props.title },
      props.icon ?? null,
      props.children,
    );
  },
  Tag: ({ children }) => createElement('span', null, children),
};

const registrations = [];
let exported;
globalThis.window = {
  __ModuleLoader__: {
    load: ({ factory }) => {
      exported = factory((specifier) => {
        if (specifier === 'react') return require('react');
        if (specifier === 'react/jsx-runtime') {
          const runtime = require('react/jsx-runtime');
          return { ...runtime, jsx(type, props, key) {
            if (type === 'button' && props.role === 'switch') switches.push(props);
            return runtime.jsx(type, props, key);
          } };
        }
        if (specifier === '@deepseek-ai/dsh-client-ui-primitives') return primitives;
        throw new Error(`module table miss: ${specifier}`);
      });
    },
  },
};

await import(`${pathToFileURL(join(root, 'lib', 'client.js')).href}?render=${String(Date.now())}`);

const forkRequests = [];
const configWrites = [];
const configListeners = new Set();
const configState = { status: 'ready', value: { grillingEnhanced: true }, writable: true, revision: 3 };
const configForm = {
  getSnapshot: () => ({ ...configState, value: { ...configState.value } }),
  subscribe: (listener) => { configListeners.add(listener); return () => { configListeners.delete(listener); }; },
  set: async (field, value) => {
    configWrites.push([field, value]);
    configState.value = { ...configState.value, [field]: value };
    for (const listener of configListeners) listener();
    return true;
  },
};
const ctx = {
  effect: (fn) => { fn(); return () => {}; },
  locale: { register: () => () => {} },
  slots: {
    inject: (_key, callback) => { callback(); return () => {}; },
    register: (options, component) => { registrations.push({ options, component }); return () => {}; },
  },
  sessions: { fork: (opts) => { forkRequests.push(opts); return Promise.resolve('child-1'); } },
  uiWorkspace: { openSession: () => {} },
  configForms: {
    get: () => configForm,
    whileServed: (_namespaces, register) => register(),
  },
};
exported.apply(ctx);

const tail = registrations.find((entry) => entry.options.name === 'conversation.chat.turnTail');
const row = registrations.find((entry) => entry.options.name === 'tool.call.toolview');
const card = registrations.find((entry) => entry.options.name === 'plugins.bundle.config');
assert.ok(tail !== undefined, '表单没有注册进 conversation.chat.turnTail');
assert.ok(row !== undefined, '工具行没有注册进 tool.call.toolview');
assert.ok(card !== undefined, '配置卡没有注册进 plugins.bundle.config');

function translate(key, params) {
  const text = zh[key];
  assert.ok(text !== undefined, `字典里没有键 ${key}`);
  if (params === undefined) return text;
  return text.replace(/\{(\w+)\}/g, (_match, name) => {
    assert.ok(name in params, `${key} 少了参数 ${name}`);
    return String(params[name]);
  });
}

const footerOf = (markup) => /<div class="dsg-footer">.*?<\/div><\/div>/.exec(markup)?.[0] ?? '';

function decodeEntities(text) {
  return text
    .replace(/&middot;/g, '·')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'");
}

const CALL = 'call-1';
const blockWith = (callId, body) => (
  body === '' ? `${importBlockStart(callId)}\n【/拷问作答】` : `${importBlockStart(callId)}\n${body}\n【/拷问作答】`
);
const blockOf = (body) => blockWith(CALL, body);

const argsRaw = JSON.stringify({
  questions: [
    {
      type: 'multi',
      question: 'Host 权威层怎么改？',
      options: [
        { label: 'A：扩展 /archive/guardCheck' },
        { label: 'B：新建一层（推荐）' },
      ],
    },
    { type: 'free', question: '范围呢？' },
  ],
});
const plainArgsRaw = JSON.stringify({
  questions: [{ type: 'multi', question: '不带推荐的一题', options: [{ label: '甲：这样' }, { label: '乙：那样' }] }],
});
const shown = JSON.stringify({ ok: true, message: 'form shown' });
const hidden = JSON.stringify({ ok: false, message: 'An earlier form is still waiting for the answer.' });
const settled = (text, extra = {}) => ({
  kind: 'tool-result',
  callId: CALL,
  seq: 5,
  call: { name: 'grilling_form', argsRaw: extra.argsRaw ?? argsRaw },
  content: [{ type: 'text', text }],
  isError: false,
  ...extra,
});
const turnOf = (options = {}) => ({ turn: 4, start: { seq: 3 }, end: { seq: options.endSeq ?? 8 }, ...options });
const SESSION_KEY = 'dsh-matt-plus.sess-1';

let passed = 0;
let total = 0;
function test(name, fn) {
  total++;
  try {
    fn();
    console.log(`  ✓ [PASS] ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ✗ [FAIL] ${name}: ${err.message}`);
    throw err;
  }
}

async function testAsync(name, fn) {
  total++;
  try {
    await fn();
    console.log(`  ✓ [PASS] ${name}`);
    passed++;
  } catch (err) {
    console.error(`  ✗ [FAIL] ${name}: ${err.message}`);
    throw err;
  }
}

function fakeStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => { map.set(key, value); },
  };
}

class ComposerElement {
  constructor(tagName, attributes = {}, childNodes = [], textContent = '') {
    Object.assign(this, { tagName, attributes, childNodes, textContent });
  }
  getAttribute(name) { return this.attributes[name] ?? null; }
  hasAttribute(name) { return this.getAttribute(name) !== null; }
  matches(selectors) {
    return selectors.split(', ').some((selector) => this.hasAttribute(selector.slice(1, -1)));
  }
}
globalThis.Element = ComposerElement;

function composerTarget(detect, props) {
  const atomTypes = [...props.atomTypes ?? []];
  const paragraphs = detect.split('\n').map((line) => new ComposerElement('P', {}, line
    .split(/(\ufffc)/).filter(Boolean).map((part) => part === '\ufffc'
      ? new ComposerElement('SPAN', { [`data-composer-${atomTypes.shift() ?? 'chip'}`]: '' })
      : new ComposerElement('SPAN', { 'data-lexical-text': 'true' }, [], part))));
  const editor = new ComposerElement('DIV', { contenteditable: 'true', 'data-lexical-editor': 'true' }, paragraphs);
  const conversation = new ComposerElement('DIV', { 'data-conversation-session': 'sess-1' });
  editor.closest = () => conversation;
  conversation.querySelectorAll = () => props.unknownEditor ? [] : [editor];
  return { closest: () => conversation };
}

function html(props = {}) {
  const drafts = [];
  const edits = [];
  const forked = [];
  const detect = props.detect ?? props.draft ?? '';
  const rounds = props.rounds ?? { 4: props.call ?? settled(shown) };
  if (props.earlier !== undefined) rounds[3] = props.earlier;
  if (props.later !== undefined) rounds[5] = props.later;
  const chat = {
    locations: {
      getTurn: (turn) => (rounds[turn] === undefined ? [] : [`${turn}:0`]),
    },
    nodes: { get: (key) => ({ kind: 'tool-call', data: { root: rounds[key.split(':')[0]] } }) },
    timeline: { turnOrder: Object.keys(rounds).map(Number) },
    legacy: { nodes: props.nodes ?? [] },
  };
  buttons = [];
  const markup = renderToStaticMarkup(createElement(tail.component, {
    turn: props.turn ?? turnOf(),
    seq: props.seq ?? 6,
    sessionId: 'sess-1',
    t: translate,
    inputActions: {
      captureInsertion: () => ({ draftRev: props.liveRev ?? 2, start: detect.length, end: detect.length }),
      insertText(text, span) {
        edits.push({ text, ...span });
        if (props.rejectEdit) return false;
        assert.equal(span.draftRev, 2);
        assert.doesNotMatch(detect.slice(span.start, span.end), /\ufffc/);
        drafts.push(detect.slice(0, span.start) + text + detect.slice(span.end));
        return true;
      },
    },
    useInput: (selector) => selector({ draft: props.draft ?? '', draftRev: 2, phase: props.phase ?? 'plain' }),
    useConversation: (selector) => selector({ views: { get: () => chat } }),
    forkAt: (seq) => { forked.push(seq); return Promise.resolve(); },
    ...props,
  }));
  const renderedButtons = [...buttons];
  return {
    markup, drafts, edits, forked, buttons: renderedButtons,
    importAnswers: () => renderedButtons.find((button) => button.className === 'dsg-import')?.onClick({
      currentTarget: composerTarget(detect, props),
    }),
  };
}

function rowHtml(block, props = {}) {
  buttons = [];
  const markup = renderToStaticMarkup(createElement(row.component, {
    block,
    toolName: 'grilling_form',
    callId: CALL,
    sessionId: 'sess-1',
    t: translate,
    ...props,
  }));
  return { markup, buttons: [...buttons] };
}

function cardHtml(props = {}) {
  switches = [];
  return renderToStaticMarkup(createElement(card.component, { t: translate, form: configForm, ...props }));
}


test('表单注册在轮次尾部槽位（自有 id 与字典），工具行按 wire 工具名照旧注册', () => {
  assert.equal(tail.options.id, '@lynn123411/dsh-matt-plus');
  assert.equal(tail.options.locale, 'mattPlus');
  assert.equal(row.options.key, 'grilling_form');
});

test('配置卡注册在插件页：key 是包名，字典与表单两半都在', () => {
  assert.equal(card.options.key, '@lynn123411/dsh-matt-plus');
  assert.equal(card.options.locale, 'mattPlus');
  assert.equal(typeof card.options.inject, 'function');
  assert.equal(card.options.inject().form, configForm);
});

test('配置卡：单个开关读写 grilling 增强，关联关闭后的影响说明', () => {
  const markup = cardHtml();
  assert.match(markup, /Grilling 增强/);
  assert.match(markup, /已有表单仍可作答/);
  assert.doesNotMatch(markup, /拨动立即生效/);
  assert.equal(switches.length, 1);
  assert.equal(switches[0]['aria-checked'], true);
  assert.equal(switches[0].disabled, false);
  assert.ok(markup.includes(`id="${switches[0]['aria-describedby']}"`));

  configWrites.length = 0;
  switches[0].onClick();
  assert.deepEqual(configWrites, [['grillingEnhanced', false]]);
  cardHtml();
  assert.equal(switches[0]['aria-checked'], false);
  switches[0].onClick();
  assert.deepEqual(configWrites[1], ['grillingEnhanced', true]);
});

test('配置卡：配置还没就绪或不可写时开关是禁用的，值按默认开着画', () => {
  for (const snapshot of [{ status: 'loading' }, { status: 'ready', value: {}, writable: false }]) {
    cardHtml({ form: { ...configForm, getSnapshot: () => snapshot } });
    assert.equal(switches[0]['aria-checked'], true);
    assert.equal(switches[0].disabled, true);
  }
});

test('配置卡：宿主服务不了这份配置时只留一行说明', () => {
  const unavailable = { ...configForm, getSnapshot: () => ({ status: 'unavailable' }) };
  const markup = cardHtml({ form: unavailable });
  assert.match(markup, /当前 profile 不提供这组配置/);
  assert.equal(switches.length, 0);
});


test('刚投出：题号、题干、选项、推荐徽标、自填框、导入键都在；没有标题、展开正文与选项说明', () => {
  globalThis.localStorage = fakeStorage();
  const { markup } = html();
  assert.match(markup, /dsg-number">1\.</);
  assert.match(markup, /dsg-number">2\.</);
  assert.match(markup, /Host 权威层怎么改？/);
  assert.match(markup, /A：扩展 \/archive\/guardCheck/);
  assert.match(markup, /B：新建一层/);
  assert.match(markup, /推荐/);
  assert.match(markup, /范围呢？/);
  assert.match(markup, /<textarea/);
  assert.match(markup, /导入输入框/);
  assert.doesNotMatch(markup, /dsg-header|dsg-detail|dsg-optionDescription/);
  assert.match(markup, /已填 1 \/ 2 题/);
});

test('摊开、不折叠：可填时页面上没有折叠行，也没有卡片壳', () => {
  globalThis.localStorage = fakeStorage();
  const { markup } = html();
  assert.doesNotMatch(markup, /dsg-row/);
  assert.doesNotMatch(markup, /dsg-card/);
});


const runCodeRoot = (subCalls) => ({
  kind: 'tool-result',
  callId: 'call-run',
  seq: 5,
  call: { name: 'run_code', argsRaw: JSON.stringify({ code: 'await tools.grilling_form({...})', description: '交一轮问题' }) },
  content: [{ type: 'text', text: '(run_code completed with no output)' }],
  isError: false,
  subCalls,
});

const dispatchedForm = (overrides = {}) => ({
  kind: 'tool-result',
  callId: 'call-run:ptc:1',
  parentCallId: 'call-run',
  seq: 6,
  call: { name: 'grilling_form', argsRaw },
  content: [{ type: 'text', text: shown }],
  isError: false,
  subCalls: [],
  ...overrides,
});

test('PTC：表在 run_code 的子调用里时，轮次尾部照样把整张表画出来', () => {
  globalThis.localStorage = fakeStorage();
  const { markup } = html({ call: runCodeRoot([dispatchedForm()]) });
  assert.match(markup, /dsg-number">1\.</);
  assert.match(markup, /Host 权威层怎么改？/);
  assert.match(markup, /范围呢？/);
  assert.match(markup, /导入输入框/);
});

test('PTC：run_code 里没有这张表时什么都不画', () => {
  globalThis.localStorage = fakeStorage();
  const otherChild = { ...dispatchedForm(), call: { name: 'bash', argsRaw: '{}' } };
  assert.equal(html({ call: runCodeRoot([otherChild]) }).markup, '');
});

test('本轮没有这张表：什么都不画', () => {
  globalThis.localStorage = fakeStorage();
  assert.equal(html({ turn: { turn: 9, start: { seq: 30 }, end: { seq: 35 } } }).markup, '');
});

test('没投出的一轮：尾部什么都不画（那句说明归工具行）', () => {
  globalThis.localStorage = fakeStorage();
  assert.equal(html({ call: settled(hidden) }).markup, '');
});

test('结果形状不认识的轮次不画：读不出「投出去了」，两个注册项都不动', () => {
  globalThis.localStorage = fakeStorage();
  const legacy = settled(JSON.stringify({ pending: true, message: 'old' }), {
    argsRaw: JSON.stringify({ questions: [{ id: 'a', question: '选哪个？', multi_select: false, options: [{ label: '甲' }] }] }),
  });
  assert.equal(html({ call: legacy }).markup, '');
});

test('推荐项默认勾上；取消掉之后不再勾回来（「清空过」与「没作答」分得开）', () => {
  globalThis.localStorage = fakeStorage();
  assert.match(html().markup, /data-checked="true"/);
  globalThis.localStorage = fakeStorage({
    [SESSION_KEY]: JSON.stringify({ [CALL]: { 1: { selected: [], custom: '' } } }),
  });
  assert.doesNotMatch(html().markup, /data-checked="true"/);
});

test('刷新后恢复：storage 里的勾选与自填回到表单上', () => {
  globalThis.localStorage = fakeStorage({
    [SESSION_KEY]: JSON.stringify({ [CALL]: { 1: { selected: ['B：新建一层'], custom: '我自己的补充' } } }),
  });
  const { markup } = html();
  assert.match(markup, /data-checked="true"/);
  assert.match(markup, /我自己的补充/);
});

test('表单上没有提交键：提交权只在原生输入框的发送键上', () => {
  globalThis.localStorage = fakeStorage();
  const { markup } = html();
  assert.doesNotMatch(markup, /提交/);
  assert.doesNotMatch(markup, /发送/);
  assert.doesNotMatch(markup, /Submit/i);
});

test('推荐徽标与选项文字分工：文字里不带「（推荐）」，徽标另画', () => {
  globalThis.localStorage = fakeStorage();
  const { markup } = html();
  assert.doesNotMatch(markup, /B：新建一层（推荐）/);
  assert.match(markup, />推荐</);
});

test('导入键：还没导入时是「导入输入框」，草稿里已经是当前那份时变「已导入」', () => {
  globalThis.localStorage = fakeStorage({
    [SESSION_KEY]: JSON.stringify({ [CALL]: { 1: { selected: ['B：新建一层'], custom: '' } } }),
  });
  const fresh = html();
  assert.match(fresh.markup, /导入输入框/);
  assert.doesNotMatch(fresh.markup, /已导入/);
  const imported = html({ draft: blockOf('1.\n- B：新建一层') });
  assert.match(imported.markup, /已导入/);
  assert.doesNotMatch(imported.markup, />导入输入框</);
  assert.match(footerOf(imported.markup), /data-icon="check"/);
  assert.doesNotMatch(footerOf(fresh.markup), /data-icon="check"/);
});

test('导入键：表单改过之后草稿里那份就旧了——按键变「更新输入框」，草稿再点一次才追上', () => {
  globalThis.localStorage = fakeStorage({
    [SESSION_KEY]: JSON.stringify({ [CALL]: { 1: { selected: ['B：新建一层'], custom: '' } } }),
  });
  const stale = html({ draft: blockOf('1.\n- A：扩展 /archive/guardCheck') });
  assert.match(stale.markup, /更新输入框/);
});

test('导入键：什么都没填时也能按（「我明确什么都没选」要能提交出去），按键上没有禁用与提示语', () => {
  globalThis.localStorage = fakeStorage();
  const empty = html({ call: settled(shown, { argsRaw: plainArgsRaw }) });
  const button = empty.buttons.find((candidate) => candidate.className === 'dsg-import');
  assert.notEqual(button.disabled, true, '空作答照导，按键不置灰');
  assert.equal(button.title, undefined, '没有「先去作答」这类提示语，因为没有什么可拦的');
});

test('点导入：把作答写进原生草稿（带这张表的记号与题号行，块在前、原有文字随后）', () => {
  globalThis.localStorage = fakeStorage({
    [SESSION_KEY]: JSON.stringify({ [CALL]: { 2: { selected: [], custom: '只改插件' } } }),
  });
  const { drafts, importAnswers } = html({ draft: '我另外想说一句。' });
  importAnswers();
  assert.equal(
    drafts[0],
    `${blockOf('1.\n- B：新建一层\n2.\n- 只改插件')}\n\n我另外想说一句。`,
  );
});

test('首次插入、重复更新与已同步状态都保留文件、引用和命令原子', () => {
  globalThis.localStorage = fakeStorage();
  const expanded = '/goal 参数 README.md\n> 引用内容';
  const detect = '\ufffc 参数 \ufffc\n\ufffc';
  const atomTypes = ['command', 'chip', 'quote'];
  const first = html({ draft: expanded, detect, phase: 'claimed', atomTypes });
  first.importAnswers();
  const old = blockOf('1.\n- B：新建一层');
  assert.deepEqual(first.drafts, [`${detect}\n\n${old}`]);
  assert.deepEqual(first.edits, [{ start: detect.length, end: detect.length, draftRev: 2, text: `\n\n${old}` }]);

  globalThis.localStorage = fakeStorage({ [SESSION_KEY]: JSON.stringify({ [CALL]: { 2: { custom: '修改作答' } } }) });
  const updated = blockOf('1.\n- B：新建一层\n2.\n- 修改作答');
  const repeated = html({ draft: `${expanded}\n\n${old}`, detect: first.drafts[0], phase: 'claimed', atomTypes });
  repeated.importAnswers();
  assert.deepEqual(repeated.drafts, [`${detect}\n\n${updated}`]);
  assert.equal(repeated.edits.length, 1);
  assert.ok(repeated.edits[0].start > detect.length);

  const current = html({ draft: `${expanded}\n\n${updated}`, detect: repeated.drafts[0], phase: 'claimed', atomTypes });
  assert.equal(current.buttons.find((button) => button.className === 'dsg-import').disabled, true);
  current.importAnswers();
  assert.deepEqual(current.edits, []);
});

test('草稿忙碌、修订冲突或 DOM 范围不明时不写入，宿主拒绝时不作第二次写入', () => {
  globalThis.localStorage = fakeStorage();
  for (const props of [{ phase: 'sending' }, { liveRev: 3 }, { unknownEditor: true }, { detect: '其他文本' }]) {
    const result = html({ draft: '用户原稿', ...props });
    result.importAnswers();
    assert.deepEqual(result.edits, []);
  }
  const rejected = html({ draft: '用户原稿', rejectEdit: true });
  rejected.importAnswers();
  assert.equal(rejected.edits.length, 1);
  assert.deepEqual(rejected.drafts, []);
});


test('点「从这里分叉」：用**本轮结束点**调用注入的动作，不是收尾助手那条的位置', () => {
  globalThis.localStorage = fakeStorage();
  const { markup, forked, buttons } = html();
  assert.match(markup, /从这里分叉/);
  buttons.find((button) => button.className === 'dsg-fork').onClick();
  assert.deepEqual(forked, [8]);
});

await testAsync('分叉等待期间只提交一次，失败后可重试', async () => {
  let fail;
  const requests = [];
  const { buttons, markup } = html({
    forkAt: (seq) => {
      requests.push(seq);
      if (requests.length === 1) return new Promise((_resolve, reject) => { fail = reject; });
      return Promise.resolve();
    },
  });
  const { onClick } = buttons.find((button) => button.className === 'dsg-fork');
  assert.match(markup, /role="status"/);
  const pending = onClick();
  await onClick();
  assert.deepEqual(requests, [8]);
  fail(new Error('fork failed'));
  await pending;
  await onClick();
  assert.deepEqual(requests, [8, 8]);
});

test('本轮结束位置拿不到时不画那个键（不拿收尾助手那条冒充切点）', () => {
  globalThis.localStorage = fakeStorage();
  const { markup } = html({ turn: turnOf({ end: undefined }) });
  assert.doesNotMatch(markup, /从这里分叉/);
  assert.match(markup, /导入输入框/, '表的其它部分照旧');
});

test('槽位没给分叉动作时也不画那个键（不画一个点了没用的键）', () => {
  globalThis.localStorage = fakeStorage();
  const { markup } = html({ forkAt: undefined });
  assert.doesNotMatch(markup, /从这里分叉/);
  assert.match(markup, /导入输入框/);
});


const replyNode = (text, seq = 9, kind = 'user') => ({ kind, seq, content: [{ type: 'text', text }] });
test('历史块缺少完整记录证明时不冻结，避免截断窗口误认', () => {
  globalThis.localStorage = fakeStorage();
  const first = settled(shown, { callId: 'first-abcd', seq: 5 });
  const second = settled(shown, { callId: 'second-abcd', seq: 10 });
  const old = replyNode('【拷问作答 abcd】\n2.\n- 历史回答\n【/拷问作答】', 12);
  const unique = html({ call: first, nodes: [first, old] }).markup;
  assert.doesNotMatch(unique, /data-readonly="true"/);
  assert.doesNotMatch(unique, /历史回答/);
  assert.doesNotMatch(html({ call: first, nodes: [first, second, old] }).markup, /data-readonly="true"/);
  assert.doesNotMatch(html({ call: second, nodes: [first, second, old] }).markup, /data-readonly="true"/);
});
test('完整事件窗口把旧答复恢复到当时待答表，窗口截断时撤销', () => {
  globalThis.localStorage = fakeStorage();
  const text = '【拷问作答 call1】\n2.\n- 历史回答\n【/拷问作答】';
  const events = [
    { type: 'tool/call', seq: 3, data: { name: 'grilling_form', callId: CALL, arguments: argsRaw } },
    { type: 'tool/result', seq: 5, data: { message: { toolCallId: CALL, content: [{ type: 'text', text: shown }] } } },
    { type: 'user/message', seq: 9, data: { content: [{ type: 'text', text }] } },
  ];
  const eventSource = (hasMore) => ({ subscribe: () => () => {}, getSnapshot: () => ({ hasMore, entries: events.map((event) => ({ type: 'event', event })) }) });
  const props = { nodes: [settled(shown), replyNode(text)], useSession: (select) => select({ openState: 'open' }) };
  events[2].data.content[0].text = '【拷问作答 all1】\n2.\n- 历史回答\n【/拷问作答】';
  assert.match(html({ ...props, eventSource: eventSource(false) }).markup, /历史回答/);
  assert.doesNotMatch(html({ ...props, eventSource: eventSource(true) }).markup, /data-readonly="true"/);
});
const summaryText = (markup) => decodeEntities(/本轮已过[^<]*/.exec(markup)?.[0] ?? '');

test('冻结：整块不可折叠、始终摊开——摘要行留着但不可点、没有箭头，表就在下面', () => {
  globalThis.localStorage = fakeStorage({
    [SESSION_KEY]: JSON.stringify({ [CALL]: { 1: { selected: ['B：新建一层'], custom: '自填的补充' }, 2: { selected: [], custom: '' } } }),
  });
  const { markup } = html({ nodes: [settled(shown), replyNode(blockOf('1.\n- B：新建一层\n2.\n- 自填的补充'))] });
  assert.match(markup, /data-readonly="true"/);
  assert.doesNotMatch(markup, /class="dsg-frozen[" ]/, '不再用折叠行承载');
  assert.match(summaryText(markup), /^本轮已过 · 2 题 · 已填 2$/);
  assert.match(markup, /dsg-summaryIcon/, '问号图标留着，只去掉箭头');
  assert.match(markup, /Host 权威层怎么改？/);
  assert.match(markup, /范围呢？/);
  assert.match(markup, /data-checked="true"/);
  assert.match(markup, /<input class="dsg-optionInput" type="checkbox"[^>]*disabled=""/);
  assert.match(markup, /自填的补充/);
  assert.match(markup, /<textarea[^>]*\sreadonly=""/i);
  assert.doesNotMatch(markup, /dsg-answer/);
  assert.doesNotMatch(markup, /导入输入框/);
  assert.match(markup, /从这里分叉/);
});

test('冻结：摘要行只是文字，不是键——它既拦不住也不能被点开', () => {
  globalThis.localStorage = fakeStorage();
  const { markup, buttons } = html({ nodes: [settled(shown), replyNode(blockOf('2.\n- 只改插件'))] });
  assert.match(markup, /本轮已过 · 2 题 · 已填 1/);
  assert.equal(buttons.length, 1, '冻结时页面上只有分叉一个键，摘要行不在其中');
  assert.equal(buttons[0].className, 'dsg-fork');
});

test('冻结：摘要只说这轮的题数与答了几题；块里没有的题就是没作答，推荐默认不勾回来', () => {
  globalThis.localStorage = fakeStorage();
  const { markup } = html({ nodes: [settled(shown), replyNode(blockOf('2.\n- 只改插件'))] });
  assert.match(summaryText(markup), /^本轮已过 · 2 题 · 已填 1$/);
  assert.equal([...markup.matchAll(/data-checked="true"/g)].length, 0);
});

test('冻结：按实发消息重画——输入框里改过的以那条消息为准，不是表单里那份', () => {
  globalThis.localStorage = fakeStorage({
    [SESSION_KEY]: JSON.stringify({ [CALL]: { 1: { selected: ['A：扩展 /archive/guardCheck'], custom: '' }, 2: { selected: [], custom: '表单里那份' } } }),
  });
  const { markup } = html({
    nodes: [settled(shown), replyNode(blockOf('1.\n- B：新建一层\n- 消息里补的一句\n2.\n- 只改插件'))],
  });
  assert.match(markup, /消息里补的一句/);
  assert.doesNotMatch(markup, /表单里那份/, '实发消息里没有的，不许从本地那份补上');
});

test('冻结：只认带着这张表记号的那条发言——转向消息、聊别的事、别的表的块都不锁它', () => {
  globalThis.localStorage = fakeStorage();
  const steering = html({ nodes: [settled(shown), replyNode('边跑边补一句', 7, 'steering')] });
  assert.doesNotMatch(steering.markup, /data-readonly="true"/);
  assert.match(steering.markup, /导入输入框/);
  const chatty = html({ nodes: [settled(shown), replyNode('我另外想说一句，没导入。')] });
  assert.doesNotMatch(chatty.markup, /data-readonly="true"/);
  const other = html({ nodes: [settled(shown), replyNode(`${importBlockStart('zzzz')}\n1.\n- 别的表\n【/拷问作答】`)] });
  assert.doesNotMatch(other.markup, /data-readonly="true"/);
});

test('冻结：不拿后面轮次的作答重画（只认这张表自己那块）', () => {
  globalThis.localStorage = fakeStorage();
  const { markup } = html({
    nodes: [
      settled(shown),
      replyNode(blockOf('2.\n- 先答的'), 9),
      replyNode(blockOf('1.\n- B：新建一层'), 20),
    ],
  });
  assert.match(markup, /先答的/);
  assert.equal([...markup.matchAll(/data-checked="true"/g)].length, 0, '后面那轮的勾选不许出现在这一轮的表上');
});

test('冻结：块在但坏了才退回本地那份（内容不凭空消失）', () => {
  globalThis.localStorage = fakeStorage({
    [SESSION_KEY]: JSON.stringify({ [CALL]: { 2: { selected: [], custom: '本地那份自填' } } }),
  });
  const { markup } = html({ nodes: [settled(shown), replyNode(blockOf('跟哪道题都对不上：随便'))] });
  assert.match(markup, /本地那份自填/);
});

test('冻结时不再有任何导入入口：只剩分叉键', () => {
  globalThis.localStorage = fakeStorage();
  const { markup, buttons } = html({ nodes: [settled(shown), replyNode(blockOf('2.\n- 只改插件'))] });
  assert.doesNotMatch(markup, /导入输入框/);
  assert.equal(buttons.length, 1, '冻结时只剩一个分叉键');
});


const replacing = (overrides = {}) => settled(shown, {
  callId: 'call-2',
  seq: 12,
  call: { name: 'grilling_form', argsRaw: JSON.stringify({ questions: [{ question: '更新的？' }], replace: true }) },
  ...overrides,
});

test('被取代：后面那一轮带 replace: true 投出过，这张表只剩一行字——两道题都不再画', () => {
  globalThis.localStorage = fakeStorage();
  const { markup } = html({ later: replacing() });
  assert.match(markup, /data-superseded="true"/);
  assert.match(markup, /提问表单已被后面那张取代/);
  assert.doesNotMatch(markup, /Host 权威层怎么改？/);
  assert.doesNotMatch(markup, /范围呢？/);
  assert.doesNotMatch(markup, /<textarea/);
  assert.doesNotMatch(markup, /导入输入框/);
  assert.doesNotMatch(markup, /从这里分叉/);
});

test('被取代：后面那张没投出去、或没带 replace: true 时，这张表照旧可填', () => {
  globalThis.localStorage = fakeStorage();
  const blocked = replacing({ content: [{ type: 'text', text: hidden }] });
  assert.doesNotMatch(html({ later: blocked }).markup, /提问表单已被后面那张取代/);
  const plain = settled(shown, { callId: 'call-2', seq: 12 });
  assert.doesNotMatch(html({ later: plain }).markup, /提问表单已被后面那张取代/);
});

test('被取代：自己那份作答块已经到了的表不显示「被取代」——它是已答的那张', () => {
  globalThis.localStorage = fakeStorage();
  const { markup } = html({ later: replacing(), nodes: [settled(shown), replyNode(blockOf('2.\n- 答了'))] });
  assert.doesNotMatch(markup, /提问表单已被后面那张取代/);
  assert.match(markup, /data-readonly="true"/);
});



const earlierArgs = JSON.stringify({
  questions: [
    { question: '同一句话？', options: [{ label: '甲：这样' }] },
    { question: '差一个字？' },
  ],
});
const carriedArgs = JSON.stringify({
  questions: [{ question: '同一句话？', options: [{ label: '甲：这样' }, { label: '乙：那样' }] }],
  replace: true,
});
const earlierForm = settled(shown, { callId: 'call-old', seq: 3, call: { name: 'grilling_form', argsRaw: earlierArgs } });
const seedOldAnswers = () => fakeStorage({
  [SESSION_KEY]: JSON.stringify({
    'call-old': { 1: { selected: ['甲：这样'], custom: '旧表填的' }, 2: { selected: [], custom: '不该搬' } },
  }),
});

test('旧表与当前表之间有引用时，拒绝跨引用一次替换两处', () => {
  globalThis.localStorage = seedOldAnswers();
  const old = blockWith(earlierForm.callId, '1.\n- 原作答');
  const current = blockOf('1.\n- 待更新');
  const result = html({
    earlier: earlierForm,
    call: settled(shown, { argsRaw: carriedArgs }),
    draft: `${old}\n\nREADME.md\n\n${current}`,
    detect: `${old}\n\n\ufffc\n\n${current}`,
  });
  result.importAnswers();
  assert.deepEqual(result.edits, []);
});

test('取代时搬勾选：题干一字不差的那道题带着旧表的勾选与自填，改过一个字的不带', () => {
  globalThis.localStorage = seedOldAnswers();
  const { drafts, importAnswers } = html({ earlier: earlierForm, call: settled(shown, { argsRaw: carriedArgs }) });
  const markup = html({ earlier: earlierForm, call: settled(shown, { argsRaw: carriedArgs }) }).markup;
  assert.match(markup, /data-checked="true"/, '新表上没有推荐项，勾上只可能来自搬运');
  assert.match(markup, /旧表填的/);
  assert.doesNotMatch(markup, /不该搬/, '题干差一个字就不搬');
  assert.deepEqual(drafts, [], '取代发生时不往草稿里写：要等用户自己点导入');
  importAnswers();
  assert.match(drafts[0], /- 甲：这样/);
  assert.match(drafts[0], /- 旧表填的/);
});

test('相隔 201 轮：成功取代表单后，只能填新表，并能导入迁移后的作答', () => {
  globalThis.localStorage = seedOldAnswers();
  const gap = Array.from({ length: 200 }, () => ({ kind: 'assistant' }));
  const newForm = settled(shown, { seq: 1000, argsRaw: carriedArgs });
  const rounds = Object.fromEntries([earlierForm, ...gap, newForm].map((block, index) => [index + 4, block]));
  const oldDraft = blockWith(earlierForm.callId, '1.\n- 原作答');
  const draft = `前文\n\n${oldDraft}\n\n后文`;
  const old = html({ rounds, turn: turnOf({ turn: 4 }) });
  assert.match(old.markup, /data-superseded="true"/);
  assert.doesNotMatch(old.markup, /<textarea|导入输入框/);
  const next = html({ rounds, turn: turnOf({ turn: 205 }), draft });
  assert.match(next.markup, /data-checked="true"/);
  assert.match(next.markup, /旧表填的/);
  assert.doesNotMatch(next.markup, /不该搬/);
  next.importAnswers();
  assert.deepEqual(next.drafts, [`前文\n\n${blockOf('1.\n- 甲：这样\n- 旧表填的')}\n\n后文`]);
});

test('取代时搬勾选：这一轮没点名取代就不搬（那不是取代，是又投了一张）', () => {
  globalThis.localStorage = seedOldAnswers();
  const withoutReplace = JSON.stringify({ questions: [{ question: '同一句话？', options: [{ label: '甲：这样' }, { label: '乙：那样' }] }] });
  const { markup } = html({ earlier: earlierForm, call: settled(shown, { argsRaw: withoutReplace }) });
  assert.doesNotMatch(markup, /data-checked="true"/);
  assert.doesNotMatch(markup, /旧表填的/);
});

test('取代时搬勾选：这一轮自己那份优先——用户已经动过的地方不让搬运盖回去', () => {
  globalThis.localStorage = seedOldAnswers();
  globalThis.localStorage.setItem(SESSION_KEY, JSON.stringify({
    'call-old': { 1: { selected: ['甲：这样'], custom: '旧表填的' } },
    [CALL]: { 1: { selected: ['乙：那样'], custom: '这一轮自己填的' } },
  }));
  const { markup } = html({ earlier: earlierForm, call: settled(shown, { argsRaw: carriedArgs }) });
  assert.match(markup, /这一轮自己填的/);
  assert.doesNotMatch(markup, /旧表填的/);
});



test('题干那一行写着题型：题号后面、题干前面，三种题型各写自己的词', () => {
  globalThis.localStorage = fakeStorage();
  const allTypes = JSON.stringify({
    questions: [
      { type: 'single', question: '单选那题', options: [{ label: '甲' }] },
      { type: 'multi', question: '多选那题', options: [{ label: '乙' }] },
      { type: 'free', question: '自由那题' },
    ],
  });
  const { markup } = html({ call: settled(shown, { argsRaw: allTypes }) });
  const heads = [...markup.matchAll(/<span class="dsg-number">(\d+)\.<\/span><span class="dsg-type">([^<]+)<\/span>/g)]
    .map((match) => [match[1], match[2]]);
  assert.deepEqual(heads, [['1', '单选'], ['2', '多选'], ['3', '自由']]);
});

test('题型照画出来的控件写：写了自由却带选项写「多选」，写了单选却没有选项写「自由」', () => {
  globalThis.localStorage = fakeStorage();
  const mismatched = JSON.stringify({
    questions: [
      { type: 'free', question: '带选项的自由题', options: [{ label: '甲' }] },
      { type: 'single', question: '没有选项的单选' },
    ],
  });
  const { markup } = html({ call: settled(shown, { argsRaw: mismatched }) });
  const labels = [...markup.matchAll(/<span class="dsg-type">([^<]+)<\/span>/g)].map((match) => match[1]);
  assert.deepEqual(labels, ['多选', '自由']);
});

test('单选题：勾选框上再点别的项就换掉上一个（一题至多一项），题面照旧把两项都画出来', () => {
  globalThis.localStorage = fakeStorage();
  const single = JSON.stringify({
    questions: [{ type: 'single', question: '继续吗？', options: [{ label: '继续（推荐）' }, { label: '停一下' }] }],
  });
  const { markup, buttons } = html({ call: settled(shown, { argsRaw: single }) });
  assert.match(markup, /继续/);
  assert.match(markup, /停一下/);
  assert.equal([...markup.matchAll(/data-checked="true"/g)].length, 1, '推荐项默认勾上一项');
  const importButton = buttons.find((button) => button.className === 'dsg-import');
  assert.notEqual(importButton, undefined);
});

test('单选题的选项行挂单选标记，多选不挂——画的圈与方框靠这个标记分派', () => {
  globalThis.localStorage = fakeStorage();
  const single = JSON.stringify({
    questions: [{ type: 'single', question: '继续吗？', options: [{ label: '继续' }] }],
  });
  const singleMarkup = html({ call: settled(shown, { argsRaw: single }) }).markup;
  assert.match(singleMarkup, /<div class="dsg-option dsg-optionSingle"/, '单选那题的选项行带单选标记');
  const multiMarkup = html().markup;
  assert.match(multiMarkup, /<div class="dsg-option"/);
  assert.doesNotMatch(multiMarkup, /dsg-optionSingle/);
});

test('自由题：只有一个打字框——没有选择器、没有提示语，框比别的题高', () => {
  globalThis.localStorage = fakeStorage();
  const { markup } = html();
  assert.match(markup, /范围呢？/);
  const boxes = [...markup.matchAll(/<textarea[^>]*>/g)].map((match) => match[0]);
  assert.equal(boxes.length, 2, '每题一个打字框');
  assert.equal([...markup.matchAll(/<div class="dsg-option(?: |")/g)].length, 2, '自由题没有选择器');
  assert.match(boxes[0], /rows="2"/);
  assert.match(boxes[0], /placeholder="选项不够用的话，在这里自己写一段"/);
  assert.match(boxes[1], /rows="4"/);
  assert.doesNotMatch(boxes[1], /placeholder/);
});

test('三种题型每题都有那个补充框：单选、多选、自由各数一个，谁也不缺', () => {
  globalThis.localStorage = fakeStorage();
  const allTypes = JSON.stringify({
    questions: [
      { type: 'single', question: '单选那题', options: [{ label: '甲' }, { label: '乙' }] },
      { type: 'multi', question: '多选那题', options: [{ label: '丙' }, { label: '丁' }] },
      { type: 'free', question: '自由那题' },
    ],
  });
  const { markup } = html({ call: settled(shown, { argsRaw: allTypes }) });
  assert.equal([...markup.matchAll(/<textarea/g)].length, 3, '三题各一个补充框');
  assert.equal([...markup.matchAll(/class="dsg-item"/g)].length, 3, '三题都在');
});


const detailArgsRaw = JSON.stringify({
  questions: [
    {
      question: '压到多淡？',
      detail: '只作用在选项区，圈和方框不压。',
      type: 'single',
      options: [
        { label: '0.5（推荐）', description: '跟宿主 disabled 观感一致。' },
        { label: '0.65', description: '淡一些但更清楚。' },
        { label: '换灰色' },
      ],
    },
    { type: 'free', question: '还有吗？', detail: '随便写。' },
  ],
});
const detailForm = () => html({ call: settled(shown, { argsRaw: detailArgsRaw }) });

test('题目 detail：题干下方单独一行，与后面那个选项区并排存在', () => {
  globalThis.localStorage = fakeStorage();
  const { markup } = detailForm();
  assert.match(markup, /class="dsg-questionDetail"><div data-markdown="compact">只作用在选项区，圈和方框不压。<\/div>/);
  assert.match(markup, /class="dsg-questionDetail"><div data-markdown="compact">随便写。<\/div>/);
});

test('选项的补充说明：画在它自己那一项里，缩进到选项文字下面', () => {
  globalThis.localStorage = fakeStorage();
  const { markup } = detailForm();
  const withDetail = /<div class="dsg-option dsg-optionSingle" data-checked="true">.*?<\/div><\/div><\/div>/.exec(markup)?.[0] ?? '';
  assert.match(withDetail, /class="dsg-optionDescription"><div data-markdown="compact">跟宿主 disabled 观感一致。<\/div>/);
  assert.equal([...markup.matchAll(/class="dsg-optionDescription"/g)].length, 2, '写了两条补充说明，只画两行');
  const rowsWithText = [...markup.matchAll(/<div class="dsg-option(?: dsg-optionSingle)?"[^>]*>/g)]
    .map((match) => match.index ?? 0);
  assert.equal(rowsWithText.length, 3, '这一题三个选项');
  const endsAt = [...rowsWithText.slice(1), markup.indexOf('<textarea', rowsWithText[2])];
  const slices = rowsWithText.map((start, index) => markup.slice(start, endsAt[index]));
  assert.equal(slices.length, 3, '三个选项各切一段');
  assert.match(slices[2], /换灰色/, '第三段就是没写补充说明的那一项');
  assert.doesNotMatch(slices[2], /dsg-optionDescription/, '那一项里没有说明那一行');
  assert.match(slices[0], /dsg-optionDescription/, '写了补充说明的那行照样有那一行');
});

test('没写补充说明时一处都不画（不留空行、不留空 div）', () => {
  globalThis.localStorage = fakeStorage();
  const { markup } = html();
  assert.doesNotMatch(markup, /dsg-questionDetail/);
  assert.doesNotMatch(markup, /dsg-optionDescription/);
});

test('题干、选项、两处补充说明都交给 markdown 渲染器，用的是 compact 版', () => {
  globalThis.localStorage = fakeStorage();
  const { markup } = detailForm();
  const marks = [...markup.matchAll(/data-markdown="(\w+)"/g)].map((match) => match[1]);
  assert.ok(marks.length >= 4, '四处文字各有一个 markdown 块');
  assert.deepEqual([...new Set(marks)], ['compact'], '表单里的 markdown 一律用 compact 版');
  assert.match(markup, /data-markdown="compact">压到多淡？/);
  assert.match(markup, /data-markdown="compact">0.5/);
});

test('markdown 链接代理包在表单外面：槽位给的 openFile 传下去了', () => {
  globalThis.localStorage = fakeStorage();
  const { markup } = html();
  assert.match(markup, /^<div data-markdown-delegate="yes">/, '整张表都在代理范围内');
});

test('每个选项行都整行可点：里面是藏起来的原生勾选框、画的控件、文字与说明', () => {
  globalThis.localStorage = fakeStorage();
  const { markup } = html();
  const rows = [...markup.matchAll(/<div class="dsg-option(?: dsg-optionSingle)?" data-checked="[^"]*">/g)];
  assert.equal(rows.length, 2, '这一轮两个选项各一行');
  const first = /<div class="dsg-option" data-checked="[^"]*">(.*?)<textarea/.exec(markup)?.[1] ?? '';
  assert.match(first, /<input class="dsg-optionInput" type="checkbox"\/>/, '原生勾选框在这一行里');
  assert.match(first, /class="dsg-optionControl"/, '画出来的控件也在');
  assert.match(first, /class="dsg-optionBody"/, '文字与说明归在一个体里');
  assert.doesNotMatch(first, /<label/, '选项行不再用 label 包块级内容');
});

test('多选选中时方框里画勾，单选不画（圈里那个点由样式画）', () => {
  globalThis.localStorage = fakeStorage();
  const { markup } = html();
  const multiRow = /<div class="dsg-option" data-checked="true">.*?<\/div><\/div><\/div>/.exec(markup)?.[0] ?? '';
  assert.match(multiRow, /class="dsg-optionControl"><span data-icon="check"><\/span>/);
  const singleArgs = JSON.stringify({
    questions: [{ type: 'single', question: '继续吗？', options: [{ label: '继续（推荐）' }] }],
  });
  const singleMarkup = html({ call: settled(shown, { argsRaw: singleArgs }) }).markup;
  const singleRow = /<div class="dsg-option dsg-optionSingle" data-checked="true">.*?<\/div><\/div><\/div>/.exec(singleMarkup)?.[0] ?? '';
  assert.doesNotMatch(singleRow, /data-icon="check"/, '单选的选中态是圈里一个点，不画勾');
});

test('冻结时选项区压暗由 data-readonly 加选项区那几个类名挂样式（不是把整张表压掉）', () => {
  globalThis.localStorage = fakeStorage();
  const { markup } = html({ nodes: [settled(shown), replyNode(blockOf('2.\n- 只改插件'))] });
  assert.match(markup, /data-readonly="true"/);
  for (const name of ['dsg-optionText', 'dsg-optionDescription', 'dsg-badge', 'dsg-custom']) {
    const css = readFileSync(join(root, 'src', 'client', 'GrillingForm.css'), 'utf8');
    assert.match(
      css,
      new RegExp(`\\.dsg-root\\[data-readonly='true'\\][^{]*\\.${name}`),
      `${name} 要在冻结时分到压暗那一条`,
    );
  }
  const css = readFileSync(join(root, 'src', 'client', 'GrillingForm.css'), 'utf8');
  const dimRule = /\.dsg-root\[data-readonly='true'\][^{]*\{[^}]*\}/.exec(css)?.[0] ?? '';
  assert.notEqual(dimRule, '', '找不到冻结时压暗的那一条规则');
  assert.match(dimRule, /opacity:\s*0\.5/, '那一条确实是压到 0.5');
  const dimSelector = dimRule.slice(0, dimRule.indexOf('{'));
  assert.match(dimSelector, /dsg-optionText/, '压暗名单里要有选项文字');
  assert.doesNotMatch(dimSelector, /dsg-question\b/, '题干不压');
  assert.doesNotMatch(dimSelector, /dsg-number/, '题号不压');
  assert.doesNotMatch(dimSelector, /dsg-type/, '题型标签跟题号一个待遇，不压');
  assert.doesNotMatch(dimSelector, /dsg-optionControl/, '圈与方框不压');
});


test('页面上没有任何 aria 属性', () => {
  globalThis.localStorage = fakeStorage();
  const markup = html().markup;
  assert.doesNotMatch(markup, /aria-/);
  assert.doesNotMatch(rowHtml(settled(hidden)).markup, /aria-/);
  assert.doesNotMatch(rowHtml(settled(hidden), { inspect: () => {} }).markup, /aria-/);
});


test('被投出去的轮次：工具行什么都不画（页面上不会出现两张表）', () => {
  globalThis.localStorage = fakeStorage();
  assert.equal(rowHtml(settled(shown)).markup, '');
});

test('没投出：画结果里那句话（入参被拒与闸门拦下都是它），不做第二次转述', () => {
  const { markup, buttons } = rowHtml(settled(hidden));
  assert.match(markup, /An earlier form is still waiting for the answer./);
  assert.equal(buttons.length, 0);
});

test('没投出但结果里没有说明时，至少有一句人话', () => {
  const { markup } = rowHtml(settled(JSON.stringify({ ok: false })));
  assert.match(markup, /这一轮没有投出表单/);
});

test('结果形状不认识：工具行提示无法显示', () => {
  assert.match(rowHtml(settled(JSON.stringify({ pending: true, message: 'old' }))).markup, /表单无法显示/);
  assert.match(rowHtml(settled(JSON.stringify({ rejected: true, violations: ['x'] }))).markup, /表单无法显示/);
});

test('调用失败：给失败说明', () => {
  const { markup } = rowHtml(settled('boom: tool runtime gone', { isError: true, error: { name: 'Error', code: 'EPIPE' } }));
  assert.match(markup, /boom: tool runtime gone/);
});

test('查看按钮只在槽位给了 inspect 时出现（没投出的那一轮）', () => {
  const notShown = settled(hidden);
  assert.match(rowHtml(notShown, { inspect: () => {} }).markup, /查看/);
  assert.doesNotMatch(rowHtml(notShown).markup, /查看/);
});

await testAsync('配置卡：写入被拒绝时不留下未处理的 rejection', async () => {
  const rejections = [];
  const collect = (reason) => { rejections.push(reason); };
  process.on('unhandledRejection', collect);
  try {
    const failing = { ...configForm, set: () => Promise.reject(new Error('transport')) };
    cardHtml({ form: failing });
    switches[0].onClick();
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.deepEqual(rejections, []);
  } finally {
    process.off('unhandledRejection', collect);
  }
});

console.log(`${passed}/${total} passed`);
