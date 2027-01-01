import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
const require = createRequire(join(root, 'scripts', 'noop.mjs'));

const dummy = new Proxy(function () {}, {
  get: (_target, key) => key === '__esModule' ? false : key === 'default' ? dummy : dummy,
  apply: () => dummy,
  construct: () => ({}),
});

function snapshotStore(value) {
  let current = value;
  const listeners = new Set();
  return {
    getSnapshot: () => current,
    subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    set: (next) => { current = next; for (const listener of [...listeners]) listener(); },
    update: (fn) => { current = fn(current); for (const listener of [...listeners]) listener(); },
  };
}

const storeApi = {
  notifySubscribers: (listeners, _label, ...args) => { for (const listener of [...listeners]) listener(...args); },
  createSnapshotStore: snapshotStore,
  defineStore: () => ({ getSnapshot: () => ({ turnProcesses: [] }), subscribe: () => () => {} }),
  shallowEqual: (left, right) => left === right,
};

function hostModule(spec) {
  if (spec === 'react') return require('react');
  if (spec === 'react-dom') return require('react-dom');
  if (spec === 'react/jsx-runtime') return require('react/jsx-runtime');
  if (spec === '@deepseek-ai/dsh-client-store') return storeApi;
  if (spec === '@deepseek-ai/dsh-client-ui-primitives' || spec === '@deepseek-ai/dsh-client-ui-primitives/client') {
    return new Proxy({}, { get: () => dummy });
  }
  return new Proxy({}, { get: () => dummy });
}

let loaded;
globalThis.window = {
  __ModuleLoader__: {
    load: ({ factory }) => { loaded = factory(hostModule); },
  },
};

const hostBundle = (relative) => pathToFileURL(join(root, 'node_modules', relative)).href;

await import(hostBundle('@deepseek-ai/dsh-client-ui-conversation/lib/client.js') + '?host=conversation');
const conversation = loaded;

await import(hostBundle('@deepseek-ai/dsh-client-ui-chat/lib/client.js') + '?host=chat');
const chat = loaded;

const form = {
  getSnapshot: () => ({ status: 'ready', writable: true, value: undefined, revision: 0 }),
  subscribe: () => () => {},
  set: async () => true,
  mutate: async () => true,
};

const events = [];
let fallback;
const views = [];
const groups = [];
const chatCtx = {
  effect: (fn) => { const dispose = fn(); return typeof dispose === 'function' ? dispose : () => {}; },
  on: () => () => {},
  connection: { state: snapshotStore({}) },
  get: (name) => name === 'connection' ? { state: snapshotStore({}) } : undefined,
  inject: () => () => {},
  slots: {
    inject: (_name, callback) => {
      try {
        const dispose = callback();
        return typeof dispose === 'function' ? dispose : () => {};
      } catch {
        return () => {};
      }
    },
    register: () => () => {},
    registerFactory: () => () => {},
  },
  locale: { register: () => () => {}, bind: () => (key) => key, resolveText: text => text },
  configForms: { get: () => form },
  uiSession: { provide: () => {} },
  uiConversation: {
    events: {
      register: (definition) => { events.push(definition); return () => {}; },
      registerFallback: (definition) => { fallback = definition; return () => {}; },
    },
    views: { register: (definition) => { views.push(definition); return () => {}; } },
    groups: { register: (definition) => { groups.push(definition); return () => {}; } },
    interactions: {},
    binding: () => ({}),
  },
  sessions: { retainInfo: () => snapshotStore({ retainedFacets: {} }), binding: () => undefined },
  uiWorkspace: {},
};
chat.apply(chatCtx);

const notifyDefinitions = [];
const notifyCtx = {
  effect: (fn) => { const dispose = fn(); return typeof dispose === 'function' ? dispose : () => {}; },
  on: () => () => {},
  get: () => undefined,
  slots: { inject: (_slot, callback) => callback(), register: () => () => {} },
  locale: { register: () => () => {} },
  configForms: { get: () => form, whileServed: (_namespaces, register) => register(new Set()) },
  uiConversation: {
    events: {
      register: (definition) => { notifyDefinitions.push(definition); return () => {}; },
    },
  },
};
const synced = Object.fromEntries(
  ['collapsible', 'summaryOnly', 'summaryRender', 'bodyExpandedByDefault', 'showTime']
    .map(field => [field, { get: () => undefined }]),
);
await import(pathToFileURL(join(root, 'lib', 'client.js')).href + '?assembler=' + Date.now());
loaded.apply(notifyCtx, synced);
const notifyDefinition = notifyDefinitions.find((definition) => definition.kind === 'notify-user');
assert.equal(notifyDefinition?.kind, 'notify-user');
assert.ok(notifyDefinitions.some((definition) => definition.kind === 'notify-user-nudge'));

function normalize(definition) {
  if (typeof definition.match === 'function') return definition;
  const table = definition.match;
  return { ...definition, match: event => table[event.type]?.call(definition, event) ?? null };
}

const entry = (event) => ({ type: 'event', event });
const resultMessage = (callId) => ({
  role: 'tool',
  content: [{ type: 'text', text: 'ok' }],
  source: { callId },
  isError: false,
});

const entries = [
  entry({ type: 'turn/start', seq: 1, time: 1000, data: { turn: 1 } }),
  entry({ type: 'step/start', seq: 2, time: 1000, data: { turn: 1, step: 1 } }),
  entry({ type: 'tool/call', seq: 3, time: 1100, data: { turn: 1, step: 1, callId: 'c1', name: 'read', arguments: '{}' } }),
  entry({ type: 'tool/result', seq: 4, time: 1200, surfaceOp: 'append', data: { turn: 1, step: 1, message: resultMessage('c1') } }),
  entry({
    type: 'tool/call', seq: 5, time: 1300,
    data: { turn: 1, step: 1, callId: 'n1', name: 'notify_user', arguments: JSON.stringify({ title: '阶段一', message: '已完成 A' }) },
  }),
  entry({
    type: 'tool/result', seq: 6, time: 1400, surfaceOp: 'append',
    data: {
      turn: 1, step: 1, message: resultMessage('n1'),
      meta: { title: '阶段一', message: '已完成 A' },
    },
  }),
  entry({ type: 'tool/call', seq: 7, time: 1500, data: { turn: 1, step: 1, callId: 'c2', name: 'read', arguments: '{}' } }),
  entry({ type: 'tool/result', seq: 8, time: 1600, surfaceOp: 'append', data: { turn: 1, step: 1, message: resultMessage('c2') } }),
];

const assembler = new conversation.ConversationNodeAssembler(
  { entries: () => [...events.map(normalize), notifyDefinition], fallbackEntry: () => fallback },
  { entries: () => views },
  { entries: () => groups, forTarget: target => groups.find(group => group.target === target) },
);
assembler.replaceWindow(entries, false);
assembler.activateTarget('chat');
assembler.flush();

const snapshot = assembler.snapshot('chat');
const nodes = snapshot.nodes.values();
const notifyNodes = nodes.filter(node => node.kind === 'notify-user');
const toolNodes = nodes.filter(node => node.kind === 'tool-call');
const grouped = assembler.grouped('chat');

let passed = 0;
let total = 0;
function test(label, fn) {
  total += 1;
  fn();
  passed += 1;
  console.log('  ok   ' + label);
}

test('宿主 assembler 用本插件定义投影出 notify-user 节点', () => {
  assert.equal(notifyNodes.length, 1);
  assert.equal(notifyNodes[0].anchorSeq, 5);
  assert.equal(notifyNodes[0].data.title, '阶段一');
  assert.equal(notifyNodes[0].data.message, '已完成 A');
  assert.equal(notifyNodes[0].data.settled, true);
});

test('独占认领：宿主自己的工具定义没有为 notify_user 建出多余的工具节点', () => {
  assert.equal(toolNodes.length, 2);
  assert.equal(nodes.filter(node => node.kind === 'tool-call').length, 2);
});

test('宿主 chat 分组把 notify-user 放在 process 组外，不会落进 data-step-process-body', () => {
  const notifyKey = notifyNodes[0].key;
  const entriesNow = grouped.entries;
  const index = entriesNow.findIndex(item => item.kind === 'node' && item.key === notifyKey);
  assert.ok(index >= 0, '汇报名节点应是顶层渲染项，而不是某个 process 组成员');
  const groupSnapshots = entriesNow
    .filter(item => item.kind === 'group')
    .map(item => grouped.groupSource(item.key).getSnapshot());
  assert.equal(groupSnapshots.length, 2, '两次汇报之间的两组工具调用各自成组');
  for (const groupSnapshot of groupSnapshots) {
    assert.equal(groupSnapshot.members.some(member => member.key === notifyKey), false,
      'notify-user 不能是 process 组成员（渲染时不能进入 [data-step-process-body]）');
    const memberKinds = groupSnapshot.members.map(member => nodes.find(node => node.key === member.key)?.kind);
    assert.deepEqual(memberKinds, ['tool-call']);
  }
  assert.equal(entriesNow[index - 1]?.kind, 'group');
  assert.equal(entriesNow[index + 1]?.kind, 'group');
});

function freshAssembler() {
  const instance = new conversation.ConversationNodeAssembler(
    { entries: () => [...events.map(normalize), notifyDefinition], fallbackEntry: () => fallback },
    { entries: () => views },
    { entries: () => groups, forTarget: target => groups.find(group => group.target === target) },
  );
  return instance;
}

const ptcSubSpecs = [
  { subCallId: 'ptc-ok-1', isError: false, args: { title: 'PTC 汇报一', message: '第一段' }, format: 'structured' },
  { subCallId: 'ptc-ok-2', isError: false, args: { title: 'PTC 汇报二' }, format: 'summary' },
  { subCallId: 'ptc-err-1', isError: true, args: { title: 'PTC 失败' }, format: 'structured' },
];
const ptcEntries = [
  entry({ type: 'turn/start', seq: 1, time: 1000, data: { turn: 1 } }),
  entry({ type: 'step/start', seq: 2, time: 1000, data: { turn: 1, step: 1 } }),
  entry({ type: 'tool/call', seq: 3, time: 1050, data: { turn: 1, step: 1, callId: 'run-root', name: 'run_code', arguments: '{}' } }),
];
ptcSubSpecs.forEach((spec, index) => {
  const baseSeq = 10 + index * 3;
  const meta = {
    dshNotifyUser: true,
    format: spec.format,
    title: spec.args.title,
    ...spec.args.message === undefined ? {} : { message: spec.args.message },
  };
  ptcEntries.push(entry({
    type: 'tool/ptc-dispatch-start', seq: baseSeq, time: 2000 + index * 100,
    data: {
      rootCallId: 'run-root', parentCallId: 'run-root', subCallId: spec.subCallId,
      name: 'notify_user', arguments: spec.args,
    },
  }));
  ptcEntries.push(entry({
    type: 'tool/ptc-dispatch', seq: baseSeq + 1, time: 2050 + index * 100,
    data: {
      rootCallId: 'run-root', parentCallId: 'run-root', subCallId: spec.subCallId,
      name: 'notify_user', arguments: spec.args,
      isError: spec.isError,
      content: spec.isError ? [{ type: 'text', text: 'Missing message' }] : [],
      ...(spec.isError ? { error: { name: 'InvalidArguments', code: 'INVALID_ARGUMENTS' } } : {}),
      meta,
    },
  }));
});
ptcEntries.push(entry({
  type: 'tool/result', seq: 30, time: 3000, surfaceOp: 'append',
  data: { turn: 1, step: 1, message: resultMessage('run-root') },
}));

const ptcAssembler = freshAssembler();
ptcAssembler.replaceWindow(ptcEntries, false);
ptcAssembler.activateTarget('chat');
ptcAssembler.flush();
const ptcNodes = ptcAssembler.snapshot('chat').nodes.values();
const ptcToolNodes = ptcNodes.filter(node => node.kind === 'tool-call');
const ptcGrouped = ptcAssembler.grouped('chat');

test('PTC 2 成功 + 1 失败都进入 run_code 子调用树与结果，顶层可见进度卡恰好 2 张', () => {
  assert.equal(ptcToolNodes.length, 1, '只有 run_code 根工具节点，不为子调用另建根工具节点');
  const subCalls = ptcToolNodes[0].data.root.subCalls;
  assert.deepEqual(subCalls.map(call => call.callId), ['ptc-ok-1', 'ptc-ok-2', 'ptc-err-1']);
  assert.deepEqual(subCalls.map(call => call.isError === true), [false, false, true]);
  assert.deepEqual(subCalls.map(call => call.meta?.dshNotifyUser), [true, true, true]);

  const notifyNodes = ptcNodes.filter(node => node.kind === 'notify-user');
  assert.equal(notifyNodes.filter(node => node.visibility === 'visible').length, 2, '2 张成功进度卡可见');
  assert.equal(notifyNodes.filter(node => node.visibility === 'hidden').length, 1, '1 张失败进度卡隐藏交给原生子调用行');
  const renderedNotifyKeys = ptcGrouped.entries
    .filter(item => item.kind === 'node')
    .map(item => ptcNodes.find(node => node.key === item.key))
    .filter(node => node?.kind === 'notify-user' && node.visibility === 'visible')
    .map(node => node.key);
  assert.equal(renderedNotifyKeys.length, 2, '顶层渲染项里进度卡不重复');
  assert.equal(new Set(renderedNotifyKeys).size, 2);
});

const halfEntries = [
  entry({ type: 'turn/start', seq: 1, time: 1000, data: { turn: 1 } }),
  entry({ type: 'step/start', seq: 2, time: 1000, data: { turn: 1, step: 1 } }),
  entry({
    type: 'tool/result', seq: 5, time: 1200, surfaceOp: 'append',
    data: {
      turn: 1, step: 1, message: resultMessage('half-ok'),
      meta: { dshNotifyUser: true, format: 'structured', title: '半窗口成功', message: '只有结果也出卡' },
    },
  }),
  entry({
    type: 'tool/result', seq: 6, time: 1300, surfaceOp: 'append',
    data: {
      turn: 1, step: 1,
      message: { role: 'tool', content: [{ type: 'text', text: '参数校验失败' }], source: { callId: 'half-err' }, isError: true },
      meta: { dshNotifyUser: true, format: 'structured' },
    },
  }),
];
const halfAssembler = freshAssembler();
halfAssembler.replaceWindow(halfEntries, false);
halfAssembler.activateTarget('chat');
halfAssembler.flush();
const halfNodes = halfAssembler.snapshot('chat').nodes.values().filter(node => node.kind === 'notify-user');

test('半窗口 result-only 经宿主 assembler 渲染成功卡与失败卡，不残留原生工具行', () => {
  assert.equal(halfNodes.filter(node => node.visibility === 'visible').length, 2);
  assert.equal(halfNodes.find(node => node.id === 'half-ok')?.data.message, '只有结果也出卡');
  assert.deepEqual(halfNodes.find(node => node.id === 'half-err')?.data.failure, { detail: '参数校验失败' });
  assert.equal(halfAssembler.snapshot('chat').nodes.values().filter(node => node.kind === 'tool-call').length, 0);
});

const nudgeEvent = entry({
  type: 'user/message', seq: 31, time: 3100, surfaceOp: 'append',
  data: {
    id: 'nudge-1',
    role: 'user',
    content: [{ type: 'text', text: 'You have gone 3 tool calls without a notify_user update. Call notify_user now with a short progress update; you can batch it with your next tool calls.' }],
    source: { kind: 'notify-user-nudge', form: 'notice', summary: '3 tool calls without a notify_user update', count: 3 },
  },
});
const nudgeAssembler = new conversation.ConversationNodeAssembler(
  { entries: () => [...events.map(normalize), ...notifyDefinitions], fallbackEntry: () => fallback },
  { entries: () => views },
  { entries: () => groups, forTarget: target => groups.find(group => group.target === target) },
);
nudgeAssembler.replaceWindow([...entries, nudgeEvent], false);
nudgeAssembler.activateTarget('chat');
nudgeAssembler.flush();
const nudgeNodes = nudgeAssembler.snapshot('chat').nodes.values();
const nudgeRows = nudgeNodes.filter(node => node.kind === 'notify-user-nudge');

test('宿主 assembler 把催报事件投影成本地化行，而不是宿主通用 context 行', () => {
  assert.equal(nudgeRows.length, 1);
  assert.equal(nudgeRows[0].anchorSeq, 31);
  assert.equal(nudgeRows[0].visibility, 'visible');
  assert.equal(nudgeRows[0].data.count, 3);
  assert.equal(nudgeRows[0].data.manual, false);
  assert.match(nudgeRows[0].data.text, /Call notify_user now with a short progress update/);
  assert.equal(
    nudgeNodes.filter(node => node.kind === 'context' && node.anchorSeq === 31).length,
    0,
    '宿主 input-message 不应再为这条催报另建 context 行',
  );
});

console.log('\nhost-assembler: ' + passed + '/' + total + ' passed');
