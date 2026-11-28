/**
 * 宿主半边自检：真 cordis `Context` + 真 `ToolRuntime`（内核包来自本包 devDependencies），
 * 断言工具注册得上、配置形状对、催办接线在真事件派发下按预期注入。
 *
 * 跑法：pnpm test / node scripts/smoke-host.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Context, Service } from '@deepseek-ai/cordis';
import SystemPrompt from '@deepseek-ai/dsh-system-prompt';
import ToolRuntime from '@deepseek-ai/dsh-tools';
import { NativeToolRegistry } from '@deepseek-ai/dsh-tools/pipeline';

import * as plugin from '../lib/index.js';

const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
const pkgName = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).name;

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

/** 起一个真内核上下文：工具表 + 它写工具 schema 用的提示词服务。 */
function host(existing = []) {
  const ctx = new Context();
  new SystemPrompt(ctx, {});
  new ToolRuntime(ctx);
  ctx.tools.setRoot(new NativeToolRegistry());
  class Agents extends Service {
    constructor() { super(ctx, 'agents'); this.items = existing; }
    list() { return this.items; }
  }
  new Agents();
  return ctx;
}

/**
 * 起一份装好本插件的宿主，并给出驱动三条事件的入口。
 * @param {number} threshold - 催办阈值。
 * @param {object} [extra] - 配置里其余的字段（例如 `resetOnProse`）。
 * @param {object} [config] - 直接给一份配置替身，用来验「现读」；省略时按前两个参数造。
 */
function harness(threshold, extra = {}, config = new plugin.Config({ nudgeAfter: threshold, ...extra }), existing = []) {
  const ctx = host(existing);
  plugin.apply(ctx, config);
  const signal = new AbortController().signal;
  let calls = 0;
  let seq = 0;
  return {
    ctx,
    signal,
    tool: ctx.tools.get('notify_user'),
    /** 已有或新创建的 agent 能从根注册表看到的工具。 */
    async admitted(agent) {
      if (!ctx.agents.list().includes(agent)) {
        ctx.agents.list().push(agent);
        await ctx.serial('agent/created', { agent, source: 'startup' });
      }
      return ctx.tools.getAll(agent).map(tool => tool.name);
    },
    /** 一次模型直接发起的工具调用（根调用）。 */
    rootCall(agent, name = 'read', result = { isError: false, content: [] }) {
      calls += 1;
      return ctx.emit('tools/result', {
        callId: `call-${calls}`, rootCallId: `call-${calls}`, name, arguments: {}, signal, agent,
      }, result);
    },
    /** 一次 PTC 程序内部的子调用（带 parent）。 */
    nestedCall(agent, name = 'read', result = { isError: false, content: [] }) {
      calls += 1;
      return ctx.emit('tools/result', {
        callId: `sub-${calls}`, rootCallId: 'call-parent', parent: Symbol('parent'), name, arguments: {}, signal, agent,
      }, result);
    },
    /**
     * 一步开始前；返回这一步真正会进入的决策。
     * @param {object} agent - 这一步的 agent。
     * @param {object[]} messages - 这一步收件箱里的消息。
     * @param {number} stepNumber - 这一步在回合内的序号；1 表示新回合。
     */
    step(agent, messages = [], stepNumber = 2) {
      return ctx.waterfall('agent/pre-step', {
        agent, messages, turn: 1, step: stepNumber, signal,
      }, async () => ({ kind: 'enter', messages }));
    },
    /**
     * 一条落定的助手消息（用户看得到的那条）。
     * @param {object} session - 这条消息落在哪个会话。
     * @param {object[]} content - 消息的内容块。
     */
    assistantMessage(session, content) {
      seq += 1;
      return ctx.emit('session/event', session, {
        type: 'assistant/message',
        seq,
        time: Date.now(),
        data: { turn: 1, step: 2, message: { role: 'assistant', content }, stream: [] },
      });
    },
    /**
     * 一次没有落成用户可见消息的模型尝试（失败、重试、取消）。
     * @param {object} session - 这次尝试属于哪个会话。
     */
    assistantAttempt(session) {
      seq += 1;
      return ctx.emit('session/event', session, {
        type: 'assistant/attempt',
        seq,
        time: Date.now(),
        data: { turn: 1, step: 2, stream: [] },
      });
    },
  };
}

/** 一个顶层会话的假 agent。 */
function mainAgent(id = 'session-main') {
  return { id: 'main', session: { header: { id } } };
}

/** 一个子代理会话的假 agent。 */
function childAgent() {
  return { id: 'child', session: { header: { origin: 'subagent', id: 'session-child' } } };
}

/** 从一步的决策里取出催办消息。 */
function noticeOf(decision) {
  return decision.kind === 'enter' ? decision.messages.find(message => message.source.kind === 'notify-user-nudge') : undefined;
}

await test('导出的行身份与包内 cordis.patch.yml 那条装配行同名', () => {
  assert.equal(plugin.name, 'dsh-notify-user');
  assert.deepEqual(plugin.inject, ['tools', 'agents']);
});

await test('配置形状：阈值默认 10 / 0 合法 / 越界抛错，折叠默认开，只报摘要默认关，正文默认收起，时间默认关，位置默认边界，主动汇报默认开', () => {
  assert.equal(new plugin.Config({}).nudgeAfter.get(), 10);
  assert.equal(new plugin.Config({ nudgeAfter: 0 }).nudgeAfter.get(), 0);
  assert.equal(new plugin.Config({ nudgeAfter: 12 }).nudgeAfter.get(), 12);
  assert.throws(() => new plugin.Config({ nudgeAfter: -1 }), /nudgeAfter/);
  assert.throws(() => new plugin.Config({ nudgeAfter: 101 }), /nudgeAfter/);
  assert.equal(new plugin.Config({}).resetOnProse.get(), true);
  assert.equal(new plugin.Config({ resetOnProse: false }).resetOnProse.get(), false);
  assert.equal(new plugin.Config({}).collapsible.get(), true);
  assert.equal(new plugin.Config({ collapsible: false }).collapsible.get(), false);
  assert.equal(new plugin.Config({}).summaryOnly.get(), false);
  assert.equal(new plugin.Config({ summaryOnly: true }).summaryOnly.get(), true);
  assert.equal(new plugin.Config({}).bodyExpandedByDefault.get(), false);
  assert.equal(new plugin.Config({ bodyExpandedByDefault: true }).bodyExpandedByDefault.get(), true);
  assert.equal(new plugin.Config({}).showTime.get(), false);
  assert.equal(new plugin.Config({ showTime: true }).showTime.get(), true);
  assert.equal(new plugin.Config({}).cardPlacement.get(), 'boundary');
  assert.equal(new plugin.Config({ cardPlacement: 'inline' }).cardPlacement.get(), 'inline');
  assert.throws(() => new plugin.Config({ cardPlacement: 'nope' }), /cardPlacement/);
  assert.equal(new plugin.Config({}).defaultEnabled.get(), true);
  assert.equal(new plugin.Config({ defaultEnabled: false }).defaultEnabled.get(), false);
  assert.deepEqual(new plugin.Config({}).sessionOverrides.get(), {});
  assert.deepEqual(new plugin.Config({ sessionOverrides: { 'session-main': false } }).sessionOverrides.get(), { 'session-main': false });
  assert.throws(() => new plugin.Config({ sessionOverrides: { 'session-main': 'no' } }), /sessionOverrides/);
});

const first = harness(8);

await test('工具注册得上，名字与两个参数字段齐全', () => {
  assert.ok(first.tool !== undefined, '工具没注册上');
  assert.equal(first.tool.name, 'notify_user');
  assert.equal(first.tool.parameters.properties.title.type, 'string');
  assert.equal(first.tool.parameters.properties.message.type, 'string');
  assert.deepEqual(first.tool.parameters.required, ['message']);
  assert.equal(first.tool.isConcurrencySafe({ message: 'M' }), true);
});

await test('散文一直清零时不催办，仍可主动汇报', async () => {
  const h = harness(3);
  const agent = mainAgent();
  for (let index = 0; index < 5; index += 1) {
    await h.rootCall(agent);
    h.assistantMessage(agent.session, [{ type: 'text', text: 'progress' }]);
  }
  assert.equal(noticeOf(await h.step(agent)), undefined);
  assert.equal((await h.admitted(agent)).includes('notify_user'), true);
});

await test('关掉的会话到阈值也不放行工具', async () => {
  const config = new plugin.Config({ nudgeAfter: 3, sessionOverrides: { 'session-main': false } });
  const h = harness(3, {}, config);
  const agent = mainAgent();
  for (let index = 0; index < 5; index += 1) await h.rootCall(agent);
  assert.equal((await h.admitted(agent)).includes('notify_user'), false);
});

await test('只报摘要：工具参数只剩标题，描述只要求一行', () => {
  const h = harness(10, { summaryOnly: true });
  assert.deepEqual(h.tool.parameters.required, ['title']);
  assert.equal(h.tool.parameters.properties.message, undefined);
  assert.match(h.tool.description, /one-line progress update/);
  assert.match(h.tool.description, /Write only the title/);
});

await test('只报摘要：催办只要一行标题', async () => {
  const agent = mainAgent();
  const h = harness(2, { summaryOnly: true });
  for (let index = 0; index < 2; index += 1) await h.rootCall(agent);
  const notice = noticeOf(await h.step(agent));
  assert.ok(notice !== undefined);
  assert.match(notice.content[0].text, /one-line title/);
  assert.doesNotMatch(notice.content[0].text, /structured, chat-style message/);
});

await test('只报摘要开关合并进来后重注册工具，无关路径不动', () => {
  let summaryOnly = false;
  const live = {
    nudgeAfter: { get: () => 10 },
    resetOnProse: { get: () => true },
    summaryOnly: { get: () => summaryOnly },
    bodyExpandedByDefault: { get: () => false },
    showTime: { get: () => false },
    cardPlacement: { get: () => 'boundary' },
    defaultEnabled: { get: () => true },
    sessionOverrides: { get: () => ({}) },
  };
  const h = harness(10, {}, live);
  const before = h.ctx.tools.get('notify_user');
  assert.deepEqual(before.parameters.required, ['message']);
  summaryOnly = true;
  h.ctx.emit('loader/volatile-update', [['summaryOnly']]);
  const after = h.ctx.tools.get('notify_user');
  assert.notEqual(after, before);
  assert.deepEqual(after.parameters.required, ['title']);
  assert.equal(after.parameters.properties.message, undefined);
  assert.match(after.description, /one-line progress update/);
  h.ctx.emit('loader/volatile-update', [['nudgeAfter']]);
  assert.equal(h.ctx.tools.get('notify_user'), after);
});

await test('执行返回 ok，render 与 presentationMeta 对得上', async () => {
  const value = await first.tool.execute({ title: 'T', message: 'M' }, { signal: new AbortController().signal });
  assert.deepEqual(value, { ok: true });
  assert.deepEqual(first.tool.output.render({ title: 'T', message: 'M' }, value), [{ type: 'text', text: 'Update shown in the conversation.' }]);
  assert.deepEqual(first.tool.output.presentationMeta({ title: 'T', message: 'M' }, value), { title: 'T', message: 'M' });
  assert.deepEqual(first.tool.output.presentationMeta({ message: 'M' }, value), { message: 'M' });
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

await test('满 8 次根调用后，下一步注入一条 notice', async () => {
  const agent = mainAgent();
  const h = harness(8);
  for (let index = 0; index < 7; index += 1) {
    await h.rootCall(agent);
    assert.equal(noticeOf(await h.step(agent)), undefined, `第 ${index + 1} 次调用后不该催`);
  }
  await h.rootCall(agent);
  const notice = noticeOf(await h.step(agent));
  assert.ok(notice !== undefined, '第 8 次调用后应当催');
  assert.equal(notice.source.kind, 'notify-user-nudge');
  assert.equal(notice.source.form, 'notice');
  assert.match(notice.content[0].text, /8 tool calls without a notify_user update/);
  assert.match(notice.source.summary, /8 tool calls/);
});

await test('汇报过就重新计数', async () => {
  const agent = mainAgent();
  const h = harness(8);
  for (let index = 0; index < 8; index += 1) await h.rootCall(agent);
  await h.rootCall(agent, 'notify_user');
  assert.equal(noticeOf(await h.step(agent)), undefined, '汇报后不该立刻催');
  for (let index = 0; index < 7; index += 1) await h.rootCall(agent);
  assert.equal(noticeOf(await h.step(agent)), undefined, '7 次还不够');
  await h.rootCall(agent);
  assert.ok(noticeOf(await h.step(agent)) !== undefined, '再满 8 次应当催');
});

await test('PTC 子调用不计入阈值', async () => {
  const agent = mainAgent();
  const h = harness(8);
  for (let index = 0; index < 20; index += 1) await h.nestedCall(agent);
  assert.equal(noticeOf(await h.step(agent)), undefined, '子调用不该计数');
  for (let index = 0; index < 8; index += 1) await h.rootCall(agent);
  assert.ok(noticeOf(await h.step(agent)) !== undefined, '根调用满 8 次应当催');
});

await test('PTC 程序里的 notify_user 也能清零', async () => {
  const agent = mainAgent();
  const h = harness(8);
  for (let index = 0; index < 8; index += 1) await h.rootCall(agent);
  await h.nestedCall(agent, 'notify_user');
  assert.equal(noticeOf(await h.step(agent)), undefined, '嵌套汇报后不该催');
});

await test('散文回复清零：落定一条带正文的助手消息后不催', async () => {
  const agent = mainAgent();
  const h = harness(8);
  for (let index = 0; index < 8; index += 1) await h.rootCall(agent);
  await h.assistantMessage(agent.session, [{ type: 'text', text: '正在读这几个文件。' }]);
  assert.equal(noticeOf(await h.step(agent)), undefined, '写了正文就不该催');
  for (let index = 0; index < 7; index += 1) await h.rootCall(agent);
  assert.equal(noticeOf(await h.step(agent)), undefined, '清零后 7 次还不够');
  await h.rootCall(agent);
  assert.ok(noticeOf(await h.step(agent)) !== undefined, '再满 8 次应当催');
});

await test('只有思考块不算散文', async () => {
  const agent = mainAgent();
  const h = harness(8);
  for (let index = 0; index < 8; index += 1) await h.rootCall(agent);
  await h.assistantMessage(agent.session, [{ type: 'reasoning', text: '先看看目录结构。' }]);
  assert.ok(noticeOf(await h.step(agent)) !== undefined, '思考不算汇报，仍应催');
});

await test('失败尝试（assistant/attempt）不清零', async () => {
  const agent = mainAgent();
  const h = harness(8);
  for (let index = 0; index < 8; index += 1) await h.rootCall(agent);
  await h.assistantAttempt(agent.session);
  assert.ok(noticeOf(await h.step(agent)) !== undefined, '失败尝试没有上屏，仍应催');
});

await test('散文开关关掉时助手消息不清零', async () => {
  const agent = mainAgent();
  const h = harness(8, { resetOnProse: false });
  for (let index = 0; index < 8; index += 1) await h.rootCall(agent);
  await h.assistantMessage(agent.session, [{ type: 'text', text: '正在读这几个文件。' }]);
  assert.ok(noticeOf(await h.step(agent)) !== undefined, '关掉后只有 notify_user 清零');
});

await test('阈值 0 关闭催办', async () => {
  const agent = mainAgent();
  const h = harness(0);
  for (let index = 0; index < 20; index += 1) await h.rootCall(agent);
  assert.equal(noticeOf(await h.step(agent)), undefined);
});

await test('用户插话清零', async () => {
  const agent = mainAgent();
  const h = harness(8);
  for (let index = 0; index < 8; index += 1) await h.rootCall(agent);
  const user = { role: 'user', content: [{ type: 'text', text: 'hi' }], source: { kind: 'user' } };
  assert.equal(noticeOf(await h.step(agent, [user])), undefined);
  for (let index = 0; index < 7; index += 1) await h.rootCall(agent);
  assert.equal(noticeOf(await h.step(agent)), undefined, '清零后 7 次还不够');
});

await test('新回合第一步清零：定时提醒触发的回合不催', async () => {
  const agent = mainAgent();
  const h = harness(8);
  for (let index = 0; index < 8; index += 1) await h.rootCall(agent);
  const reminder = { role: 'user', content: [{ type: 'text', text: 'reminder' }], source: { kind: 'schedule' } };
  assert.equal(noticeOf(await h.step(agent, [reminder], 1)), undefined, '新回合第一步不该催');
  for (let index = 0; index < 7; index += 1) await h.rootCall(agent);
  assert.equal(noticeOf(await h.step(agent)), undefined, '清零后 7 次还不够');
  await h.rootCall(agent);
  assert.ok(noticeOf(await h.step(agent)) !== undefined, '再满 8 次应当催');
});

await test('回合中途的上下文注入不清零', async () => {
  const agent = mainAgent();
  const h = harness(8);
  for (let index = 0; index < 8; index += 1) await h.rootCall(agent);
  const context = { role: 'user', content: [{ type: 'text', text: 'time' }], source: { kind: 'time-context', form: 'snapshot' } };
  assert.ok(noticeOf(await h.step(agent, [context])) !== undefined, '上下文注入不该清零');
});

await test('子代理不计数、不注入', async () => {
  const agent = childAgent();
  const h = harness(8);
  for (let index = 0; index < 20; index += 1) await h.rootCall(agent);
  assert.equal(noticeOf(await h.step(agent)), undefined);
});

await test('关掉的会话不催，开着的会话照常催', async () => {
  const off = mainAgent();
  const on = mainAgent('session-other');
  const h = harness(2, { sessionOverrides: { 'session-main': false } });
  for (let index = 0; index < 5; index += 1) await h.rootCall(off);
  assert.equal(noticeOf(await h.step(off)), undefined, '关掉的会话不该催');
  for (let index = 0; index < 2; index += 1) await h.rootCall(on);
  assert.ok(noticeOf(await h.step(on)) !== undefined, '开着的会话照常催');
});

await test('默认关掉时新会话不催，显式打开的会话照常催', async () => {
  const fresh = mainAgent();
  const optedIn = mainAgent('session-other');
  const h = harness(2, { defaultEnabled: false, sessionOverrides: { 'session-other': true } });
  for (let index = 0; index < 5; index += 1) await h.rootCall(fresh);
  assert.equal(noticeOf(await h.step(fresh)), undefined, '默认关掉时不催');
  for (let index = 0; index < 2; index += 1) await h.rootCall(optedIn);
  assert.ok(noticeOf(await h.step(optedIn)) !== undefined, '显式打开的会话照常催');
});

await test('开关现读：会话中途打开后下一步就催', async () => {
  let enabled = false;
  const live = {
    nudgeAfter: { get: () => 2 },
    resetOnProse: { get: () => true },
    collapsible: { get: () => true },
    summaryOnly: { get: () => false },
    bodyExpandedByDefault: { get: () => true },
    showTime: { get: () => false },
    cardPlacement: { get: () => 'boundary' },
    defaultEnabled: { get: () => enabled },
    sessionOverrides: { get: () => ({}) },
  };
  const agent = mainAgent();
  const h = harness(2, {}, live);
  for (let index = 0; index < 5; index += 1) await h.rootCall(agent);
  assert.equal(noticeOf(await h.step(agent)), undefined, '关着的时候不催');
  enabled = true;
  for (let index = 0; index < 2; index += 1) await h.rootCall(agent);
  assert.ok(noticeOf(await h.step(agent)) !== undefined, '打开后按新的计数催');
});

await test('开着的会话立即提供工具，关掉的会话和子代理始终没有', async () => {
  const off = mainAgent();
  const on = mainAgent('session-other');
  const h = harness(3, { sessionOverrides: { 'session-main': false } });
  const modelSelection = { provider: 'test', model: 'test' };
  assert.equal((await h.admitted(off, modelSelection)).includes('notify_user'), false, '关掉的会话不该有这个工具');
  assert.equal((await h.admitted(on, modelSelection)).includes('notify_user'), true, '开着的会话立即可用');
  assert.equal((await h.admitted(childAgent(), modelSelection)).includes('notify_user'), false, '子代理没有此工具');
  for (let index = 0; index < 3; index += 1) await h.rootCall(off);
  assert.equal((await h.admitted(off, modelSelection)).includes('notify_user'), false, '关掉的会话到阈值也没有');
});

await test('重载时同步已有 agent，配置变化立即更新工具可见性', async () => {
  let enabled = true;
  let overrides = {};
  const config = {
    nudgeAfter: { get: () => 3 }, resetOnProse: { get: () => true },
    summaryOnly: { get: () => false }, defaultEnabled: { get: () => enabled },
    sessionOverrides: { get: () => overrides },
  };
  const agent = mainAgent();
  const child = childAgent();
  const h = harness(3, {}, config, [agent, child]);
  assert.equal(h.ctx.tools.getAll(agent).some(tool => tool.name === 'notify_user'), true);
  assert.equal(h.ctx.tools.getAll(child).some(tool => tool.name === 'notify_user'), false);
  enabled = false;
  h.ctx.emit('loader/volatile-update', [['defaultEnabled']]);
  assert.equal(h.ctx.tools.getAll(agent).some(tool => tool.name === 'notify_user'), false);
  overrides = { 'session-main': true };
  h.ctx.emit('loader/volatile-update', [['sessionOverrides', 'session-main']]);
  assert.equal(h.ctx.tools.getAll(agent).some(tool => tool.name === 'notify_user'), true);
  assert.equal(h.ctx.tools.getAll(child).some(tool => tool.name === 'notify_user'), false);
});

await test('下游拒绝这一步时不追加消息，也不吞掉这次催办', async () => {
  const agent = mainAgent();
  const h = harness(8);
  for (let index = 0; index < 8; index += 1) await h.rootCall(agent);
  const decision = await h.ctx.waterfall('agent/pre-step', {
    agent, messages: [], turn: 1, step: 1, signal: new AbortController().signal,
  }, async () => ({ kind: 'reject' }));
  assert.equal(decision.kind, 'reject');
  assert.ok(noticeOf(await h.step(agent)) !== undefined, '拒绝后下一次进入应当仍能催');
});

await test('派发前被取消的调用不计数（tools/result 口径）', async () => {
  const agent = mainAgent();
  const h = harness(2);
  const aborted = {
    isError: true,
    error: { message: 'aborted before dispatch', info: { code: 'ABORTED_BEFORE_DISPATCH' } },
    content: [],
  };
  await h.rootCall(agent, 'read', aborted);
  await h.rootCall(agent, 'read', aborted);
  await h.rootCall(agent, 'read');
  assert.equal(noticeOf(await h.step(agent)), undefined, '两次取消 + 一次真实调用，还差一次才到阈值');
  await h.rootCall(agent, 'read');
  assert.ok(noticeOf(await h.step(agent)) !== undefined, '第二次真实调用到阈值，应当催');
});

await test('阈值 0 时新会话仍能使用主动汇报工具', async () => {
  const h = harness(0);
  const agent = mainAgent();
  assert.ok((await h.admitted(agent)).includes('notify_user'));
  assert.equal(noticeOf(await h.step(agent)), undefined);
});

for (const call of ['rootCall', 'nestedCall']) {
  await test(`${call} 的汇报失败保留计数，重试成功清零`, async () => {
    const agent = mainAgent();
    const h = harness(2);
    const failure = { isError: true, error: { message: 'invalid arguments' }, content: [] };
    await h.rootCall(agent);
    if (call === 'nestedCall') await h.rootCall(agent);
    await h[call](agent, 'notify_user', failure);
    assert.match(noticeOf(await h.step(agent))?.source.summary, /2 tool calls/);
    await h.rootCall(agent);
    await h.rootCall(agent);
    await h[call](agent, 'notify_user');
    assert.equal(noticeOf(await h.step(agent)), undefined);
  });
}

console.log(`${passed}/${total} passed`);
