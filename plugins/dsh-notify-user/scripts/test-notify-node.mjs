import assert from 'node:assert/strict';
import { syncedConfig } from './lib/client-bundle.mjs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { loadClientBundle } from './lib/client-bundle.mjs';

const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
const { exported } = await loadClientBundle(root);

const definitions = [];
let registered;
const services = {
  locale: { register: () => () => {} },
  slots: {
    inject: (_name, register) => { register(); return () => {}; },
    register: () => () => {},
  },
  configForms: {
    get: () => ({ getSnapshot: () => ({ status: 'ready', value: {} }), subscribe: () => () => {}, set: async () => true }),
    whileServed: (namespaces, register) => register(new Set(namespaces)),
  },
  uiConversation: {
    events: {
      register: (definition) => {
        definitions.push(definition);
        if (definition.kind === 'notify-user') registered = definition;
        return () => {};
      },
    },
  },
};
const ctx = {
  effect: (factory) => {
    const dispose = factory();
    return typeof dispose === 'function' ? dispose : () => {};
  },
  inject: (_names, callback) => { callback(ctx); return () => {}; },
  ...services,
};
exported.apply(ctx, syncedConfig());
const nudgeDefinition = definitions.find((definition) => definition.kind === 'notify-user-nudge');

let passed = 0;
let total = 0;
function test(label, fn) {
  total += 1;
  try {
    fn();
    passed += 1;
    console.log('  ok   ' + label);
  } catch (error) {
    console.error('  FAIL ' + label + ': ' + error.message);
    throw error;
  }
}

const location = { kind: 'unresolved' };

function callEvent(callId, args = { title: '标题', message: '正文' }, seq = 10, time = 1000) {
  return {
    type: 'tool/call',
    seq,
    time,
    data: { turn: 1, step: 1, callId, name: 'notify_user', arguments: JSON.stringify(args) },
  };
}

function resultEvent(callId, meta, seq = 11, time = 1100, surfaceOp = 'append') {
  return {
    type: 'tool/result',
    seq,
    time,
    surfaceOp,
    data: {
      turn: 1,
      step: 1,
      message: { role: 'tool', content: [], source: { callId } },
      ...(meta === undefined ? {} : { meta }),
    },
  };
}

function blockEndEvent(callId, seq = 9, time = 900) {
  return {
    type: 'assistant/live-chunk',
    seq,
    time,
    data: {
      attemptId: 'attempt-1',
      turn: 1,
      step: 1,
      chunk: {
        type: 'block-end',
        index: 0,
        block: { type: 'tool-call', id: callId, name: 'notify_user', arguments: '{"message":"正文"}' },
      },
    },
  };
}

function deltaEvent(callId, seq = 9, time = 900) {
  return {
    type: 'assistant/live-chunk',
    seq,
    time,
    data: {
      attemptId: 'attempt-1',
      turn: 1,
      step: 1,
      chunk: { type: 'tool-call-delta', index: 0, id: callId, name: 'notify_user', argumentsDelta: '{"message":"正文"}' },
    },
  };
}

function ptcStartEvent(subCallId, seq = 20, time = 2000) {
  return {
    type: 'tool/ptc-dispatch-start',
    seq,
    time,
    data: {
      rootCallId: 'root-1',
      parentCallId: 'parent-1',
      subCallId,
      name: 'notify_user',
      arguments: { title: 'PTC 标题', message: 'PTC 正文' },
    },
  };
}

function ptcResultEvent(subCallId, meta, seq = 21, time = 2100) {
  return {
    type: 'tool/ptc-dispatch',
    seq,
    time,
    data: {
      rootCallId: 'root-1',
      parentCallId: 'parent-1',
      subCallId,
      name: 'notify_user',
      arguments: { title: 'PTC 标题', message: 'PTC 正文' },
      content: [],
      ...(meta === undefined ? {} : { meta }),
    },
  };
}

function nudgeEvent(id, source, seq = 30, time = 3000, surfaceOp = 'append') {
  return {
    type: 'user/message',
    seq,
    time,
    surfaceOp,
    data: {
      id,
      role: 'user',
      content: [{ type: 'text', text: 'You have gone 3 tool calls without a notify_user update.' }],
      source,
    },
  };
}

function feed(definition, events) {
  const contexts = new Map();
  for (const event of events) {
    const result = definition.match(event);
    if (result === null) continue;
    const key = definition.kind + ':' + result.id;
    let context = contexts.get(key);
    if (context === undefined) {
      context = { key, kind: definition.kind, id: result.id, matches: [], start: undefined, state: undefined, current: new Map() };
      contexts.set(key, context);
    }
    const match = { event, role: result.role, location };
    context.matches.push(match);
    if (result.role === 'start' && context.start === undefined) {
      context.start = match;
      context.state = definition.start(context, match, { previous: () => undefined });
    } else if (context.state !== undefined) {
      context.state = definition.update(context, match);
    }
  }
  return contexts;
}

test('定义注册在 chat 目标上', () => {
  assert.equal(registered?.kind, 'notify-user');
  assert.equal(registered?.target, 'chat');
});

test('原生调用被独占认领', () => {
  const definition = registered;
  assert.deepEqual(definition.match(callEvent('call-1')), { id: 'call-1', role: 'start', exclusive: true });
});

test('别的工具不认领', () => {
  const definition = registered;
  const event = callEvent('call-1');
  event.data.name = 'bash';
  assert.equal(definition.match(event), null);
});

test('流式块结束事件被独占认领', () => {
  assert.deepEqual(registered.match(blockEndEvent('call-1')), { id: 'call-1', role: 'start', exclusive: true });
});

test('带工具名的流式增量被独占认领', () => {
  assert.deepEqual(registered.match(deltaEvent('call-delta')), { id: 'call-delta', role: 'start', exclusive: true });
});

test('没有工具名的流式增量不认领', () => {
  const event = deltaEvent('call-unnamed');
  delete event.data.chunk.name;
  assert.equal(registered.match(event), null);
});

test('PTC 子调用开始与结果都不独占认领，交给宿主聚合进 run_code 子调用树', () => {
  assert.deepEqual(registered.match(ptcStartEvent('sub-nonex-1')), { id: 'sub-nonex-1', role: 'start' });
  assert.deepEqual(registered.match(ptcResultEvent('sub-nonex-1', { message: '正文' })), { id: 'sub-nonex-1', role: 'update' });
  const failure = ptcResultEvent('sub-nonex-2');
  failure.data.isError = true;
  assert.deepEqual(registered.match(failure), { id: 'sub-nonex-2', role: 'update' });
});

test('只有见过的调用才认领结果', () => {
  assert.equal(registered.match(resultEvent('unknown', { message: '正文' })), null);
  registered.match(callEvent('call-1'));
  assert.deepEqual(registered.match(resultEvent('call-1', { message: '正文' })),
    { id: 'call-1', role: 'update', exclusive: true });
});

test('替换写法的结果不认领', () => {
  registered.match(callEvent('call-1'));
  assert.equal(registered.match(resultEvent('call-1', { message: '正文' }, 11, 1100, { op: 'replace', startSeq: 1, endSeq: 2 })), null);
});

test('其他未结束调用超过 4096 条，最早的迟到结果仍落定原卡片', () => {
  const first = callEvent('first-pending');
  const laterCalls = Array.from({ length: 4096 }, (_, index) => callEvent(`other-pending-${index}`, {}, first.seq + index + 1));
  const last = resultEvent('first-pending', { message: '迟到正文' }, laterCalls.at(-1).seq + 1);
  const contexts = feed(registered, [first, ...laterCalls, last]);
  const node = registered.buildViewNode(contexts.get('notify-user:first-pending'));
  assert.equal(node.anchorSeq, first.seq);
  assert.deepEqual(node.data, { message: '迟到正文', time: first.time, settled: true, format: 'structured' });
});

test('清理最早完成的调用，近期完成的结果仍可重放，未见调用由宿主处理', () => {
  const first = 'first-completed';
  registered.match(callEvent(first));
  assert.ok(registered.match(resultEvent(first)));
  registered.match(callEvent(first));
  for (let index = 0; index < 4096; index += 1) {
    const callId = `other-completed-${index}`;
    registered.match(callEvent(callId));
    assert.ok(registered.match(resultEvent(callId)));
  }
  assert.equal(registered.match(resultEvent(first)), null);
  assert.deepEqual(registered.match(resultEvent('other-completed-4095')),
    { id: 'other-completed-4095', role: 'update', exclusive: true });
  assert.equal(registered.match(resultEvent('outside-window')), null);
});

test('节点站在步骤组外，位置是 process', () => {
  const contexts = feed(registered, [callEvent('call-1')]);
  const node = registered.buildViewNode(contexts.get(registered.kind + ':call-1'));
  assert.equal(node.kind, 'notify-user');
  assert.equal(node.target, 'chat');
  assert.equal(node.groupTree, 'process');
  assert.equal(node.visibility, 'visible');
  assert.equal(node.anchorSeq, 10);
  assert.deepEqual(node.data, { title: '标题', message: '正文', time: 1000, settled: false, format: 'structured' });
});

test('结果落定后读 meta，正文以 meta 为准', () => {
  const contexts = feed(registered, [
    callEvent('call-1'),
    resultEvent('call-1', { title: '最终标题', message: '最终正文' }),
  ]);
  const node = registered.buildViewNode(contexts.get(registered.kind + ':call-1'));
  assert.deepEqual(node.data, { title: '最终标题', message: '最终正文', time: 1000, settled: true, format: 'structured' });
});

test('结果没有 meta 时保留调用参数里的内容', () => {
  const contexts = feed(registered, [callEvent('call-1'), resultEvent('call-1', undefined)]);
  const node = registered.buildViewNode(contexts.get(registered.kind + ':call-1'));
  assert.deepEqual(node.data, { title: '标题', message: '正文', time: 1000, settled: true, format: 'structured' });
});

test('空白标题按未提供处理，节点数据不带 title', () => {
  const contexts = feed(registered, [
    callEvent('whitespace-title', { title: '   ', message: '正文' }),
    resultEvent('whitespace-title', { title: '   ', message: '正文' }),
  ]);
  const node = registered.buildViewNode(contexts.get(registered.kind + ':whitespace-title'));
  assert.deepEqual(node.data, { message: '正文', time: 1000, settled: true, format: 'structured' });
});

test('结果先到时按结果补出节点', () => {
  registered.match(callEvent('call-late'));
  const contexts = feed(registered, [resultEvent('call-late', { title: '结果标题', message: '结果正文' }, 11, 1100)]);
  const node = registered.buildViewNode(contexts.get(registered.kind + ':call-late'));
  assert.equal(node.anchorSeq, 11);
  assert.deepEqual(node.data, { title: '结果标题', message: '结果正文', time: 1100, settled: true, format: 'structured' });
});

test('只有流式事件时不出节点', () => {
  const contexts = feed(registered, [blockEndEvent('call-1')]);
  assert.equal(registered.buildViewNode(contexts.get(registered.kind + ':call-1')), null);
});

test('流式事件之后落成原生调用，节点锚在调用事件上', () => {
  const contexts = feed(registered, [blockEndEvent('call-1'), callEvent('call-1', { message: '正文' }, 10, 1000)]);
  const node = registered.buildViewNode(contexts.get(registered.kind + ':call-1'));
  assert.equal(node.anchorSeq, 10);
  assert.equal(node.data.message, '正文');
});

test('PTC 子调用同样出节点', () => {
  const contexts = feed(registered, [ptcStartEvent('sub-1'), ptcResultEvent('sub-1', { title: 'PTC 标题', message: 'PTC 正文' })]);
  const node = registered.buildViewNode(contexts.get(registered.kind + ':sub-1'));
  assert.equal(node.kind, 'notify-user');
  assert.equal(node.groupTree, 'process');
  assert.deepEqual(node.data, { title: 'PTC 标题', message: 'PTC 正文', time: 2000, settled: true, format: 'structured' });
});

test('没有正文时仍出节点，标题兜底交给渲染器', () => {
  const contexts = feed(registered, [callEvent('call-1', {})]);
  const node = registered.buildViewNode(contexts.get(registered.kind + ':call-1'));
  assert.deepEqual(node.data, { message: '', time: 1000, settled: false, format: 'structured' });
});

test('直接调用失败时只显示失败状态和错误原因', () => {
  const failure = resultEvent('direct-failure', { title: '未发送的进度' });
  failure.data.message.isError = true;
  failure.data.message.content = [{ type: 'text', text: 'Missing message' }];
  const contexts = feed(registered, [callEvent('direct-failure'), failure]);
  const node = registered.buildViewNode(contexts.get(registered.kind + ':direct-failure'));
  assert.deepEqual(node.data, { message: '', time: 1000, settled: true, format: 'structured', failure: { detail: 'Missing message' } });
  const resultOnly = feed(registered, [failure]);
  assert.deepEqual(registered.buildViewNode(resultOnly.get(registered.kind + ':direct-failure')).data,
    { ...node.data, time: failure.time });
});

test('PTC 失败交给原生子调用行，撤掉进度卡', () => {
  const failure = ptcResultEvent('ptc-failure');
  failure.data.isError = true;
  failure.data.error = { name: 'InvalidArguments', code: 'INVALID_ARGUMENTS' };
  assert.deepEqual(registered.match(failure), { id: 'ptc-failure', role: 'update' });
  const contexts = feed(registered, [ptcStartEvent('ptc-failure'), failure]);
  assert.equal(registered.buildViewNode(contexts.get(registered.kind + ':ptc-failure')).visibility, 'hidden');
  const resultOnly = feed(registered, [failure]);
  assert.equal(registered.buildViewNode(resultOnly.get(registered.kind + ':ptc-failure')), null);
});

test('format 按结果 meta 记录为 summary 或 structured，缺省回退 structured', () => {
  const summaryMeta = { title: '摘要标题', format: 'summary' };
  const summaryContexts = feed(registered, [
    callEvent('fmt-summary', { title: '摘要标题' }, 100, 5000),
    resultEvent('fmt-summary', summaryMeta, 101, 5100),
  ]);
  const summaryNode = registered.buildViewNode(summaryContexts.get('notify-user:fmt-summary'));
  assert.equal(summaryNode.data.format, 'summary');
  assert.equal(summaryNode.data.settled, true);

  const structuredContexts = feed(registered, [
    callEvent('fmt-structured', { title: '结构化标题', message: '正文' }, 102, 5200),
    resultEvent('fmt-structured', { dshNotifyUser: true, format: 'structured', title: '结构化标题', message: '正文' }, 103, 5300),
  ]);
  assert.equal(registered.buildViewNode(structuredContexts.get('notify-user:fmt-structured')).data.format, 'structured');

  const ptcContexts = feed(registered, [
    ptcStartEvent('ptc-fmt-summary', 105, 5500),
    ptcResultEvent('ptc-fmt-summary', { dshNotifyUser: true, format: 'summary', title: '摘要标题' }, 106, 5600),
  ]);
  assert.equal(registered.buildViewNode(ptcContexts.get('notify-user:ptc-fmt-summary')).data.format, 'summary');
  const legacyStartContexts = feed(registered, [callEvent('legacy-infer', { title: 'T', message: 'M' }, 107, 5700)]);
  assert.equal(registered.buildViewNode(legacyStartContexts.get('notify-user:legacy-infer')).data.format, 'structured');
});

test('窗口中段只有 tool/result 时凭 meta.dshNotifyUser 认领成功卡与失败卡', () => {
  const okResult = resultEvent('half-ok-1', {
    dshNotifyUser: true, format: 'structured', title: '半窗口标题', message: '半窗口正文',
  }, 200, 6000);
  assert.deepEqual(registered.match(okResult), { id: 'half-ok-1', role: 'update', exclusive: true });
  const okContexts = feed(registered, [okResult]);
  const okNode = registered.buildViewNode(okContexts.get('notify-user:half-ok-1'));
  assert.equal(okNode.visibility, 'visible');
  assert.equal(okNode.anchorSeq, 200);
  assert.deepEqual(okNode.data, {
    title: '半窗口标题', message: '半窗口正文', time: 6000, settled: true, format: 'structured',
  });

  const errResult = resultEvent('half-err-1', {
    dshNotifyUser: true, format: 'summary', title: '未发出的摘要',
  }, 201, 6100);
  errResult.data.message.isError = true;
  errResult.data.message.content = [{ type: 'text', text: 'Tool execution failed' }];
  assert.deepEqual(registered.match(errResult), { id: 'half-err-1', role: 'update', exclusive: true });
  const errContexts = feed(registered, [errResult]);
  const errNode = registered.buildViewNode(errContexts.get('notify-user:half-err-1'));
  assert.equal(errNode.visibility, 'visible');
  assert.deepEqual(errNode.data, {
    message: '', time: 6100, settled: true, format: 'summary', failure: { detail: 'Tool execution failed' },
  });
});

test('无 dshNotifyUser 标记的旧结果即使只有 meta 正文也不猜测形状', () => {
  assert.equal(registered.match(resultEvent('unmarked-half-1', { title: '旧标题', message: '旧正文' }, 202, 6200)), null);
  assert.equal(registered.match(resultEvent('unmarked-half-2', { format: 'structured', message: '旧正文' }, 203, 6300)), null);
  assert.equal(registered.match(resultEvent('marked-replace-1', { dshNotifyUser: true, message: 'M' }, 204, 6400, { op: 'replace', startSeq: 1, endSeq: 2 })), null);
});

test('PTC 2 成功 + 1 失败：失败归原生子调用行，顶层可见进度卡恰好 2 张且不重复', () => {
  const events = [];
  const specs = [
    ['ptc-ok-a', false, { dshNotifyUser: true, format: 'structured', title: '成功一', message: '正文一' }],
    ['ptc-ok-b', false, { dshNotifyUser: true, format: 'summary', title: '成功二' }],
    ['ptc-err-c', true, { dshNotifyUser: true, format: 'structured', message: '' }],
  ];
  specs.forEach(([subId, isError, meta], index) => {
    const start = ptcStartEvent(subId, 300 + index * 3, 7000 + index * 100);
    const result = ptcResultEvent(subId, meta, 301 + index * 3, 7050 + index * 100);
    result.data.isError = isError;
    if (isError) result.data.error = { name: 'InvalidArguments', code: 'INVALID_ARGUMENTS' };
    events.push(start, result);
  });
  for (const event of events) assert.equal(registered.match(event)?.exclusive, undefined);

  const contexts = feed(registered, events);
  const nodes = specs.map(([subId]) => registered.buildViewNode(contexts.get('notify-user:' + subId)));
  assert.ok(nodes.every(node => node !== null));
  assert.equal(new Set(nodes.map(node => node.key)).size, 3, '三个子调用各自独立节点 key');
  const visible = nodes.filter(node => node.visibility === 'visible');
  assert.equal(visible.length, 2, '两张成功卡可见，失败不重复出进度卡');
  assert.deepEqual(visible.map(node => node.data.format), ['structured', 'summary']);
  assert.equal(visible[1].data.message, '');
  assert.equal(nodes[2].visibility, 'hidden');
});

test('催报行定义独占认领 notify-user-nudge 的 user/message，普通消息不认领', () => {
  assert.ok(nudgeDefinition !== undefined);
  assert.equal(nudgeDefinition.kind, 'notify-user-nudge');
  assert.equal(nudgeDefinition.target, 'chat');
  const source = { kind: 'notify-user-nudge', form: 'notice', summary: '3 tool calls without a notify_user update', count: 3 };
  assert.deepEqual(nudgeDefinition.match(nudgeEvent('nudge-1', source)), { id: 'nudge-1', role: 'start', exclusive: true });
  assert.equal(nudgeDefinition.match(nudgeEvent('user-1', { kind: 'user' })), null);
  assert.equal(nudgeDefinition.match(nudgeEvent('nudge-2', source, 30, 3000, { op: 'replace', startSeq: 1, endSeq: 2 })), null);
});

test('催报行数据带次数与正文，手动催报带 manual 标记', () => {
  const autoSource = { kind: 'notify-user-nudge', form: 'notice', summary: '3 tool calls without a notify_user update', count: 3 };
  const autoContexts = feed(nudgeDefinition, [nudgeEvent('nudge-auto', autoSource)]);
  const autoNode = nudgeDefinition.buildViewNode(autoContexts.get('notify-user-nudge:nudge-auto'));
  assert.equal(autoNode.kind, 'notify-user-nudge');
  assert.equal(autoNode.target, 'chat');
  assert.equal(autoNode.visibility, 'visible');
  assert.equal(autoNode.anchorSeq, 30);
  assert.deepEqual(autoNode.data, {
    text: 'You have gone 3 tool calls without a notify_user update.',
    count: 3,
    manual: false,
  });

  const manualSource = { kind: 'notify-user-nudge', form: 'notice', summary: 'manual reminder', manual: true };
  const manualContexts = feed(nudgeDefinition, [nudgeEvent('nudge-manual', manualSource, 31, 3100)]);
  const manualNode = nudgeDefinition.buildViewNode(manualContexts.get('notify-user-nudge:nudge-manual'));
  assert.equal(manualNode.data.manual, true);
  assert.equal(manualNode.data.count, undefined);
});

test('旧日志没有 count 时从摘要解析次数，无法解析时留空交给渲染器兜底', () => {
  const legacySource = { kind: 'notify-user-nudge', form: 'notice', summary: '12 tool calls without a notify_user update' };
  const legacyContexts = feed(nudgeDefinition, [nudgeEvent('nudge-legacy', legacySource)]);
  assert.equal(nudgeDefinition.buildViewNode(legacyContexts.get('notify-user-nudge:nudge-legacy')).data.count, 12);

  const genericSource = { kind: 'notify-user-nudge', form: 'notice', summary: 'manual reminder' };
  const genericContexts = feed(nudgeDefinition, [nudgeEvent('nudge-generic', genericSource)]);
  assert.equal(nudgeDefinition.buildViewNode(genericContexts.get('notify-user-nudge:nudge-generic')).data.count, undefined);
});

console.log('\nnotify-node: ' + passed + '/' + total + ' passed');
process.exit(passed === total ? 0 : 1);
