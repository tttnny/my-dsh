import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Context, Service } from '@deepseek-ai/cordis';
import Schema from '@deepseek-ai/schemastery';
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

function host(existing = []) {
  const ctx = new Context();
  new SystemPrompt(ctx, SystemPrompt.Config({}));
  new ToolRuntime(ctx);
  ctx.tools.setRoot(new NativeToolRegistry());
  class Agents extends Service {
    constructor() { super(ctx, 'agents'); this.items = existing; }
    list() { return this.items; }
  }
  new Agents();
  return ctx;
}

function harness(threshold, extra = {}, config = new plugin.Config({
  ...(threshold === undefined ? {} : { nudgeAfterPtc: threshold, nudgeAfterNative: threshold }),
  summaryOnly: false,
  defaultEnabled: true,
  ...extra,
}), existing = []) {
  const ctx = host(existing);
  const commands = [];
  ctx.provide('commands', {
    register: (definition) => {
      commands.push(definition);
      return () => {};
    },
  });
  plugin.apply(ctx, config);
  const signal = new AbortController().signal;
  let calls = 0;
  let seq = 0;
  return {
    ctx,
    signal,
    commands,
    tool: ctx.tools.get('notify_user'),
    async admitted(agent) {
      if (!ctx.agents.list().includes(agent)) {
        ctx.agents.list().push(agent);
        await ctx.serial('agent/created', { agent, source: 'startup' });
      }
      return ctx.tools.getAll(agent).map(tool => tool.name);
    },
    rootCall(agent, name = 'read', result = { isError: false, content: [] }) {
      calls += 1;
      return ctx.emit('tools/result', {
        callId: `call-${calls}`, rootCallId: `call-${calls}`, token: Symbol(), name, arguments: {}, signal, agent,
      }, result);
    },
    nestedCall(agent, name = 'read', result = { isError: false, content: [] }) {
      calls += 1;
      return ctx.emit('tools/result', {
        callId: `sub-${calls}`, rootCallId: 'call-parent', token: Symbol(), parent: { token: Symbol() }, name, arguments: {}, signal, agent,
      }, result);
    },
    step(agent, messages = [], stepNumber = 2) {
      return ctx.waterfall('agent/pre-step', {
        agent, messages, turn: 1, step: stepNumber, signal,
      }, async () => ({ kind: 'enter', messages }));
    },
    assistantMessage(session, content) {
      seq += 1;
      return ctx.emit('session/event', session, {
        type: 'assistant/message',
        seq,
        time: Date.now(),
        data: { turn: 1, step: 2, message: { role: 'assistant', content }, stream: [] },
      });
    },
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

function mainAgent(id = 'session-main') {
  return { id: 'main', session: { header: { id } } };
}

function childAgent() {
  return { id: 'child', session: { header: { origin: 'subagent', id: 'session-child' } } };
}

function commandAgent(id = 'session-main', status = 'running') {
  const appended = [];
  return {
    id: 'main',
    status,
    session: { header: { id } },
    appended,
    inbox: {
      append(target, message) { appended.push({ target, message }); },
    },
  };
}

function noticeOf(decision) {
  return decision.kind === 'enter' ? decision.messages.find(message => message.source.kind === 'notify-user-nudge') : undefined;
}

await test('导出的行身份与包内 cordis.patch.yml 那条装配行同名', () => {
  assert.equal(plugin.name, 'dsh-notify-user');
  assert.deepEqual(plugin.inject, ['tools', 'agents']);
});

await test('配置形状：两个阈值均校验范围，0 合法，旧 nudgeAfter 不再进入 schema', () => {
  for (const field of ['nudgeAfterPtc', 'nudgeAfterNative']) {
    assert.equal(new plugin.Config({})[field]?.get(), undefined);
    assert.equal(new plugin.Config({ [field]: 0 })[field].get(), 0);
    assert.throws(() => new plugin.Config({ [field]: -1 }), new RegExp(field));
    assert.throws(() => new plugin.Config({ [field]: 101 }), new RegExp(field));
  }
  const legacy = new plugin.Config({ nudgeAfter: 12 });
  assert.equal(legacy.nudgeAfterPtc.get(), undefined);
  assert.equal(legacy.nudgeAfterNative.get(), undefined);
  assert.equal(plugin.Config.dict.resetOnProse, undefined, 'resetOnProse 不再进入 schema');
  assert.doesNotThrow(() => new plugin.Config({ resetOnProse: false }), '旧 resetOnProse 配置仍能加载');
  assert.equal(new plugin.Config({}).collapsible.get(), true);
  assert.equal(new plugin.Config({ collapsible: false }).collapsible.get(), false);
  assert.equal(new plugin.Config({}).summaryOnly.get(), true);
  assert.equal(new plugin.Config({ summaryOnly: false }).summaryOnly.get(), false);
  assert.equal(new plugin.Config({}).summaryRender.get(), 'card');
  assert.equal(new plugin.Config({ summaryRender: 'prose' }).summaryRender.get(), 'prose');
  assert.equal(new plugin.Config({ summaryRender: 'card' }).summaryRender.get(), 'card');
  assert.equal(new plugin.Config({ summaryRender: 'blue' }).summaryRender.get(), 'blue');
  assert.equal(plugin.summaryRenderOf(new plugin.Config({ summaryRender: 'blue' })), 'card');
  assert.equal(plugin.summaryRenderOf(new plugin.Config({ summaryRender: 'prose' })), 'prose');
  assert.equal(plugin.summaryRenderOf(new plugin.Config({})), 'card');
  assert.throws(() => new plugin.Config({ summaryRender: 'nope' }), /summaryRender/);
  assert.equal(new plugin.Config({}).bodyExpandedByDefault.get(), true);
  assert.equal(new plugin.Config({ bodyExpandedByDefault: false }).bodyExpandedByDefault.get(), false);
  assert.equal(new plugin.Config({}).showTime.get(), false);
  assert.equal(new plugin.Config({ showTime: true }).showTime.get(), true);
  assert.equal(new plugin.Config({}).defaultEnabled.get(), false);
  assert.equal(new plugin.Config({ defaultEnabled: true }).defaultEnabled.get(), true);
  assert.deepEqual(new plugin.Config({}).sessionOverrides.get(), {});
  assert.deepEqual(new plugin.Config({ sessionOverrides: { 'session-main': false } }).sessionOverrides.get(), { 'session-main': false });
  assert.throws(() => new plugin.Config({ sessionOverrides: { 'session-main': 'no' } }), /sessionOverrides/);
});

await test('配置 schema 序列化后重水合可校验当前形状，旧 blue 保留并在读取处归一化为 card', () => {
  const wire = JSON.parse(JSON.stringify(plugin.Config.toJSON()));
  const hydrated = new Schema(wire);
  const current = {
    nudgeAfterPtc: 10,
    nudgeAfterNative: 10,
    collapsible: true,
    summaryOnly: true,
    summaryRender: 'card',
    bodyExpandedByDefault: true,
    showTime: false,
    defaultEnabled: false,
    sessionOverrides: { 'session-main': true },
  };
  const validated = hydrated(current);
  assert.equal(validated.summaryRender.get(), 'card');
  assert.equal(validated.nudgeAfterPtc.get(), 10);
  assert.deepEqual(validated.sessionOverrides.get(), { 'session-main': true });
  const legacy = hydrated({ ...current, summaryRender: 'blue' });
  assert.equal(legacy.summaryRender.get(), 'blue');
  assert.equal(plugin.summaryRenderOf(legacy), 'card');
  const legacyReset = hydrated({ ...current, resetOnProse: false });
  assert.equal(legacyReset.summaryOnly.get(), true, '旧 resetOnProse 不参与当前 schema');
  const blank = hydrated({});
  assert.equal(blank.summaryRender.get(), 'card');
  assert.throws(() => hydrated({ ...current, summaryRender: 'nope' }), /summaryRender/);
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
  const config = new plugin.Config({ nudgeAfterPtc: 3, nudgeAfterNative: 3, summaryOnly: false, defaultEnabled: true, sessionOverrides: { 'session-main': false } });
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
    nudgeAfterPtc: { get: () => undefined },
    nudgeAfterNative: { get: () => undefined },
    summaryOnly: { get: () => summaryOnly },
    bodyExpandedByDefault: { get: () => false },
    showTime: { get: () => false },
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
  h.ctx.emit('loader/volatile-update', [['nudgeAfterPtc']]);
  assert.equal(h.ctx.tools.get('notify_user'), after);
  assert.deepEqual(before.output.presentationMeta({ message: 'M' }, { ok: true }), {
    dshNotifyUser: true, format: 'structured', message: 'M',
  });
  assert.deepEqual(after.output.presentationMeta({ title: 'S' }, { ok: true }), {
    dshNotifyUser: true, format: 'summary', title: 'S', message: '',
  });
});

await test('执行返回 ok，render 与 presentationMeta 对得上', async () => {
  const value = await first.tool.execute({ title: 'T', message: 'M' }, { signal: new AbortController().signal });
  assert.deepEqual(value, { ok: true });
  assert.deepEqual(first.tool.output.render({ title: 'T', message: 'M' }, value), [{ type: 'text', text: 'Update shown in the conversation.' }]);
  assert.deepEqual(first.tool.output.presentationMeta({ title: 'T', message: 'M' }, value), { dshNotifyUser: true, format: 'structured', title: 'T', message: 'M' });
  assert.deepEqual(first.tool.output.presentationMeta({ message: 'M' }, value), { dshNotifyUser: true, format: 'structured', message: 'M' });
  assert.deepEqual(first.tool.output.presentationMeta({ title: '  T  ', message: ' M ' }, value), { dshNotifyUser: true, format: 'structured', title: 'T', message: ' M ' });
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

await test('催办文案精简：不再重复格式说明，也不声称用户没看到任何进度', async () => {
  const agent = mainAgent();
  const h = harness(2);
  for (let index = 0; index < 2; index += 1) await h.rootCall(agent);
  const notice = noticeOf(await h.step(agent));
  assert.ok(notice !== undefined);
  assert.match(notice.content[0].text, /Call notify_user now with a short progress update/);
  assert.doesNotMatch(notice.content[0].text, /the user has seen no progress/);
  assert.doesNotMatch(notice.content[0].text, /blank line between paragraphs/);
  assert.doesNotMatch(notice.content[0].text, /start each bullet point/);
  assert.doesNotMatch(notice.content[0].text, /structured, chat-style message/);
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

await test('默认阈值为 PTC 15 次、非 PTC 20 次，混合时分别计数', async () => {
  const h = harness(undefined);
  const agent = mainAgent();
  for (let index = 0; index < 14; index += 1) await h.rootCall(agent, 'run_code');
  for (let index = 0; index < 19; index += 1) await h.rootCall(agent);
  assert.equal(noticeOf(await h.step(agent)), undefined);
  await h.rootCall(agent, 'run_code');
  assert.match(noticeOf(await h.step(agent))?.source.summary, /^15 tool calls/);
  for (let index = 0; index < 19; index += 1) await h.rootCall(agent);
  assert.equal(noticeOf(await h.step(agent)), undefined);
  await h.rootCall(agent);
  assert.match(noticeOf(await h.step(agent))?.source.summary, /^20 tool calls/);
});

await test('旧 nudgeAfter 不再回退：两个新字段为空时仍按 15 / 20 计数', async () => {
  const legacy = new plugin.Config({ nudgeAfter: 2, summaryOnly: false, defaultEnabled: true });
  const h = harness(undefined, {}, legacy);
  const agent = mainAgent();
  for (let index = 0; index < 14; index += 1) await h.rootCall(agent, 'run_code');
  assert.equal(noticeOf(await h.step(agent)), undefined, '旧值 2 不应把 PTC 阈值降到 2');
  await h.rootCall(agent, 'run_code');
  assert.match(noticeOf(await h.step(agent))?.source.summary, /^15 tool calls/);
});

await test('两个阈值分别设置：显式为 0 的模式单独关闭', async () => {
  const h = harness(2, { nudgeAfterPtc: 0 });
  const agent = mainAgent();
  for (let index = 0; index < 3; index += 1) await h.rootCall(agent, 'run_code');
  await h.rootCall(agent);
  assert.equal(noticeOf(await h.step(agent)), undefined);
  await h.rootCall(agent);
  assert.match(noticeOf(await h.step(agent))?.source.summary, /^2 tool calls/);
});

await test('同一执行令牌的结果重复出现时只计一次', async () => {
  const h = harness(2);
  const agent = mainAgent();
  const exec = { callId: 'root', rootCallId: 'root', token: Symbol(), name: 'run_code', arguments: {}, signal: h.signal, agent };
  const result = { isError: false, content: [] };
  h.ctx.emit('tools/result', exec, result);
  h.ctx.emit('tools/result', { ...exec }, result);
  assert.equal(noticeOf(await h.step(agent)), undefined);
  await h.rootCall(agent, 'run_code');
  assert.match(noticeOf(await h.step(agent))?.source.summary, /^2 tool calls/);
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

await test('旧 resetOnProse:false 配置不再生效，散文仍清零', async () => {
  const agent = mainAgent();
  const h = harness(8, { resetOnProse: false });
  for (let index = 0; index < 8; index += 1) await h.rootCall(agent);
  await h.assistantMessage(agent.session, [{ type: 'text', text: '正在读这几个文件。' }]);
  assert.equal(noticeOf(await h.step(agent)), undefined, '旧开关不再阻止散文清零');
});

await test('阈值 0 关闭催办', async () => {
  const agent = mainAgent();
  const h = harness(0);
  for (let index = 0; index < 20; index += 1) await h.rootCall(agent);
  assert.equal(noticeOf(await h.step(agent)), undefined);
});

await test('用户插话不清零：回合中途的用户消息仍按累计次数催办', async () => {
  const agent = mainAgent();
  const h = harness(8);
  for (let index = 0; index < 8; index += 1) await h.rootCall(agent);
  const user = { role: 'user', content: [{ type: 'text', text: '插话' }], source: { kind: 'user' } };
  assert.match(noticeOf(await h.step(agent, [user]))?.source.summary, /8 tool calls/, '第 2 步的用户插话不该清零，满阈值仍应催');
});

await test('用户插话不打断累计：未满阈值时继续计数', async () => {
  const agent = mainAgent();
  const h = harness(8);
  for (let index = 0; index < 5; index += 1) await h.rootCall(agent);
  const user = { role: 'user', content: [{ type: 'text', text: '插话' }], source: { kind: 'user' } };
  assert.equal(noticeOf(await h.step(agent, [user])), undefined, '未满阈值不催');
  for (let index = 0; index < 2; index += 1) await h.rootCall(agent);
  assert.equal(noticeOf(await h.step(agent)), undefined, '插话不计为清零，7 次还不够');
  await h.rootCall(agent);
  assert.match(noticeOf(await h.step(agent))?.source.summary, /8 tool calls/, '第 8 次满阈值应当催');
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

await test('子代理判定统一看委派深度：origin 缺失但 delegationDepth > 0 也不计数、不提供工具', async () => {
  const depthChild = { id: 'depth-child', session: { header: { id: 'session-depth', delegationDepth: 1 } } };
  const h = harness(2);
  assert.equal((await h.admitted(depthChild)).includes('notify_user'), false);
  for (let index = 0; index < 5; index += 1) await h.rootCall(depthChild);
  assert.equal(noticeOf(await h.step(depthChild)), undefined);
});

await test('origin 为 side 的普通会话仍提供工具和催办', async () => {
  const side = { id: 'side', session: { header: { id: 'session-side', origin: 'side' } } };
  const h = harness(2);
  assert.equal((await h.admitted(side)).includes('notify_user'), true);
  for (let index = 0; index < 2; index += 1) await h.rootCall(side);
  assert.match(noticeOf(await h.step(side))?.source.summary, /2 tool calls/);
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
    nudgeAfterPtc: { get: () => 2 },
    nudgeAfterNative: { get: () => 2 },
    collapsible: { get: () => true },
    summaryOnly: { get: () => false },
    bodyExpandedByDefault: { get: () => true },
    showTime: { get: () => false },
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
    nudgeAfterPtc: { get: () => 3 }, nudgeAfterNative: { get: () => 3 },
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

await test('/nudge 命令已注册：运行中的开启会话追加手动 notice 并清零计数', async () => {
  assert.equal(plugin.inject.includes('commands'), false, 'commands 保持可选注入');
  const h = harness(2);
  await Promise.resolve();
  const command = h.commands.find(item => item.name === 'nudge');
  assert.ok(command !== undefined, '/nudge 没注册');
  assert.equal(typeof command.handler, 'function');
  assert.equal(typeof command.description, 'string');
  const agent = commandAgent();
  for (let index = 0; index < 2; index += 1) await h.rootCall(agent);
  const result = command.handler({ agent });
  assert.equal(result.kind, 'success');
  assert.equal(agent.appended.length, 1);
  assert.equal(agent.appended[0].target, 'next-step');
  const notice = agent.appended[0].message;
  assert.equal(notice.source.kind, 'notify-user-nudge');
  assert.equal(notice.source.form, 'notice');
  assert.equal(notice.source.manual, true);
  assert.equal(notice.source.count, undefined);
  assert.match(notice.content[0].text, /The user asked for a progress update/);
  assert.equal(noticeOf(await h.step(agent)), undefined, '手动催报后计数清零，不重复自动催');
});

await test('/nudge 在关闭会话、子代理、空闲回合时不注入', async () => {
  const off = harness(2, { sessionOverrides: { 'session-main': false } });
  await Promise.resolve();
  const offAgent = commandAgent();
  const offResult = off.commands.find(item => item.name === 'nudge').handler({ agent: offAgent });
  assert.equal(offResult.kind, 'error');
  assert.match(offResult.text, /off/);
  assert.equal(offAgent.appended.length, 0);

  const h = harness(2);
  await Promise.resolve();
  const command = h.commands.find(item => item.name === 'nudge');
  const child = commandAgent('session-child');
  child.session.header.origin = 'subagent';
  const childResult = command.handler({ agent: child });
  assert.equal(childResult.kind, 'error');
  assert.equal(child.appended.length, 0);

  const idle = commandAgent('session-idle', 'idle');
  const idleResult = command.handler({ agent: idle });
  assert.equal(idleResult.kind, 'error');
  assert.match(idleResult.text, /No turn/);
  assert.equal(idle.appended.length, 0);
});

await test('/nudge 在只报摘要模式下只要一行标题', async () => {
  const h = harness(2, { summaryOnly: true });
  await Promise.resolve();
  const command = h.commands.find(item => item.name === 'nudge');
  const agent = commandAgent();
  const result = command.handler({ agent });
  assert.equal(result.kind, 'success');
  assert.match(agent.appended[0].message.content[0].text, /one-line title/);
  assert.doesNotMatch(agent.appended[0].message.content[0].text, /short progress update/);
});

console.log(`${passed}/${total} passed`);
