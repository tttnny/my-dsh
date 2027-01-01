import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mock } from 'node:test';

import { Context, symbols } from '@deepseek-ai/cordis';
import { apply as applyConnection, ConnectionAuthentication, HostConnectionService } from '@deepseek-ai/dsh-client-connection';

import * as plugin from '../lib/index.js';
import { readConfigState } from '../src/server/config.ts';
import { judgeKeyRef } from '../src/server/credentials.ts';

const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
const pkgName = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).name;

const tmpRoot = join(root, '..', '..', 'tmp');
mkdirSync(tmpRoot, { recursive: true });
const tmpHomes = [];
process.on('exit', () => {
  for (const dir of tmpHomes) {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
    }
  }
});

function freshHome() {
  const dir = mkdtempSync(join(tmpRoot, 'judge-host-'));
  tmpHomes.push(dir);
  process.env.DSH_HOME = dir;
  return dir;
}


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
    throw error;
  }
}

function makeConfig(overrides = {}) {
  const value = {
    enabled: true,
    takeoverMode: 'judge',
    forceRoute: true,
    sessionOverrides: {},
    logEnabled: true,
    logDetails: false,
    endpointUrl: 'http://judge.invalid',
    judgeModel: 'jev-latest',
    fixedRoute: { provider: '', model: '', effort: '' },
    rows: [
      { description: '机械修改', provider: 'd1api', model: 'deepseek-v4.1-flash', effort: 'low' },
      { description: '评审代码', provider: 'a6api', model: 'kimi-k3', effort: 'high' },
    ],
    ...overrides,
  };
  const ref = (key) => ({ get: () => value[key] });
  return {
    enabled: ref('enabled'),
    takeoverMode: ref('takeoverMode'),
    forceRoute: ref('forceRoute'),
    sessionOverrides: ref('sessionOverrides'),
    logEnabled: ref('logEnabled'),
    logDetails: ref('logDetails'),
    endpointUrl: ref('endpointUrl'),
    judgeModel: ref('judgeModel'),
    fixedRoute: ref('fixedRoute'),
    rows: ref('rows'),
  };
}

const RETURN_GUIDANCE = 'Your final answer is delivered automatically if your parent is still online. Include the result.';

function delegationMessage(
  taskText, guidance = RETURN_GUIDANCE, senderSessionId = 'session-main',
  attribution = 'Agent lead sent a message: ', includeGuidance = true,
) {
  return {
    source: { kind: 'agent-message', form: 'relay', senderSessionId },
    content: [
      { type: 'text', text: attribution },
      { type: 'text', text: taskText },
      ...includeGuidance ? [{ type: 'text', text: guidance }] : [],
    ],
  };
}

function delegatedMessages(taskText, {
  committed = false, guidance = RETURN_GUIDANCE, attribution = 'Agent lead sent a message: ', includeGuidance = true,
} = {}) {
  const message = delegationMessage(taskText, guidance, 'session-main', attribution, includeGuidance);
  const notice = {
    type: 'user/message',
    data: {
      source: { kind: 'working-directory' },
      content: [{ type: 'text', text: 'The working directory changed from "/w" to "/w/child".' }],
    },
  };
  if (committed) return [notice, { type: 'user/message', data: message }];
  return [
    notice,
    { type: 'agent/inbox/spliced', data: { target: 'next-turn', start: 0, inserted: [message] } },
    { type: 'agent/inbox/spliced', data: { target: 'next-turn', start: 0, removedCount: 1, inserted: [] } },
  ];
}

const INHERITED = { provider: 'magpie', model: 'future/deepseek-v4.1-flash', reasoningEffort: 'high' };

function modelFace(inherited = INHERITED) {
  const face = {
    selected: undefined,
    current: () => face.selected ?? inherited,
    select: (selection) => { face.selected = selection },
  };
  return face;
}

function childAgent(
  id = 'child-1',
  label = '跑一下测试',
  taskText = '把测试跑一遍',
  options = {},
) {
  return {
    id,
    testDelegation: { description: label, prompt: taskText },
    options: {},
    model: modelFace(),
    session: {
      header: { id, parentSession: 'session-main', origin: 'subagent', delegationDepth: 1 },
      snapshotEvents: () => [
        { type: 'subagent/descriptor', data: { version: 3, mode: 'one-shot', provider: 'in-process', label } },
        ...delegatedMessages(taskText, options),
      ],
    },
  };
}

function forkedChildAgent(id = 'child-fork') {
  const inherited = [
    { type: 'subagent/descriptor', data: { version: 3, mode: 'one-shot', provider: 'in-process', label: '祖先的活' } },
    { type: 'user/message', data: { source: { kind: 'user' }, content: [{ type: 'text', text: '父代理对话的第一条消息' }] } },
  ];
  const own = [
    { type: 'subagent/descriptor', data: { version: 3, mode: 'one-shot', provider: 'in-process', label: '真正这次派的活' } },
    ...delegatedMessages('这次的任务正文'),
  ];
  return {
    id,
    testDelegation: { description: '真正这次派的活', prompt: '这次的任务正文' },
    options: {},
    model: modelFace(),
    session: {
      header: { id, parentSession: 'session-main', origin: 'subagent', delegationDepth: 1 },
      inheritedEventCount: inherited.length,
      ownEvents: () => own,
      snapshotEvents: (from = 0) => [...inherited, ...own].slice(from),
    },
  };
}

function freshChildAgent(id = 'child-fresh', label = '跑一下测试', initial = INHERITED) {
  return {
    id,
    options: {},
    model: modelFace(initial),
    session: {
      header: { id, parentSession: 'session-main', origin: 'subagent', delegationDepth: 1 },
      snapshotEvents: () => [
        { type: 'subagent/descriptor', data: { version: 3, mode: 'one-shot', provider: 'in-process', label } },
        { type: 'model/selection', data: initial },
      ],
    },
  };
}

function nativeCall(args, { name = 'subagent', callId = 'native-1' } = {}) {
  return { type: 'tool/call', data: { name, callId, arguments: JSON.stringify(args) } };
}

function parentWithCalls(calls) {
  return {
    header: { id: 'session-main' },
    snapshotEvents: () => calls.map((args, index) => nativeCall(args, { callId: `native-${index}` })),
  };
}

const RUN_CODE_CALL = {
  type: 'tool/call',
  data: { name: 'run_code', arguments: JSON.stringify({ code: 'await tools.subagent({ ... })' }) },
};

function ptcCall(name, args, subCallId = 'ptc-1') {
  return { type: 'tool/ptc-dispatch-start', data: { name, arguments: args, subCallId } };
}

function parentWithPtcCalls(calls) {
  return {
    header: { id: 'session-main' },
    snapshotEvents: () => [
      RUN_CODE_CALL,
      ptcCall('bash', { description: '先看一眼改动', command: 'git status' }),
      ...calls.map((args, i) => ptcCall('subagent', args, `ptc-${i}`)),
    ],
  };
}

function mainAgent() {
  return {
    id: 'session-main',
    options: {},
    model: modelFace(),
    session: { header: {}, snapshotEvents: () => [] },
  };
}

function defaultCatalog(provider) {
  if (provider === 'd1api') return [{ id: 'deepseek-v4.1-flash' }];
  if (provider === 'a6api') return [{ id: 'kimi-k3' }];
  return [];
}

function mount(configOverrides = {}, options = {}) {
  freshHome();
  const ctx = new Context();
  const handlers = [];
  let currentAgent;
  const original = ctx.on.bind(ctx);
  ctx.on = (name, listener) => {
    if (name === 'agent/created') handlers.push(async (payload) => {
      currentAgent = payload.agent;
      try { await listener(payload); } finally { currentAgent = undefined; }
    });
    return original(name, listener);
  };
  ctx.credentials = options.credentials ?? testCredentials();
  ctx.sessions = {
    get(id) {
      if (id === 'session-main' && options.parentSession) return options.parentSession;
      const session = options.otherSessions?.[id];
      if (id !== 'session-main' && session === undefined) return undefined;
      const agent = currentAgent;
      if (agent?.testDelegation && id === agent.session.header.parentSession) {
        return { header: { ...session?.header, id }, snapshotEvents: () => [
          nativeCall(agent.testDelegation),
          { type: 'subagent/catalog', data: { childId: agent.id } },
        ] };
      }
      return session ?? { header: { id }, snapshotEvents: () => [] };
    },
  };
  if (options.llm !== false) ctx.provide('llm', {
    ...options.trackLlm && { [symbols.tracker]: { property: 'ctx' } },
    listModels: options.listModels ?? (async (provider) => defaultCatalog(provider)),
    resolveCallConfig: options.preflight ?? (async () => {}),
  });
  if (options.storedHeaders) {
    ctx.provide('sessionPersistence', {
      stat: async (id) => options.storedHeaders[id] && { header: options.storedHeaders[id] },
    });
  }
  const routes = [];
  ctx.provide('connection', {
    fetch: { register: (route) => { routes.push(route); return () => {}; } },
  });
  if (options.settings) ctx.provide('settings', options.settings);
  const config = makeConfig(configOverrides);
  plugin.apply(ctx, config);
  return { ctx, handlers, routes, config };
}

function testCredentials(values = new Map()) {
  return {
    resolve: async (ref) => values.has(ref) ? { value: values.get(ref) } : undefined,
    describe: async (ref) => ({ configured: values.has(ref), writable: true }),
  };
}

async function judgeOnce(handlers, agent, fetchStub, source = agent.testDelegation ? 'resume' : 'startup') {
  const saved = globalThis.fetch;
  globalThis.fetch = fetchStub;
  try {
    assert.equal(handlers.length, 1, 'agent/created 应当只挂一个监听器');
    await new Promise((resolveTick) => setTimeout(resolveTick, 0));
    await handlers[0]({ agent, source });
    return agent.model.selected;
  } finally {
    globalThis.fetch = saved;
  }
}

const answer = (choice) =>
  async () => new Response(JSON.stringify({ answers: { task_type: { choice } } }), { status: 200 });

await test('真实 Connection 将共享 API 注册为必须认证', async () => {
  const ctx = new Context();
  const routes = [];
  ctx.provide('webServer', { register(route) { routes.push(route); return () => {}; } });
  applyConnection(ctx);
  await new Promise(resolveTick => setTimeout(resolveTick, 0));
  const carrier = routes.find(route => route.path === '/api');
  assert.ok(carrier);
  assert.equal(carrier.auth, 'required');
});

async function assertNotJudged(handlers, agent) {
  let calls = 0;
  const result = await judgeOnce(handlers, agent, async () => {
    calls += 1;
    return answer('2')();
  });
  assert.equal(calls, 0);
  assert.equal(result, undefined);
}

const { handlers } = mount();

await test('导出的行身份与包内 cordis.patch.yml 那条装配行同名', () => {
  assert.equal(plugin.name, 'dsh-subagent-judge-dispatch');
  assert.deepEqual(plugin.inject, ['credentials', 'sessions']);
});

await test('旧环境变量密钥不再自动迁移，按站点保存的密钥立即生效', async () => {
  assert.equal(plugin.JUDGE_API_KEY_REF, undefined, '不再导出旧密钥引用');
  const keys = new Map([['SUBAGENT_JUDGE_API_KEY', 'old-key']]);
  const credentials = testCredentials(keys);
  const { handlers, config } = mount({}, { credentials });
  const headers = [];
  const fetchStub = async (_url, init) => {
    headers.push(init.headers.authorization);
    assert.equal(init.redirect, 'error');
    return answer('1')();
  };
  await judgeOnce(handlers, childAgent('key-old'), fetchStub);
  keys.set(await judgeKeyRef('http://judge.invalid/path'), 'new-key');
  await judgeOnce(handlers, childAgent('key-new'), fetchStub);
  config.endpointUrl = { get: () => 'https://another-judge.invalid' };
  await judgeOnce(handlers, childAgent('key-new-origin'), fetchStub);
  const restarted = mount({ endpointUrl: 'https://another-judge.invalid' }, { credentials });
  await judgeOnce(restarted.handlers, childAgent('key-restart'), fetchStub);
  assert.deepEqual(headers, [undefined, 'Bearer new-key', undefined, undefined],
    '旧环境变量里的 key 不再发给任何站点，只有按 origin 哈希保存的 key 会被使用');
});

await test('判断成功时三项一起写到这次调用上', async () => {
  const result = await judgeOnce(handlers, childAgent('child-ok'), answer('1'));
  assert.equal(result.provider, 'd1api');
  assert.equal(result.model, 'deepseek-v4.1-flash');
  assert.equal(result.reasoningEffort, 'low');
});

await test('判断连不上时一个字段都不写', async () => {
  const result = await judgeOnce(handlers, childAgent('child-down'), async () => {
    throw new Error('connection refused');
  });
  assert.equal(result, undefined, '失败必须什么都不写');
});

await test('答复对不上清单时同样一个字都不写', async () => {
  const result = await judgeOnce(handlers, childAgent('child-bad'), answer('99'));
  assert.equal(result, undefined);
});

await test('开启日志详情后保存判断模型、所选类型描述及限长正文', async () => {
  const mounted = mount({ logDetails: true });
  await new Promise((resolveTick) => setTimeout(resolveTick, 0));
  const logRoute = mounted.routes.find((route) => route.path === '/api/dsh-subagent-judge-dispatch/log');
  assert.ok(logRoute, '日志路由注册上了');

  let sent;
  const taskText = '正文开头' + '中间细节'.repeat(600) + '完整正文末尾';
  await judgeOnce(mounted.handlers, childAgent('child-prompt', '只读地盯着这个活', taskText), async (_url, init) => {
    sent = init.body;
    return new Response(JSON.stringify({ answers: { task_type: { choice: '2' } } }), { status: 200 });
  });

  const body = await (await logRoute.fetch(new Request('http://host/api/log'), {})).json();
  assert.equal(body.entries.length, 1);
  const entry = body.entries[0];
  const request = JSON.parse(sent);
  assert.match(request.state.message, /完整正文末尾/);
  assert.ok(request.state.message.length < taskText.length);
  assert.equal(entry.typeId, 2);
  assert.equal(entry.typeDescription, request.questions.task_type.criteria['2']);
  assert.ok(entry.taskText.endsWith('…'));
  assert.ok(taskText.startsWith(entry.taskText.slice(0, -1)));
  assert.ok(Buffer.byteLength(entry.taskText) <= 4096);
  assert.equal(entry.status, 'applied');
  assert.equal(entry.matchedTypeId, entry.typeId);
  assert.equal(entry.model, 'kimi-k3');
  assert.deepEqual(entry.metrics, {
    judgeModel: 'jev-latest', optionCount: 2, subjectLength: request.state.message.length,
  });
  assert.doesNotMatch(JSON.stringify(entry), /只读地盯着这个活/);
  for (const field of ['requestSummary', 'parentTitle', 'childLabel']) assert.equal(Object.hasOwn(entry, field), false);
});

await test('请求失败时仍保留判断模型和选项数量', async () => {
  const mounted = mount();
  await new Promise((resolveTick) => setTimeout(resolveTick, 0));
  const logRoute = mounted.routes.find((route) => route.path === '/api/dsh-subagent-judge-dispatch/log');
  await judgeOnce(mounted.handlers, childAgent('child-fallback-prompt'), async () => {
    throw new Error('connection refused');
  });
  const body = await (await logRoute.fetch(new Request('http://host/api/log'), {})).json();
  assert.equal(body.entries.length, 1);
  assert.equal(body.entries[0].typeId, null, '没判成就是 null，页面据此写「未判成」');
  assert.equal(body.entries[0].reason, 'unreachable');
  assert.equal(body.entries[0].metrics.judgeModel, 'jev-latest');
  assert.equal(body.entries[0].metrics.optionCount, 2);
  assert.equal(body.entries[0].taskText, undefined);
  assert.equal(body.entries[0].typeDescription, undefined);
});

await test('主代理自己不被判断', async () => {
  let called = false;
  const result = await judgeOnce(handlers, mainAgent(), async () => {
    called = true;
    return new Response('{}', { status: 200 });
  });
  assert.equal(result, undefined);
  assert.equal(called, false, '主代理不该触发判断调用');
});

await test('同一个子代理只判一次，再次创建时不再问', async () => {
  let calls = 0;
  const stub = async () => {
    calls += 1;
    return new Response(JSON.stringify({ answers: { task_type: { choice: '2' } } }), { status: 200 });
  };
  const first = await judgeOnce(handlers, childAgent('child-once'), stub);
  const second = await judgeOnce(handlers, childAgent('child-once'), stub);
  assert.equal(calls, 1, '同一子代理只该问一次');
  assert.equal(first.model, 'kimi-k3');
  assert.equal(second, undefined, '第二次不该再写');
});

await test('改写开关关着时不判断也不改写', async () => {
  const off = mount({ enabled: false });
  let called = false;
  const result = await judgeOnce(off.handlers, childAgent('child-off'), async () => {
    called = true;
    return new Response('{}', { status: 200 });
  });
  assert.equal(result, undefined);
  assert.equal(called, false);
});

await test('新安装默认开启并默认判断任务类型，旧配置保留关闭状态且允许单个会话打开', async () => {
  const defaults = plugin.Config({});
  const existing = plugin.Config({ enabled: false });
  assert.equal(defaults.enabled.get(), true);
  assert.equal(defaults.takeoverMode.get(), 'judge');
  assert.equal(readConfigState(defaults).forceRoute, true);
  assert.equal(plugin.Config({ takeoverMode: 'judge', forceRoute: false }).forceRoute.get(), false);
  assert.equal(plugin.Config({ takeoverMode: 'fixed' }).takeoverMode.get(), 'fixed');
  assert.equal(plugin.Config({ takeoverMode: 'pstack' }).takeoverMode.get(), 'pstack');
  assert.deepEqual(plugin.Config({}).fixedRoute.get(), { provider: '', model: '', effort: '' });
  assert.deepEqual(
    plugin.Config({ fixedRoute: { provider: 'a6api', model: 'kimi-k3', effort: 'high' } }).fixedRoute.get(),
    { provider: 'a6api', model: 'kimi-k3', effort: 'high' },
  );
  assert.throws(() => plugin.Config({ takeoverMode: 'invalid' }));
  assert.deepEqual(defaults.sessionOverrides.get(), {});
  assert.deepEqual(plugin.Config({ sessionOverrides: { a: 'fixed', b: 'off', c: 'judge', d: true } }).sessionOverrides.get(),
    { a: 'fixed', b: 'off', c: 'judge', d: true });
  assert.throws(() => plugin.Config({ sessionOverrides: { a: 'bogus' } }));
  assert.equal(existing.enabled.get(), false);

  const { handlers: configured } = mount({ enabled: false, sessionOverrides: { 'session-main': true } });
  const result = await judgeOnce(configured, childAgent('child-enabled'), answer('2'));
  assert.equal(result?.model, 'kimi-k3');
});

await test('根会话的选择作用于直接和嵌套派工，切回默认值后立即生效', async () => {
  const { session: parent } = childAgent('child-parent');
  const sessionOverrides = { 'session-main': false, 'child-parent': true };
  const mounted = mount({ sessionOverrides }, {
    otherSessions: { 'child-parent': parent },
    storedHeaders: { 'child-dormant': { id: 'child-dormant', parentSession: 'session-main', origin: 'subagent' } },
  });
  const nested = childAgent('child-nested');
  nested.session.header = { id: nested.id, parentSession: 'child-parent', origin: 'subagent', delegationDepth: 2 };
  const nestedEvents = nested.session.snapshotEvents();
  nestedEvents[2].data.inserted[0].source.senderSessionId = 'child-parent';
  nested.session.snapshotEvents = () => nestedEvents;
  let calls = 0;
  const stub = async () => { calls += 1; return answer('2')(); };
  assert.equal(await judgeOnce(mounted.handlers, childAgent('child-direct'), stub), undefined);
  assert.equal(await judgeOnce(mounted.handlers, nested, stub), undefined);
  const reloaded = childAgent('child-reloaded');
  reloaded.session.header = { id: reloaded.id, parentSession: 'child-dormant', origin: 'subagent', delegationDepth: 2 };
  assert.equal(await judgeOnce(mounted.handlers, reloaded, stub), undefined);
  assert.equal(calls, 0);
  const logRoute = mounted.routes.find(route => route.path.endsWith('/log'));
  const body = await (await logRoute.fetch(new Request('http://host/api/log'), {})).json();
  assert.deepEqual(body.entries, []);

  delete sessionOverrides['session-main'];
  assert.equal((await judgeOnce(mounted.handlers, nested, stub))?.model, 'kimi-k3');
  assert.equal(calls, 1);
});

await test('会话选择可直接指定判断任务类型、固定子代理模型和关闭，优先于全局默认', async () => {
  const fixedRoute = { provider: 'a6api', model: 'kimi-k3', effort: 'high' };
  const rows = [{ description: '机械修改', provider: 'd1api', model: 'deepseek-v4.1-flash', effort: 'low' }];

  const fixed = mount({ takeoverMode: 'judge', fixedRoute, rows, sessionOverrides: { 'session-main': 'fixed' } });
  let fixedCalls = 0;
  const fixedChild = childAgent('child-session-fixed');
  assert.deepEqual(await judgeOnce(fixed.handlers, fixedChild, async () => { fixedCalls += 1; return answer('2')(); }), {
    provider: 'a6api', model: 'kimi-k3', reasoningEffort: 'high',
  });
  assert.equal(fixedCalls, 0, '会话选了固定子代理模型时不调用判断服务');

  const forced = mount({ enabled: false, sessionOverrides: { 'session-main': 'judge' } });
  assert.equal((await judgeOnce(forced.handlers, childAgent('child-session-judge'), answer('2')))?.model, 'kimi-k3');

  const off = mount({ enabled: true, sessionOverrides: { 'session-main': 'off' } });
  let offCalls = 0;
  assert.equal(await judgeOnce(off.handlers, childAgent('child-session-off'), async () => { offCalls += 1; return answer('2')(); }), undefined);
  assert.equal(offCalls, 0);
  const offLog = off.routes.find(route => route.path.endsWith('/log'));
  assert.deepEqual((await (await offLog.fetch()).json()).entries, []);
});

await test('会话删除后清理对应的 sessionOverrides', async () => {
  const mutations = [];
  let configured = 0;
  const settings = {
    configure: () => { configured += 1; return () => {}; },
    mutate: async (ns, ops) => { mutations.push({ ns, ops }); },
  };
  const sessionOverrides = { 'session-main': 'off', 'deleted-session': 'judge', 'kept-session': 'fixed' };
  const mounted = mount({ sessionOverrides }, { settings });
  for (let tick = 0; tick < 100 && configured === 0; tick += 1) {
    await new Promise((resolveTick) => setTimeout(resolveTick, 10));
  }
  assert.equal(configured, 1, '设置服务可用时挂载设置策略');
  assert.deepEqual(mutations, [], '启动时没有持久化服务，不清理');
  await mounted.ctx.parallel('workspace/session-deleted', { sessionIds: ['deleted-session', 'never-had'] });
  assert.deepEqual(mutations, [{
    ns: 'dsh-subagent-judge-dispatch',
    ops: [{ op: 'unset', path: ['sessionOverrides', 'deleted-session'] }],
  }]);
});

await test('插件启动时清理持久化中已不存在的会话选择', async () => {
  const mutations = [];
  const settings = {
    configure: () => () => {},
    mutate: async (ns, ops) => { mutations.push({ ns, ops }); },
  };
  mount({
    sessionOverrides: { 'session-main': 'off', 'gone-session': 'judge', 'live-session': 'fixed' },
  }, {
    settings,
    otherSessions: { 'live-session': { header: { id: 'live-session' }, snapshotEvents: () => [] } },
    storedHeaders: { 'live-session': { id: 'live-session' } },
  });
  for (let tick = 0; tick < 100 && mutations.length === 0; tick += 1) {
    await new Promise((resolveTick) => setTimeout(resolveTick, 10));
  }
  assert.deepEqual(mutations, [{
    ns: 'dsh-subagent-judge-dispatch',
    ops: [{ op: 'unset', path: ['sessionOverrides', 'gone-session'] }],
  }]);
});

await test('固定模式不需要任务类型，直接选择固定模型且不调用判断服务', async () => {
  const mounted = mount({
    takeoverMode: 'fixed',
    fixedRoute: { provider: 'a6api', model: 'kimi-k3', effort: 'high' },
    rows: [],
  });
  const agent = childAgent('child-fixed');
  const fetchJudge = mock.fn(answer('2'));
  assert.deepEqual(await judgeOnce(mounted.handlers, agent, fetchJudge), {
    provider: 'a6api', model: 'kimi-k3', reasoningEffort: 'high',
  });
  assert.equal(fetchJudge.mock.callCount(), 0, '固定模式不应联系判断服务');
  const log = mounted.routes.find(route => route.path.endsWith('/log'));
  const { entries } = await (await log.fetch()).json();
  assert.deepEqual(entries.map(({ status, typeId, matchedTypeId, provider, model, effort }) => ({
    status, typeId, matchedTypeId, provider, model, effort,
  })), [{
    status: 'applied', typeId: null, matchedTypeId: undefined,
    provider: 'a6api', model: 'kimi-k3', effort: 'high',
  }]);
});

await test('固定模式覆盖父代理显式指定的模型，且没有可识别任务也照样生效', async () => {
  const task = { description: '跑一下测试', prompt: '把测试跑一遍', provider: 'explicit', model: 'initial-model' };
  const mounted = mount({
    takeoverMode: 'fixed',
    fixedRoute: { provider: 'a6api', model: 'kimi-k3', effort: 'high' },
    rows: [],
  }, { parentSession: parentWithCalls([task]) });
  const agent = freshChildAgent('child-fixed-explicit', task.description, { provider: 'explicit', model: 'initial-model' });
  assert.deepEqual(await judgeOnce(mounted.handlers, agent, answer('2')), {
    provider: 'a6api', model: 'kimi-k3', reasoningEffort: 'high',
  });
});

await test('固定模型不可用时保留原路线，并记录原因', async () => {
  for (const [options, reason] of [
    [{}, 'unavailable-route'],
    [{ listModels: async () => { throw new Error('catalog failed'); } }, 'catalog-unavailable'],
  ]) {
    const mounted = mount({
      takeoverMode: 'fixed',
      fixedRoute: { provider: 'a6api', model: 'missing-model', effort: 'high' },
      rows: [],
    }, options);
    const agent = childAgent(`child-fixed-missing-${reason}`);
    assert.equal(await judgeOnce(mounted.handlers, agent, answer('2')), undefined);
    assert.deepEqual(agent.model.current(), INHERITED);
    const log = mounted.routes.find(route => route.path.endsWith('/log'));
    const { entries } = await (await log.fetch()).json();
    assert.equal(entries[0].status, 'kept');
    assert.equal(entries[0].reason, reason);
  }
});

await test('固定模型没填好时跳过，不调用判断服务也不改路线', async () => {
  const mounted = mount({
    takeoverMode: 'fixed',
    fixedRoute: { provider: '', model: '', effort: '' },
    rows: [{ description: '机械修改', provider: 'd1api', model: 'deepseek-v4.1-flash', effort: 'low' }],
  });
  const agent = childAgent('child-fixed-unconfigured');
  const fetchJudge = mock.fn(answer('2'));
  assert.equal(await judgeOnce(mounted.handlers, agent, fetchJudge), undefined);
  assert.equal(fetchJudge.mock.callCount(), 0);
  const log = mounted.routes.find(route => route.path.endsWith('/log'));
  const { entries } = await (await log.fetch()).json();
  assert.equal(entries[0].status, 'skipped');
  assert.equal(entries[0].reason, 'fixed-unconfigured');
});

await test('固定模式仍按日志设置保存任务正文', async () => {
  const task = { description: '跑一下测试', prompt: '固定模型也要记下这段任务正文' };
  const mounted = mount({
    takeoverMode: 'fixed',
    fixedRoute: { provider: 'a6api', model: 'kimi-k3', effort: 'high' },
    logDetails: true,
    rows: [],
  }, { parentSession: parentWithCalls([task]) });
  const agent = freshChildAgent('child-fixed-log', task.description);
  assert.deepEqual(await judgeOnce(mounted.handlers, agent, answer('2')), {
    provider: 'a6api', model: 'kimi-k3', reasoningEffort: 'high',
  });
  const log = mounted.routes.find(route => route.path.endsWith('/log'));
  const { entries } = await (await log.fetch()).json();
  assert.match(entries[0].taskText, /固定模型也要记下这段任务正文/);
});

await test('普通分叉会话的派工使用它自己的开关', async () => {
  const fork = { header: { parentSession: 'session-main' }, snapshotEvents: () => [] };
  const { handlers: configured } = mount(
    { sessionOverrides: { 'session-main': false } },
    { otherSessions: { 'session-fork': fork } },
  );
  const child = childAgent('child-forked-root');
  const childEvents = child.session.snapshotEvents();
  childEvents[2].data.inserted[0].source.senderSessionId = 'session-fork';
  child.session.snapshotEvents = () => childEvents;
  child.session.header.parentSession = 'session-fork';
  assert.equal((await judgeOnce(configured, child, answer('2')))?.model, 'kimi-k3');
});

await test('存在会话开关时找不到真正的根会话，不发送派工正文也不记日志', async () => {
  const parent = childAgent('child-parent');
  parent.session.header.parentSession = 'missing-root';
  const mounted = mount({ sessionOverrides: { 'another-root': true } }, {
    otherSessions: { 'child-parent': parent.session },
  });
  const nested = childAgent('child-unresolved-root');
  nested.session.header.parentSession = parent.id;
  const fetchJudge = mock.fn(answer('2'));
  const dispatch = () => judgeOnce(mounted.handlers, nested, fetchJudge, 'startup');
  assert.equal(await dispatch(), undefined);
  assert.equal(fetchJudge.mock.callCount(), 0);
  const log = mounted.routes.find((route) => route.path.endsWith('/log'));
  assert.deepEqual((await (await log.fetch()).json()).entries, []);
  mounted.config.sessionOverrides = { get: () => ({}) };
  assert.equal((await dispatch())?.model, 'kimi-k3');
  assert.equal(fetchJudge.mock.callCount(), 1);
});

await test('清单没有可选任务类型时不调用判断、不改宿主模型，也不记日志', async () => {
  const complete = { description: '机械修改', provider: 'd1api', model: 'deepseek-v4.1-flash', effort: 'low' };
  for (const rows of [[], [{ ...complete, model: '' }], [{ ...complete, enabled: false }]]) {
    const mounted = mount({ rows });
    const agent = childAgent('child-norows');
    const select = mock.method(agent.model, 'select');
    await assertNotJudged(mounted.handlers, agent);
    assert.equal(select.mock.callCount(), 0);
    assert.deepEqual(agent.model.current(), INHERITED);
    const logRoute = mounted.routes.find((route) => route.path.endsWith('/log'));
    const { entries } = await (await logRoute.fetch()).json();
    assert.deepEqual(entries, []);
  }
});

await test('关掉的任务类型不发给判断模型，编号由后面的行接上', async () => {
  const mounted = mount({
    rows: [
      { description: '机械修改', provider: 'd1api', model: 'deepseek-v4.1-flash', effort: 'low' },
      { enabled: false, description: '暂时关掉的', provider: 'g1api', model: 'gpt-x', effort: 'high' },
      { description: '评审代码', provider: 'a6api', model: 'kimi-k3', effort: 'high' },
    ],
  });
  let body;
  const result = await judgeOnce(mounted.handlers, childAgent('child-disabled'), async (_url, init) => {
    body = JSON.parse(init.body);
    return new Response(JSON.stringify({ answers: { task_type: { choice: '2' } } }), { status: 200 });
  });
  assert.deepEqual(Object.keys(body.questions.task_type.criteria), ['1', '2'], '关掉的行不占号');
  assert.equal(body.questions.task_type.criteria['2'], '评审代码');
  assert.equal(result.model, 'kimi-k3', '答复的 2 是清单里第三条那行');
});

await test('没填全的行不占编号，判断模型收到的编号连续', async () => {
  const mounted = mount({
    rows: [
      { description: '机械修改', provider: 'd1api', model: 'deepseek-v4.1-flash', effort: 'low' },
      { description: '还没填完的', provider: 'g1api', model: '', effort: 'high' },
      { description: '评审代码', provider: 'a6api', model: 'kimi-k3', effort: 'high' },
    ],
  });
  let body;
  const result = await judgeOnce(mounted.handlers, childAgent('child-incomplete'), async (_url, init) => {
    body = JSON.parse(init.body);
    return new Response(JSON.stringify({ answers: { task_type: { choice: '2' } } }), { status: 200 });
  });
  assert.deepEqual(Object.keys(body.questions.task_type.criteria), ['1', '2']);
  assert.equal(body.questions.task_type.criteria['2'], '评审代码');
  assert.equal(result.model, 'kimi-k3', '答复的 2 是第三条那行，不是第二条');
});

await test('答复指向关掉那行原来的位置时一个字段都不写', async () => {
  const mounted = mount({
    rows: [
      { description: '机械修改', provider: 'd1api', model: 'deepseek-v4.1-flash', effort: 'low' },
      { enabled: false, description: '暂时关掉的', provider: 'g1api', model: 'gpt-x', effort: 'high' },
    ],
  });
  const result = await judgeOnce(mounted.handlers, childAgent('child-disabled-gap'), answer('2'));
  assert.equal(result, undefined, '只开了一行，答复 2 对不上清单');
});

await test('日志记的是打开行的编号', async () => {
  const mounted = mount({
    rows: [
      { enabled: false, description: '暂时关掉的', provider: 'g1api', model: 'gpt-x', effort: 'high' },
      { description: '评审代码', provider: 'a6api', model: 'kimi-k3', effort: 'high' },
    ],
  });
  await new Promise((resolveTick) => setTimeout(resolveTick, 0));
  const logRoute = mounted.routes.find((route) => route.path === '/api/dsh-subagent-judge-dispatch/log');
  await judgeOnce(mounted.handlers, childAgent('child-log-number'), answer('1'));
  const body = await (await logRoute.fetch(new Request('http://host/api/log'), {})).json();
  assert.equal(body.entries[0].typeId, 1, '关掉的行不占编号，第二条那行是 1');
  assert.equal(body.entries[0].model, 'kimi-k3');
});

await test('发送的请求体形状：一个问题、编号为键、描述为值', async () => {
  let body;
  await judgeOnce(handlers, childAgent('child-body', '评审一处改动', '评审 src 下这一组改动'), async (_url, init) => {
    body = JSON.parse(init.body);
    return new Response(JSON.stringify({ answers: { task_type: { choice: '2' } } }), { status: 200 });
  });
  assert.equal(body.model, 'jev-latest');
  assert.deepEqual(Object.keys(body.questions.task_type.criteria), ['1', '2']);
  assert.equal(body.questions.task_type.criteria['2'], '评审代码');
});

await test('判断模型读到的是派工标签加任务正文，不只是那句显示用的短标签', async () => {
  let body;
  await judgeOnce(handlers, childAgent('child-subject', '评审一处改动', '评审 src 下这一组改动'), async (_url, init) => {
    body = JSON.parse(init.body);
    return new Response(JSON.stringify({ answers: { task_type: { choice: '2' } } }), { status: 200 });
  });
  assert.equal(
    body.state.message,
    'Delegation label: 评审一处改动\n\n评审 src 下这一组改动',
    '标签在前、任务正文在后，两段都在',
  );
});

await test('任务正文按来源取，不把工作目录提示当成任务', async () => {
  let body;
  await judgeOnce(handlers, childAgent('child-cwd'), async (_url, init) => {
    body = JSON.parse(init.body);
    return new Response(JSON.stringify({ answers: { task_type: { choice: '2' } } }), { status: 200 });
  });
  assert.match(body.state.message, /把测试跑一遍/);
  assert.doesNotMatch(body.state.message, /working directory changed/,
    '工作目录提示是 user 角色的消息，但不是这次派的活');
});

await test('宿主追加的返回指引不送给判断模型', async () => {
  let body;
  await judgeOnce(handlers, childAgent('child-guidance'), async (_url, init) => {
    body = JSON.parse(init.body);
    return new Response(JSON.stringify({ answers: { task_type: { choice: '2' } } }), { status: 200 });
  });
  assert.doesNotMatch(body.state.message, /Your final answer is delivered automatically/,
    '怎么回报讲的是交作业，不是这次干什么');
});

await test('任务正文很长时只取开头与结尾，中间被省掉的字数写明白', async () => {
  const long = `开头的要求。${'中间细节。'.repeat(400)}结尾的要求。`;
  let body;
  await judgeOnce(handlers, childAgent('child-long', '长活', long), async (_url, init) => {
    body = JSON.parse(init.body);
    return new Response(JSON.stringify({ answers: { task_type: { choice: '1' } } }), { status: 200 });
  });
  const message = body.state.message;
  assert.ok(message.length < long.length, '整段原样发出去就没有截断');
  assert.match(message, /^Delegation label: 长活/);
  assert.match(message, /开头的要求。/);
  assert.match(message, /结尾的要求。/);
  assert.match(message, /characters omitted/, '省掉了多少要写出来，读者才分得清截断与短任务');
});

await test('第一次请求时派工消息还挂在收件箱里，也要读到正文', async () => {
  let body;
  await judgeOnce(handlers, childAgent('child-pending'), async (_url, init) => {
    body = JSON.parse(init.body);
    return new Response(JSON.stringify({ answers: { task_type: { choice: '2' } } }), { status: 200 });
  });
  assert.match(body.state.message, /把测试跑一遍/, '收件箱事件里那段正文就是这次的活');
});

await test('新建子代理时任务还没入队，从父会话刚记录的派工调用里读正文', async () => {
  const mounted = mount({}, {
    parentSession: parentWithCalls([{ description: '跑一下测试', prompt: '把测试跑一遍' }]),
  });
  let body;
  const agent = freshChildAgent();
  await judgeOnce(mounted.handlers, agent, async (_url, init) => {
    body = JSON.parse(init.body);
    return new Response(JSON.stringify({ answers: { task_type: { choice: '2' } } }), { status: 200 });
  });
  assert.equal(body?.state.message, 'Delegation label: 跑一下测试\n\n把测试跑一遍');
  assert.ok(agent.model.selected, '宿主记录初始路线后，判断仍应当能改写路线');
});

await test('同一批里派了多个子代理时按标签对上自己那次调用', async () => {
  const mounted = mount({}, {
    parentSession: parentWithCalls([
      { description: '别的活', prompt: '别的任务正文' },
      { description: '跑一下测试', prompt: '把测试跑一遍' },
      { description: '再别的活', prompt: '再别的任务正文' },
    ]),
  });
  let body;
  await judgeOnce(mounted.handlers, freshChildAgent(), async (_url, init) => {
    body = JSON.parse(init.body);
    return new Response(JSON.stringify({ answers: { task_type: { choice: '2' } } }), { status: 200 });
  });
  assert.equal(body.state.message, 'Delegation label: 跑一下测试\n\n把测试跑一遍',
    '必须按子代理自己的标签取那一条，不能取最后一条');
});

await test('经 run_code 派工时父会话记的是 ptc 事件，正文照样读得到', async () => {
  const mounted = mount({}, {
    parentSession: parentWithPtcCalls([{ description: '跑一下测试', prompt: '把测试跑一遍' }]),
  });
  let body;
  await judgeOnce(mounted.handlers, freshChildAgent(), async (_url, init) => {
    body = JSON.parse(init.body);
    return new Response(JSON.stringify({ answers: { task_type: { choice: '2' } } }), { status: 200 });
  });
  assert.equal(body.state.message, 'Delegation label: 跑一下测试\n\n把测试跑一遍');
});

await test('同一批 ptc 派工里按标签对上自己那次，别的工具的嵌套调用不算派工', async () => {
  const mounted = mount({}, {
    parentSession: parentWithPtcCalls([
      { description: '别的活', prompt: '别的任务正文' },
      { description: '跑一下测试', prompt: '把测试跑一遍' },
    ]),
  });
  let body;
  await judgeOnce(mounted.handlers, freshChildAgent(), async (_url, init) => {
    body = JSON.parse(init.body);
    return new Response(JSON.stringify({ answers: { task_type: { choice: '2' } } }), { status: 200 });
  });
  assert.equal(body.state.message, 'Delegation label: 跑一下测试\n\n把测试跑一遍',
    '必须按子代理自己的标签取那一条，不能取最后一条，也不能取 bash 那条');
});

await test('父会话没有可关联的派工调用时保留原路线', async () => {
  const mounted = mount({}, { parentSession: { header: { id: 'session-main' }, snapshotEvents: () => [] } });
  await assertNotJudged(mounted.handlers, freshChildAgent('child-fresh-nocall'));
});

await test('冷父只靠持久化头部识别主会话开关，恢复时保留模型且不外发收件箱正文', async () => {
  const parentId = 'cold-root';
  const child = childAgent('cold-resumed', '冷恢复派工', '这段正文只在子代理的收件箱', { pending: true });
  child.session.header.parentSession = parentId;
  const [descriptor] = child.session.snapshotEvents();
  child.session.snapshotEvents = () => [descriptor, {
    type: 'agent/inbox/spliced',
    data: { inserted: [delegationMessage('这段正文只在子代理的收件箱', RETURN_GUIDANCE, parentId)] },
  }];
  const mounted = mount({ enabled: false, sessionOverrides: { [parentId]: true }, logDetails: true }, {
    storedHeaders: { [parentId]: { id: parentId } },
  });
  await assertNotJudged(mounted.handlers, child);
  assert.deepEqual(child.model.current(), INHERITED);
  const log = mounted.routes.find(route => route.path.endsWith('/log'));
  const { entries } = await (await log.fetch()).json();
  assert.deepEqual(entries.map(({ status, reason, taskText }) => [status, reason, taskText]), [
    ['skipped', 'unidentified-task', undefined],
  ]);
});

await test('无关工具、已完成或标签重复的派工调用都不能提供任务正文', async () => {
  const args = { description: '跑一下测试', prompt: '同一标签的无关正文' };
  const wrongTool = nativeCall(args, { name: 'generate_image' });
  const completed = [nativeCall(args), { type: 'tool/result', data: { message: { toolCallId: 'native-1' } } }];
  const settledPtc = [ptcCall('subagent', args), { type: 'tool/ptc-dispatch', data: { subCallId: 'ptc-1' } }];
  const ambiguous = [nativeCall(args), ptcCall('subagent_fork', args)];
  for (const events of [[wrongTool], completed, settledPtc, ambiguous]) {
    const mounted = mount({}, { parentSession: { header: { id: 'session-main' }, snapshotEvents: () => events } });
    await assertNotJudged(mounted.handlers, freshChildAgent());
  }
});

await test('有模型记录的子代理恢复时不重复记日志，新派工仍记录跳过原因', async () => {
  for (const event of [{ type: 'model/selection', data: INHERITED }, { type: 'request/header' }]) {
    const { handlers, routes } = mount();
    const agent = childAgent();
    const events = [...agent.session.snapshotEvents(), event];
    agent.session.snapshotEvents = () => events;
    const fetchJudge = mock.fn(answer('2'));
    const dispatch = (source) => judgeOnce(handlers, agent, fetchJudge, source);
    await dispatch('startup');
    await dispatch('resume');
    await dispatch('resume');
    const log = routes.find(route => route.path.endsWith('/log'));
    const { entries } = await (await log.fetch()).json();
    assert.deepEqual(entries.map(({ status, reason }) => [status, reason]), [['skipped', 'recorded-route']]);
    assert.equal(fetchJudge.mock.callCount(), 0);
    assert.equal(agent.model.selected, undefined);
  }
});

await test('已恢复的初始任务必须来自直接父会话，且父日志必须关联到本子代理', async () => {
  const agent = childAgent('child-resumed', '跑一下测试', '做这次派工', { committed: true });
  const [descriptor] = agent.session.snapshotEvents();
  const pending = (sender) => ({
    type: 'agent/inbox/spliced',
    data: { inserted: [delegationMessage('做这次派工', RETURN_GUIDANCE, sender)] },
  });
  const own = [descriptor, pending('sibling'), { type: 'user/message', data: {
    source: { kind: 'user' }, content: [{ type: 'text', text: '做这次派工' }],
  } }];
  agent.session.snapshotEvents = () => own;
  await assertNotJudged(mount().handlers, agent);
  own.push(pending('session-main'));
  const wrongCatalog = mount({}, { parentSession: { header: { id: 'session-main' }, snapshotEvents: () => [
    nativeCall(agent.testDelegation), { type: 'subagent/catalog', data: { childId: 'different-child' } },
  ] } });
  await assertNotJudged(wrongCatalog.handlers, agent);
  assert.equal((await judgeOnce(mount().handlers, agent, answer('2')))?.model, 'kimi-k3');
});

await test('宿主模板契约：发件说明与回报指引的文案变化或缺失，恢复仍按结构认出原任务', async () => {
  const variants = [
    { attribution: '子代理收到 lead 发来的消息：', guidance: '完成后把结果和相关证据交回父代理。' },
    { attribution: 'Another localized attribution: ', guidance: 'Different return guidance.' },
    { attribution: 'Agent lead sent a message: ', includeGuidance: false },
    { attribution: 'Localized attribution: ', guidance: '' },
  ];
  for (const [index, options] of variants.entries()) {
    const mounted = mount();
    const agent = childAgent(`child-template-${index}`, '跑一下测试', '把测试跑一遍', options);
    let body;
    const selected = await judgeOnce(mounted.handlers, agent, async (_url, init) => {
      body = JSON.parse(init.body);
      return answer('2')();
    });
    assert.equal(selected?.model, 'kimi-k3', '模板换文案后恢复仍应识别出任务并判断');
    assert.equal(body.state.message, 'Delegation label: 跑一下测试\n\n把测试跑一遍', '任务正文不应混入发件说明或回报指引');
  }
});

await test('宿主模板契约：只剩任务正文的旧消息仍能匹配，任务不吻合则拒绝', async () => {
  const agent = childAgent('child-template-legacy', '跑一下测试', '把测试跑一遍', { committed: true });
  const [descriptor] = agent.session.snapshotEvents();
  const original = agent.testDelegation;
  agent.session.snapshotEvents = () => [descriptor, {
    type: 'user/message',
    data: {
      source: { kind: 'agent-message', form: 'relay', senderSessionId: 'session-main' },
      content: [{ type: 'text', text: original.prompt }],
    },
  }];
  assert.equal((await judgeOnce(mount().handlers, agent, answer('2')))?.model, 'kimi-k3');

  const mismatch = childAgent('child-template-mismatch', '跑一下测试', '把测试跑一遍', { committed: true });
  const [mismatchDescriptor] = mismatch.session.snapshotEvents();
  mismatch.session.snapshotEvents = () => [mismatchDescriptor, {
    type: 'user/message',
    data: {
      source: { kind: 'agent-message', form: 'relay', senderSessionId: 'session-main' },
      content: [{ type: 'text', text: '另一段不吻合的正文' }],
    },
  }];
  await assertNotJudged(mount().handlers, mismatch);
});

await test('新派工的规则可改写父代理指定的路线，判不成或恢复时保留初始选择', async () => {
  const explicit = { provider: 'explicit', model: 'initial-model', reasoningEffort: 'medium' };
  const task = { description: '跑一下测试', prompt: '把测试跑一遍' };
  const callers = [
    parentWithCalls([{ ...task, provider: explicit.provider, model: explicit.model, reasoning_effort: explicit.reasoningEffort }]),
    parentWithPtcCalls([{ ...task, model: explicit.model }]),
  ];
  for (const parentSession of callers) {
    const { handlers } = mount({}, { parentSession });
    const child = (id) => freshChildAgent(id, task.description, explicit);
    const matched = child('child-explicit-match');
    assert.equal((await judgeOnce(handlers, matched, answer('2')))?.model, 'kimi-k3');
    const kept = child('child-explicit-kept');
    assert.equal(await judgeOnce(handlers, kept, answer('none')), undefined);
    assert.deepEqual(kept.model.current(), explicit);
    const resumed = child('child-explicit-resume');
    const fetchJudge = mock.fn(answer('2'));
    assert.equal(await judgeOnce(handlers, resumed, fetchJudge, 'resume'), undefined);
    assert.deepEqual(resumed.model.current(), explicit);
    assert.equal(fetchJudge.mock.callCount(), 0);
  }
});

await test('强制路由关闭时仅在未指定模型时接管，父代理点名模型时跳过判断', async () => {
  const task = { description: '跑一下测试', prompt: '把测试跑一遍' };
  for (const parentCalls of [parentWithCalls, parentWithPtcCalls]) {
    const fetchJudge = mock.fn(answer('2'));
    for (const model of ['initial-model', ' ']) {
      const explicit = { provider: 'explicit', model, reasoningEffort: 'medium' };
      const { handlers, routes } = mount({ takeoverMode: 'judge', forceRoute: false }, {
        parentSession: parentCalls([{ ...task, provider: explicit.provider, model }]),
      });
      const child = freshChildAgent('child-specified', task.description, explicit);
      assert.equal(await judgeOnce(handlers, child, fetchJudge), undefined);
      assert.equal(fetchJudge.mock.callCount(), 0);
      assert.deepEqual(child.model.current(), explicit);
      const log = routes.find(route => route.path.endsWith('/log'));
      const { entries } = await (await log.fetch()).json();
      assert.deepEqual(entries.map(({ status, reason, provider, model }) => ({ status, reason, provider, model })), [
        { status: 'skipped', reason: 'explicit-route', provider: explicit.provider, model },
      ]);
    }

    for (const extra of [{ provider: 'explicit-p' }, { reasoning_effort: 'high' }, { provider: '', reasoning_effort: 'low' }]) {
      const explicitField = mount({ takeoverMode: 'judge', forceRoute: false }, { parentSession: parentCalls([{ ...task, ...extra }]) });
      assert.equal(await judgeOnce(explicitField.handlers, freshChildAgent('child-partial-explicit'), fetchJudge), undefined);
    }
    for (const call of [task, { ...task, model: '' }, { ...task, provider: '', reasoning_effort: '' }]) {
      const unspecified = mount({ takeoverMode: 'judge', forceRoute: false }, { parentSession: parentCalls([call]) });
      const inherited = freshChildAgent('child-unspecified', task.description, INHERITED);
      assert.equal((await judgeOnce(unspecified.handlers, inherited, fetchJudge))?.model, 'kimi-k3');
    }
  }
});

await test('判断期间关闭强制路由时保留父代理已指定的模型', async () => {
  const explicit = { provider: 'explicit', model: 'initial-model' };
  const task = { description: '跑一下测试', prompt: '把测试跑一遍', ...explicit };
  const parentSession = parentWithCalls([task]);
  const { handlers, config } = mount({}, { parentSession });
  const child = freshChildAgent('child-mode-changed', task.description, explicit);
  assert.equal(await judgeOnce(handlers, child, async () => {
    config.forceRoute.get = () => false;
    return answer('2')();
  }), undefined);
  assert.deepEqual(child.model.current(), explicit);
});

await test('同一模型服务的不同 Cordis 包装对象不会阻止分派', async () => {
  const listModels = mock.fn(async () => [{ id: 'kimi-k3' }, { id: 'other-model' }]);
  const { ctx, handlers } = mount({ rows: [
    { description: '实现', provider: 'a6api', model: 'other-model', effort: 'low' },
    { description: '评审', provider: 'a6api', model: 'kimi-k3', effort: 'high' },
  ] }, { trackLlm: true, listModels });
  const service = ctx.get('llm');
  assert.notEqual(ctx.get('llm'), service);

  const agent = childAgent('child-wrapped-llm');
  await judgeOnce(handlers, agent, async () => {
    assert.equal(listModels.mock.callCount(), 1);
    return answer('2')();
  });
  assert.deepEqual(agent.model.current(), { provider: 'a6api', model: 'kimi-k3', reasoningEffort: 'high' });
});

await test('改写前核对实时模型目录、供应商和模型支持的推理等级', async () => {
  const selected = { provider: 'a6api', model: 'kimi-k3', reasoningEffort: 'high' };
  const cases = [
    { options: { llm: false }, reason: 'catalog-unavailable', calls: 0 },
    { options: { listModels: async () => [{ id: 'different-model' }] }, reason: 'no-authorized-route', calls: 0 },
    { options: { listModels: async () => { throw Object.assign(new Error('missing provider'), { code: 'NO_ADAPTER' }); } }, reason: 'no-authorized-route', calls: 0 },
    { options: { listModels: async () => { throw new Error('catalog failed'); } }, reason: 'catalog-unavailable', calls: 0 },
    {
      options: { preflight: async (route) => {
        assert.deepEqual(route, selected);
        throw new Error('unsupported reasoning effort');
      } },
      reason: 'unavailable-route', calls: 1,
    },
  ];
  for (const [index, { options, reason, calls }] of cases.entries()) {
    const mounted = mount({}, options);
    const agent = childAgent(`child-blocked-${index}`);
    let sent = 0;
    const result = await judgeOnce(mounted.handlers, agent, async () => {
      sent++;
      return answer('2')();
    });
    assert.equal(result, undefined);
    assert.deepEqual(agent.model.current(), INHERITED);
    const route = mounted.routes.find((item) => item.path.endsWith('/log'));
    const body = await (await route.fetch(new Request('http://host/api/log'), {})).json();
    assert.equal(sent, calls);
    assert.equal(body.entries[0]?.reason, reason);
    assert.equal(body.entries[0]?.model, INHERITED.model);
  }

  let listed = false;
  const listModels = mock.fn(async (provider) => listed && provider === selected.provider ? [{ id: selected.model }] : []);
  const mounted = mount({}, { listModels });
  assert.equal(await judgeOnce(mounted.handlers, childAgent('child-revoked'), answer('2')), undefined);
  listed = true;
  assert.deepEqual(await judgeOnce(mounted.handlers, childAgent('child-listed'), answer('2')), selected);
  listed = false;
  assert.equal(await judgeOnce(mounted.handlers, childAgent('child-removed-next-decision'), answer('2')), undefined,
    '跨决策无 TTL 缓存，目录撤下立即被下一次决策看到');
  assert.equal(listModels.mock.callCount() >= 3, true);
});

await test('判断和预检共用 5 秒，忽略中止的预检迟到后不改写也不追加日志', async () => {
  let finishJudge;
  let finishPreflight;
  let judgeSignal;
  let preflightSignal;
  const judgeStarted = Promise.withResolvers();
  const preflightStarted = Promise.withResolvers();
  const mounted = mount({}, { preflight: (_route, signal) => {
    preflightSignal = signal;
    preflightStarted.resolve();
    return new Promise((resolve) => { finishPreflight = resolve; });
  } });
  await new Promise((resolve) => setTimeout(resolve, 0));
  const agent = childAgent('child-slow-preflight');
  const saved = globalThis.fetch;
  globalThis.fetch = (_url, init) => {
    judgeSignal = init.signal;
    judgeStarted.resolve();
    return new Promise((resolve) => { finishJudge = resolve; });
  };
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const dispatch = mounted.handlers[0]({ agent, source: 'resume' });
    await judgeStarted.promise;
    mock.timers.tick(4000);
    finishJudge(await answer('2')());
    await preflightStarted.promise;
    assert.equal(preflightSignal, judgeSignal);
    mock.timers.tick(999);
    assert.equal(preflightSignal.aborted, false);
    mock.timers.tick(1);
    assert.equal(preflightSignal.aborted, true);
    const completed = await Promise.race([
      dispatch.then(() => true),
      new Promise((resolve) => setImmediate(() => resolve(false))),
    ]);
    assert.equal(completed, true, '预检仍挂起时派工钩子就应该结束');
    assert.equal(agent.model.selected, undefined);
    const route = mounted.routes.find((item) => item.path.endsWith('/log'));
    const entries = async () => (await (await route.fetch(new Request('http://host/api/log'), {})).json()).entries;
    const before = await entries();
    assert.equal(before.length, 1);
    assert.equal(before[0].reason, 'timeout');
    finishPreflight({});
    await new Promise(setImmediate);
    assert.equal(agent.model.selected, undefined);
    assert.deepEqual(await entries(), before);
  } finally {
    mock.timers.reset();
    globalThis.fetch = saved;
  }
});

await test('真实 Cordis 插件作用域能使用内置派工清单之外的目录模型', async () => {
  freshHome();
  const ctx = new Context();
  const agent = freshChildAgent('child-real-scope');
  const parent = parentWithCalls([{ description: '跑一下测试', prompt: '把测试跑一遍' }]);
  ctx.provide('credentials', testCredentials());
  ctx.provide('sessions', { get: () => parent });
  const modelRoute = { provider: 'custom', model: 'project-model' };
  ctx.provide('subagentModelSelection', { allowedRoutes: () => [] });
  let resolved;
  ctx.provide('llm', {
    listModels: async (provider) => provider === modelRoute.provider ? [{ id: modelRoute.model }] : [],
    resolveCallConfig: async (route) => { resolved = route; },
  });
  await ctx.plugin({
    name: plugin.name,
    inject: plugin.inject,
    apply(scope) {
      plugin.apply(scope, makeConfig({ logEnabled: false, rows: [{ ...modelRoute, description: '评审', effort: 'high' }] }));
    },
  });
  await new Promise((resolveTick) => setTimeout(resolveTick, 0));
  const saved = globalThis.fetch;
  globalThis.fetch = answer(1);
  try {
    await ctx.serial('agent/created', { agent, source: 'startup' });
    assert.deepEqual(resolved, { ...modelRoute, reasoningEffort: 'high' });
    assert.deepEqual(agent.model.selected, resolved);
  } finally {
    globalThis.fetch = saved;
  }
});

await test('判断期间记录的模型选择优先于自动改写', async () => {
  const agent = freshChildAgent('child-manual-selection');
  const own = agent.session.snapshotEvents();
  agent.session.snapshotEvents = () => own;
  const { handlers } = mount({}, {
    parentSession: parentWithCalls([{ description: '跑一下测试', prompt: '把测试跑一遍' }]),
    preflight: async () => { own.push({ type: 'model/selection', data: INHERITED }); },
  });
  assert.equal(await judgeOnce(handlers, agent, answer('2')), undefined);
  assert.equal(own.filter((event) => event.type === 'model/selection').length, 2);
});

await test('等待答复时禁用旧规则，另一条还开着也不能写入旧结果', async () => {
  const mounted = mount();
  const result = await judgeOnce(mounted.handlers, childAgent('child-outdated-rule'), async () => {
    const rows = mounted.config.rows.get();
    mounted.config.rows = { get: () => [{ ...rows[0], enabled: false }, rows[1]] };
    return answer('1')();
  });
  assert.equal(result, undefined);
  const logRoute = mounted.routes.find((route) => route.path.endsWith('/log'));
  const { entries: [entry] } = await (await logRoute.fetch()).json();
  assert.equal(entry.reason, 'settings-changed');
  assert.equal(entry.status, 'kept');
  assert.equal(entry.typeId, null);
  assert.equal(entry.matchedTypeId, 1, '仍记下服务选的是旧清单里的 1');
  assert.equal(entry.typeDescription, undefined, '默认日志不保存类型描述');
  assert.equal(entry.taskText, undefined, '默认日志不保存任务正文');
  assert.equal(typeof entry.phaseTimingsMs.judge, 'number');
});

await test('等密钥时从模型目录撤下路线，此次任务正文不再发出', async () => {
  const pending = Promise.withResolvers();
  const started = Promise.withResolvers();
  let listed = true;
  const credentials = testCredentials();
  credentials.resolve = async () => {
    started.resolve();
    return pending.promise;
  };
  const mounted = mount({}, { credentials, listModels: async (provider) => listed ? defaultCatalog(provider) : [] });
  const running = assertNotJudged(mounted.handlers, childAgent('child-revoked-before-send'));
  await started.promise;
  listed = false;
  pending.resolve({ value: 'key' });
  await running;
});

await test('等待模型目录时有新的选择记录，不向判断端点发送任务', async () => {
  const lookup = Promise.withResolvers();
  const started = Promise.withResolvers();
  const mounted = mount({}, { listModels: async () => {
    started.resolve();
    return lookup.promise;
  } });
  const agent = childAgent('child-pre-send-stale');
  const events = agent.session.snapshotEvents();
  agent.session.snapshotEvents = () => events;
  const fetchJudge = mock.fn(answer('2'));
  const dispatch = judgeOnce(mounted.handlers, agent, fetchJudge);
  await started.promise;
  events.push({ type: 'model/selection', data: { provider: 'manual', model: 'later-choice' } });
  lookup.resolve([{ id: 'kimi-k3' }]);
  assert.equal(await dispatch, undefined);
  assert.equal(fetchJudge.mock.callCount(), 0);
});

await test('候选目录查询挂起时启动可以中止，迟到的查询也不能改写', async () => {
  const lookup = Promise.withResolvers();
  const started = Promise.withResolvers();
  const mounted = mount({}, {
    listModels: async () => {
      started.resolve();
      return lookup.promise;
    },
  });
  await new Promise(setImmediate);
  const agent = childAgent('child-final-cancelled');
  const controller = new AbortController();
  const saved = globalThis.fetch;
  globalThis.fetch = answer('2');
  try {
    const dispatch = mounted.handlers[0]({ agent, source: 'resume', signal: controller.signal });
    await started.promise;
    controller.abort();
    assert.equal(await Promise.race([
      dispatch.then(() => true), new Promise((resolve) => setImmediate(() => resolve(false))),
    ]), true);
    lookup.resolve([{ id: 'kimi-k3' }]);
    await new Promise(setImmediate);
    assert.equal(agent.model.selected, undefined);
    const log = mounted.routes.find((route) => route.path.endsWith('/log'));
    assert.deepEqual((await (await log.fetch()).json()).entries, []);
  } finally {
    lookup.resolve(false);
    globalThis.fetch = saved;
  }
});

await test('返回 none 视为 unmatched，有效编号可选用模型默认强度', async () => {
  const chosen = { provider: 'a6api', model: 'kimi-k3' };
  const validate = [];
  const mounted = mount({ rows: [{ ...chosen, description: '评审代码', useDefaultEffort: true }] }, {
    preflight: async (route) => { validate.push(route); return { ...route, reasoningEffort: 'medium' }; },
  });
  const agent = childAgent('child-choice-none');
  assert.equal(await judgeOnce(mounted.handlers, agent, answer('none')), undefined);
  assert.deepEqual(agent.model.current(), INHERITED);
  assert.deepEqual(validate, []);
  assert.deepEqual(await judgeOnce(mounted.handlers, childAgent('child-default-effort'), answer('1')), chosen);
  assert.deepEqual(validate, [chosen]);
  const logRoute = mounted.routes.find((route) => route.path.endsWith('/log'));
  const { entries } = await (await logRoute.fetch()).json();
  assert.equal(entries.find((entry) => entry.status === 'applied')?.effort, 'medium');
  assert.equal(entries.find((entry) => entry.status === 'kept')?.reason, 'unmatched');
});

await test('已经落盘成 user/message 的那份也认，两次读到同一段正文', async () => {
  let body;
  await judgeOnce(handlers, childAgent('child-committed', '跑一下测试', '把测试跑一遍', { committed: true }), async (_url, init) => {
    body = JSON.parse(init.body);
    return new Response(JSON.stringify({ answers: { task_type: { choice: '2' } } }), { status: 200 });
  });
  assert.equal(body.state.message, 'Delegation label: 跑一下测试\n\n把测试跑一遍');
});

await test('叉出来的子代理只读自己的事件，不把祖先的文字送给判断模型', async () => {
  let body;
  await judgeOnce(handlers, forkedChildAgent(), async (_url, init) => {
    body = JSON.parse(init.body);
    return new Response(JSON.stringify({ answers: { task_type: { choice: '1' } } }), { status: 200 });
  });
  assert.match(body.state.message, /^Delegation label: 真正这次派的活/,
    '必须取子代理自己的最后一条 descriptor');
  assert.doesNotMatch(body.state.message, /祖先的活/, '不能读到被浇灌进来的祖先标签');
  assert.doesNotMatch(body.state.message, /父代理对话的第一条消息/);
});

await test('判断过的子代理记忆有上限，不会随运行时间无限长大', async () => {
  const first = childAgent('child-many-0');
  await judgeOnce(handlers, first, answer('1'));
  for (let i = 1; i < 501; i += 1) {
    await judgeOnce(handlers, childAgent(`child-many-${i}`), answer('1'));
  }

  let recent = false;
  await judgeOnce(handlers, childAgent('child-many-499'), async () => {
    recent = true;
    return new Response(JSON.stringify({ answers: { task_type: { choice: '1' } } }), { status: 200 });
  });
  assert.equal(recent, false, '最近判过的孩子仍该被记住，不再重复问');

  let oldest = false;
  await judgeOnce(handlers, first, async () => {
    oldest = true;
    return new Response(JSON.stringify({ answers: { task_type: { choice: '1' } } }), { status: 200 });
  });
  assert.equal(oldest, true, '最早那个已被挤出记忆，所以会重新问一次');
});

await test('包内 cordis.patch.yml 只有一条装配行，id 与包名各自独立地对上', () => {
  const patch = readFileSync(join(root, 'cordis.patch.yml'), 'utf8')
    .split('\n')
    .map((line) => line.replace(/(^|\s)#.*$/, ''))
    .filter((line) => line.trim() !== '')
    .join('\n');
  const rows = [...patch.matchAll(/-\s*id:\s*(\S+)\s*\n\s*name:\s*'([^']+)'/g)];
  assert.equal(rows.length, 1, '包内 cordis.patch.yml 应当只有一条装配行');
  assert.equal(rows[0][1], plugin.name);
  assert.equal(rows[0][2], pkgName);
});

await test('HTTP 路由只暴露日志与试通，不再注册 key-status', async () => {
  const { routes } = mount();
  await new Promise((resolveTick) => setTimeout(resolveTick, 0));
  assert.deepEqual(routes.map((route) => route.path).sort(), [
    '/api/dsh-subagent-judge-dispatch/log', '/api/dsh-subagent-judge-dispatch/probe',
  ]);
  assert.deepEqual(plugin.Config({
    sessionOverrides: { a: 'when-unspecified', b: 'force', c: true, d: false },
  }).sessionOverrides.get(), { a: 'when-unspecified', b: 'force', c: true, d: false });
});

await test('会话旧值 when-unspecified 在全局强制路由开启时不覆盖父指定模型，未指定时仍判断', async () => {
  const task = { description: '跑一下测试', prompt: '把测试跑一遍' };
  const explicit = { provider: 'explicit', model: 'initial-model' };
  const overrides = { 'session-main': 'when-unspecified' };
  const withExplicit = mount({ takeoverMode: 'judge', forceRoute: true, sessionOverrides: overrides }, {
    parentSession: parentWithCalls([{ ...task, ...explicit }]),
  });
  const explicitFetch = mock.fn(answer('2'));
  const explicitChild = freshChildAgent('child-legacy-when-explicit', task.description, { ...explicit, reasoningEffort: 'medium' });
  assert.equal(await judgeOnce(withExplicit.handlers, explicitChild, explicitFetch), undefined);
  assert.equal(explicitFetch.mock.callCount(), 0);
  assert.deepEqual(explicitChild.model.current(), { ...explicit, reasoningEffort: 'medium' });

  const withUnspecified = mount({ takeoverMode: 'judge', forceRoute: true, sessionOverrides: overrides }, {
    parentSession: parentWithCalls([task]),
  });
  const applied = await judgeOnce(
    withUnspecified.handlers, freshChildAgent('child-legacy-when-open', task.description, INHERITED), answer('2'),
  );
  assert.deepEqual(applied, { provider: 'a6api', model: 'kimi-k3', reasoningEffort: 'high' });

  const legacyForce = mount({ takeoverMode: 'judge', forceRoute: false, sessionOverrides: { 'session-main': 'force' } }, {
    parentSession: parentWithCalls([{ ...task, ...explicit }]),
  });
  const forced = await judgeOnce(
    legacyForce.handlers, freshChildAgent('child-legacy-force', task.description, { ...explicit }), answer('2'),
  );
  assert.deepEqual(forced, { provider: 'a6api', model: 'kimi-k3', reasoningEffort: 'high' });
});

await test('会话旧布尔 true 固化为判断模式，不随全局默认切到固定模式而漂移', async () => {
  const mounted = mount({
    enabled: false,
    takeoverMode: 'fixed',
    fixedRoute: { provider: 'a6api', model: 'fixed-only-model', effort: 'high' },
    sessionOverrides: { 'session-main': true },
  });
  const fetchJudge = mock.fn(answer('2'));
  const applied = await judgeOnce(mounted.handlers, childAgent('child-legacy-true'), fetchJudge);
  assert.deepEqual(applied, { provider: 'a6api', model: 'kimi-k3', reasoningEffort: 'high' });
  assert.equal(fetchJudge.mock.callCount(), 1);
});

await test('根会话链解析按父会话缓存，非空 sessionOverrides 下同一父会话的子代理不重复 stat 祖先链', async () => {
  const mounted = mount({
    sessionOverrides: { 'root-chain': false },
    fixedRoute: { provider: 'a6api', model: 'kimi-k3', effort: 'high' },
  }, {
    storedHeaders: {
      'mid-chain': { id: 'mid-chain', parentSession: 'root-chain', origin: 'subagent', delegationDepth: 1 },
      'root-chain': { id: 'root-chain' },
    },
  });
  const persistence = mounted.ctx.get('sessionPersistence');
  const statCalls = [];
  const originalStat = persistence.stat;
  persistence.stat = async (id) => { statCalls.push(id); return originalStat(id); };

  const sibling = (id) => {
    const agent = childAgent(id);
    agent.session.header = { id, parentSession: 'mid-chain', origin: 'subagent', delegationDepth: 2 };
    return agent;
  };
  const fetchJudge = mock.fn(answer('2'));
  assert.equal(await judgeOnce(mounted.handlers, sibling('child-chain-1'), fetchJudge), undefined);
  assert.deepEqual(statCalls, ['mid-chain', 'root-chain']);
  assert.equal(await judgeOnce(mounted.handlers, sibling('child-chain-2'), fetchJudge), undefined);
  assert.deepEqual(statCalls, ['mid-chain', 'root-chain'], '同一父会话的后续子代理命中根会话缓存');
  assert.equal(fetchJudge.mock.callCount(), 0, '根会话关闭覆盖仍被继承，不误伤子代理');

  mounted.config.sessionOverrides = { get: () => ({ 'root-chain': 'fixed' }) };
  assert.deepEqual(await judgeOnce(mounted.handlers, sibling('child-chain-3'), fetchJudge), {
    provider: 'a6api', model: 'kimi-k3', reasoningEffort: 'high',
  });
  assert.deepEqual(statCalls, ['mid-chain', 'root-chain'], '改会话开关后仍复用缓存的根会话链');
});

console.log(`${passed}/${total} passed`);
