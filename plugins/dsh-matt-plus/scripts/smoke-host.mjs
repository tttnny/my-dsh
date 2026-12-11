import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Context } from '@deepseek-ai/cordis';
import { parseEntryYaml } from '@deepseek-ai/cordis-plugin-include';
import SystemPrompt from '@deepseek-ai/dsh-system-prompt';
import ToolRuntime from '@deepseek-ai/dsh-tools';
import { NativeToolRegistry } from '@deepseek-ai/dsh-tools/pipeline';
import { ArraySessionData, SessionDataService } from '@deepseek-ai/dsh-session-data';
import { SessionProjectionRegistry } from '@deepseek-ai/dsh-session-projection';
import SkillRegistry from '@deepseek-ai/dsh-skill';
import { createScope, scopeTarget } from '@deepseek-ai/dsh-scope';

import * as plugin from '../lib/index.js';
import { GATE_KEY, TOOL_NAME, importBlockStart } from '../src/form-model.js';
import { SKILL_PROVIDER_NAME } from '../src/skill-provider.js';

const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
const pkgName = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).name;

let passed = 0;
let total = 0;
function test(name, fn) {
  total++;
  return fn().then(
    () => { console.log(`  ✓ [PASS] ${name}`); passed++; },
    (err) => { console.error(`  ✗ [FAIL] ${name}: ${err.message}`); throw err; },
  );
}

class SmokeSessionDataService extends SessionDataService {
  async createData(header) {
    return new ArraySessionData({ header, events: [], inheritedEventCount: 0 }, this);
  }

  async open() {
    throw new Error('The smoke fixture has no persisted sessions');
  }
}

function host(options = {}) {
  const ctx = new Context();
  new SystemPrompt(ctx, {});
  new ToolRuntime(ctx);
  ctx.tools.setRoot(new NativeToolRegistry('smoke-host'));
  new SmokeSessionDataService(ctx);
  if (options.projections !== false) new SessionProjectionRegistry(ctx);
  if (options.skills !== false) new SkillRegistry(ctx);
  return ctx;
}

function configRefs(overrides = {}) {
  const state = { ...overrides };
  return {
    state,
    refs: {
      grillingEnhanced: { get: () => state.grillingEnhanced },
      formTool: { get: () => state.formTool },
      grillingSkill: { get: () => state.grillingSkill },
    },
    set(key, value) {
      state[key] = value;
    },
  };
}

async function assemble(config, options) {
  const ctx = host(options);
  const refs = typeof config === 'object' && config !== null && 'refs' in config ? config.refs : config;
  await plugin.apply(ctx, refs);
  return { ctx, tool: ctx.tools.get('grilling_form'), config };
}

function gateState(session) {
  const entry = session.getState(GATE_KEY);
  assert.equal(entry?.meta.registered, true);
  assert.equal(entry.meta.error, false);
  assert.equal(entry.meta.seq, session.seq - 1);
  return entry.value;
}

async function makeSession(ctx) {
  const session = await ctx.sessionData.create('sess-1', { createdAt: 0 });
  return {
    session,
    append: (event) => session.append([{ ...event, seq: session.seq, time: session.seq }]),
  };
}

function recordRound({ append }, { callId, argsRaw, result }) {
  append({ type: 'tool/call', data: { turn: 1, step: 1, callId, name: TOOL_NAME, arguments: argsRaw } });
  append({
    type: 'tool/result',
    data: { turn: 1, step: 1, message: { toolCallId: callId, content: [{ type: 'text', text: JSON.stringify(result) }] } },
  });
}

function recordUserMessage({ append }, text) {
  append({ type: 'user/message', data: { role: 'user', content: [{ type: 'text', text }] } });
}

function recordDispatchRound({ append }, { subCallId, args, result }) {
  append({
    type: 'tool/ptc-dispatch-start',
    data: { rootCallId: 'call-run', parentCallId: 'call-run', subCallId, name: TOOL_NAME, arguments: args },
  });
  append({
    type: 'tool/ptc-dispatch',
    data: {
      rootCallId: 'call-run',
      parentCallId: 'call-run',
      subCallId,
      name: TOOL_NAME,
      arguments: args,
      isError: false,
      content: [{ type: 'text', text: JSON.stringify(result) }],
    },
  });
}

function makeExec(session) {
  const concluded = [];
  return {
    concluded,
    exec: {
      signal: new AbortController().signal,
      concludeTurn: () => { concluded.push('concludeTurn'); },
      ...(session === undefined ? {} : { agent: { session } }),
    },
  };
}

const args = (questions) => JSON.stringify({ questions });

const shape = await assemble();

await test('导出的行身份与新名字一致，宿主半边只依赖工具表', async () => {
  assert.equal(plugin.name, 'dsh-matt-plus');
  assert.deepEqual(plugin.inject, ['tools']);
  assert.equal(shape.tool.name, 'grilling_form');
});

await test('不再需要提问服务：这个上下文里根本没有 userQuestions，工具照样注册得上', async () => {
  assert.equal(shape.ctx.get('userQuestions'), undefined);
  assert.ok(shape.tool !== undefined);
});

await test('自我介绍：本轮唯一且最后的调用、发完即结束', async () => {
  const description = shape.tool.description;
  assert.match(description, /only tool call/);
  assert.match(description, /end your turn/);
});

await test('工具面是八个字段：questions / question / detail / type / options / label / description / replace', async () => {
  const parameters = shape.tool.parameters;
  assert.deepEqual(Object.keys(parameters.properties).sort(), ['questions', 'replace']);
  const question = parameters.properties.questions.items;
  assert.deepEqual(Object.keys(question.properties).sort(), ['detail', 'options', 'question', 'type']);
  assert.deepEqual(question.required, ['question'], '只有题干必填');
  assert.equal('required' in question.properties.detail, false, '题目说明不必填');
  assert.equal('required' in question.properties.type, false, '题型不必填：缺省由插件按有没有选项兜底');
  assert.deepEqual(question.properties.type.enum, ['single', 'multi', 'free']);
  assert.deepEqual(
    Object.keys(question.properties.options.items.properties).sort(),
    ['description', 'label'],
    '选项上是 label 与它的说明这两个',
  );
  assert.deepEqual(question.properties.options.items.required, ['label']);
  assert.equal('required' in question.properties.options.items.properties.description, false, '选项说明不必填');
  for (const gone of ['id', 'header', 'number', 'multi_select', 'recommended']) {
    assert.equal(gone in question.properties, false, gone);
    assert.equal(gone in question.properties.options.items.properties, false, gone);
  }
});

await test('描述只写「填什么」：默认值、兜底、校验规则都不进描述', async () => {
  const question = shape.tool.parameters.properties.questions.items;
  const texts = [
    shape.tool.description,
    shape.tool.parameters.properties.questions.description,
    shape.tool.parameters.properties.replace.description,
    question.properties.question.description,
    question.properties.type.description,
    question.properties.options.description,
    question.properties.options.items.properties.label.description,
    question.properties.detail.description,
    question.properties.options.items.properties.description.description,
    shape.tool.output.schema.properties.ok.description,
    shape.tool.output.schema.properties.message.description,
  ];
  assert.equal(texts.length, 11, '字段描述就到这十一条');
  assert.match(
    shape.tool.parameters.properties.questions.items.properties.options.description,
    /"\(Recommended\)"/,
    '推荐约定挂在 options 上',
  );
  assert.equal(question.properties.detail.description, 'Explain the background of the question.');
  assert.equal(
    question.properties.options.items.properties.description.description,
    'Explaining the tradeoff or impact.',
  );
  for (const text of texts) {
    assert.doesNotMatch(text, /default|falls back|fallback|Required for type/i, text);
  }
});

await test('输出 schema 只有 ok 与 message', async () => {
  assert.deepEqual(Object.keys(shape.tool.output.schema.properties).sort(), ['message', 'ok']);
});


await test('执行立即返回 ok: true 与那条说明，并标记本轮结束', async () => {
  const { tool } = await assemble();
  const { exec, concluded } = makeExec();
  const result = await tool.execute({ questions: [{ question: '选哪个？' }] }, exec);
  assert.equal(result.ok, true);
  assert.equal(typeof result.message, 'string');
  assert.match(result.message, /this turn has ended/);
  assert.deepEqual(concluded, ['concludeTurn'], '发完表单必须标记本轮结束');
});

await test('说明里的作答格式与块里的行形一致（题号独占一行、每项一行带记号）', async () => {
  const { tool } = await assemble();
  const { exec } = makeExec();
  const result = await tool.execute({ questions: [{ question: '选哪个？' }] }, exec);
  assert.match(result.message, /"1\."/);
  assert.match(result.message, /"- " line per chosen option or typed text/);
});

await test('render 给出模型读到的那段 JSON（message 就在里面）', async () => {
  const { tool } = await assemble();
  const { exec } = makeExec();
  const result = await tool.execute({ questions: [{ question: '？' }] }, exec);
  const blocks = tool.output.render({ questions: [] }, result);
  assert.deepEqual(blocks, [{ type: 'text', text: JSON.stringify(result) }]);
});

await test('同一个执行上下文只标记一次；两次调用各自标记各自的那一次', async () => {
  const { tool } = await assemble();
  const first = makeExec();
  const second = makeExec();
  await tool.execute({ questions: [{ question: '？' }] }, first.exec);
  await tool.execute({ questions: [{ question: '？' }] }, first.exec);
  await tool.execute({ questions: [{ question: '？' }] }, second.exec);
  assert.equal(first.concluded.length, 2);
  assert.equal(second.concluded.length, 1);
});


await test('漏写题型不再被拒：有选项按多选、没选项按自由，照常投出', async () => {
  const { tool } = await assemble();
  const { exec, concluded } = makeExec();
  const result = await tool.execute({ questions: [{ question: '？', options: [{ label: '甲' }] }, { question: '？' }] }, exec);
  assert.equal(result.ok, true);
  assert.deepEqual(concluded, ['concludeTurn']);
});

await test('老开关 multi_select、题型与选项不搭都不再是拒收项', async () => {
  const { tool } = await assemble();
  const { exec } = makeExec();
  const result = await tool.execute({
    questions: [{ question: '？', type: 'free', multi_select: false, options: [{ label: '甲' }] }],
  }, exec);
  assert.equal(result.ok, true);
});

async function notShown(questions) {
  const { tool } = await assemble();
  const { exec, concluded } = makeExec();
  const error = await tool.execute({ questions }, exec).then(
    () => assert.fail('这一轮必须被拒'),
    (reason) => reason,
  );
  assert.equal(error.name, 'ToolArgsError');
  assert.equal(error.code, 'INVALID_ARGS');
  assert.ok(Array.isArray(error.violations) && error.violations.length > 0, '违规要逐条交回');
  assert.deepEqual(concluded, [], '没投出的轮次绝不能让本轮就此结束');
  return error;
}

await test('空题干被拒（schema 只保证字段存在，不保证有内容）', async () => {
  assert.match((await notShown([{ question: '   ' }])).message, /empty question text/);
});

await test('空选项文字被拒', async () => {
  assert.match((await notShown([{ question: '？', options: [{ label: ' ' }] }])).message, /option 1 has an empty label/);
});

await test('同一题里两段只差推荐标记的文字被拒（界面看着一模一样，选的是哪一项就分不出来了）', async () => {
  const error = await notShown([{ question: '？', options: [{ label: 'A：移走；推荐' }, { label: 'A：移走（推荐）' }] }]);
  assert.match(error.message, /same label "A：移走"/);
});

await test('多条违规逐条交回去，不另写一份规则清单', async () => {
  const error = await notShown([{ question: '  ' }, { question: '？', options: [{ label: ' ' }] }]);
  assert.equal(error.violations.length, 2);
});

await test('缺题干、缺 label、questions 不是数组、题型越界都由 defineTool 的入参校验拦住', async () => {
  const { tool } = await assemble();
  const { exec } = makeExec();
  await assert.rejects(
    () => tool.execute({ questions: [{ options: [{ label: '甲' }] }] }, exec),
    /missing required property "questions\[0\]\.question"/,
  );
  await assert.rejects(
    () => tool.execute({ questions: [{ question: '？', options: [{ description: 'x' }] }] }, exec),
    /missing required property "questions\[0\]\.options\[0\]\.label"/,
  );
  await assert.rejects(() => tool.execute({ questions: 'not an array' }, exec), /"questions" must be an array/);
  await assert.rejects(
    () => tool.execute({ questions: [{ question: '？', type: 'checkbox' }] }, exec),
    /must be one of \["single","multi","free"\]/,
  );
});


await test('投影单元真的注册在投影表里：键读得出状态', async () => {
  const { ctx, tool } = await assemble();
  const world = await makeSession(ctx);
  const { exec } = makeExec(world.session);
  await tool.execute({ questions: [{ question: '？' }] }, exec);
  recordRound(world, { callId: 'call-1', argsRaw: args([{ question: '？' }]), result: { ok: true, message: 'x' } });
  const state = gateState(world.session);
  assert.equal(state.pending.callId, 'call-1');
  assert.deepEqual(state.pending.questions, ['？']);
});

await test('闸门：有一张待答的表时再调被拦下——不投出、不结束本轮，说明里带着旧表问了什么', async () => {
  const { ctx, tool } = await assemble();
  const world = await makeSession(ctx);
  const first = makeExec(world.session);
  await tool.execute({ questions: [{ question: '第一张问的？' }] }, first.exec);
  recordRound(world, { callId: 'call-1', argsRaw: args([{ question: '第一张问的？' }]), result: { ok: true, message: 'x' } });

  const second = makeExec(world.session);
  const result = await tool.execute({ questions: [{ question: '第二张问的？' }] }, second.exec);
  assert.equal(result.ok, false);
  assert.deepEqual(second.concluded, [], '拦下的这一轮不能结束本轮');
  assert.match(result.message, /still waiting for the user's answer/);
  assert.match(result.message, /It asked: 1\. 第一张问的？/);
  assert.match(result.message, /replace: true/);
  assert.doesNotMatch(result.message, /第二张问的？/);
});

await test('闸门：带 replace: true 重调就投出，旧表退场、新表接上', async () => {
  const { ctx, tool } = await assemble();
  const world = await makeSession(ctx);
  const first = makeExec(world.session);
  await tool.execute({ questions: [{ question: '第一张问的？' }] }, first.exec);
  recordRound(world, { callId: 'call-1', argsRaw: args([{ question: '第一张问的？' }]), result: { ok: true, message: 'x' } });

  const second = makeExec(world.session);
  const result = await tool.execute({ questions: [{ question: '更新的？' }], replace: true }, second.exec);
  assert.equal(result.ok, true);
  assert.deepEqual(second.concluded, ['concludeTurn']);
  recordRound(world, { callId: 'call-2', argsRaw: JSON.stringify({ questions: [{ question: '更新的？' }], replace: true }), result });
  const state = gateState(world.session);
  assert.equal(state.pending.callId, 'call-2');
});

await test('闸门：用户带着那张表的记号作答之后，下一轮照常投出', async () => {
  const { ctx, tool } = await assemble();
  const world = await makeSession(ctx);
  const first = makeExec(world.session);
  await tool.execute({ questions: [{ question: '？' }] }, first.exec);
  recordRound(world, { callId: 'call-abc123', argsRaw: args([{ question: '？' }]), result: { ok: true, message: 'x' } });
  const mark = importBlockStart('call-abc123');
  recordUserMessage(world, `${mark}\n1.\n- 甲\n【/拷问作答】`);

  const second = makeExec(world.session);
  const result = await tool.execute({ questions: [{ question: '新的？' }] }, second.exec);
  assert.equal(result.ok, true);
  assert.equal(gateState(world.session).pending, null);
});

await test('闸门（PTC）：子调用走 ptc-dispatch 事件，照样记成待答的表', async () => {
  const { ctx, tool } = await assemble();
  const world = await makeSession(ctx);
  const questions = [{ question: 'PTC 下问的？' }];
  await tool.execute({ questions }, makeExec(world.session).exec);
  recordDispatchRound(world, {
    subCallId: 'call-run:ptc:1',
    args: { questions },
    result: { ok: true, message: 'x' },
  });
  const state = gateState(world.session);
  assert.equal(state.pending.callId, 'call-run:ptc:1');
});

await test('闸门（PTC）：待答的表在，第二次投出会被拦下；用户带记号作答之后才放行', async () => {
  const { ctx, tool } = await assemble();
  const world = await makeSession(ctx);
  const questions = [{ question: 'PTC 下问的？' }];
  await tool.execute({ questions }, makeExec(world.session).exec);
  recordDispatchRound(world, { subCallId: 'call-run:ptc:1', args: { questions }, result: { ok: true, message: 'x' } });

  const blocked = await tool.execute({ questions: [{ question: '下一批？' }] }, makeExec(world.session).exec);
  assert.equal(blocked.ok, false, 'PTC 模式下闸门同样要拦');

  recordUserMessage(world, `${importBlockStart('call-run:ptc:1')}\n1.\n- 甲\n【/拷问作答】`);
  const passed = await tool.execute({ questions: [{ question: '下一批？' }] }, makeExec(world.session).exec);
  assert.equal(passed.ok, true);
  assert.equal(gateState(world.session).pending, null);
});

await test('闸门：转向消息、聊别的事、答别的表都不解闸', async () => {
  const { ctx, tool } = await assemble();
  const world = await makeSession(ctx);
  await tool.execute({ questions: [{ question: '？' }] }, makeExec(world.session).exec);
  recordRound(world, { callId: 'call-1', argsRaw: args([{ question: '？' }]), result: { ok: true, message: 'x' } });
  recordUserMessage(world, '边跑边补一句');
  recordUserMessage(world, `${importBlockStart('zzzz')}\n1.\n- 另一张表的作答\n【/拷问作答】`);

  const blocked = await tool.execute({ questions: [{ question: '新的？' }] }, makeExec(world.session).exec);
  assert.equal(blocked.ok, false, '没答这张表之前，闸门一直关着');
});

await test('闸门：只有开头那行、收尾行没来，不算这张表被答了', async () => {
  const { ctx, tool } = await assemble();
  const world = await makeSession(ctx);
  await tool.execute({ questions: [{ question: '？' }] }, makeExec(world.session).exec);
  recordRound(world, { callId: 'call-1', argsRaw: args([{ question: '？' }]), result: { ok: true, message: 'x' } });
  recordUserMessage(world, importBlockStart('call-1'));

  const blocked = await tool.execute({ questions: [{ question: '新的？' }] }, makeExec(world.session).exec);
  assert.equal(blocked.ok, false, '起止行不配对的半截块什么都没答，闸门照旧关着');
});

await test('闸门：没挂投影服务的组合里退化成不拦，工具照常注册、照常投出', async () => {
  const { ctx, tool } = await assemble(undefined, { projections: false });
  assert.equal(ctx.get('sessionProjections'), undefined);
  const { session } = await makeSession(ctx);
  const { exec, concluded } = makeExec(session);
  const result = await tool.execute({ questions: [{ question: '？' }] }, exec);
  assert.equal(result.ok, true);
  assert.deepEqual(concluded, ['concludeTurn']);
});

await test('闸门：投影服务比这个插件晚挂上也接得上（单元在服务出现的那一刻注册，句柄随后交回）', async () => {
  const { ctx, tool } = await assemble(undefined, { projections: false });
  const world = await makeSession(ctx);
  const first = await tool.execute({ questions: [{ question: '第一张问的？' }] }, makeExec(world.session).exec);
  assert.equal(first.ok, true);
  recordRound(world, { callId: 'call-1', argsRaw: args([{ question: '第一张问的？' }]), result: first });
  assert.equal(world.session.getState(GATE_KEY), undefined);

  new SessionProjectionRegistry(ctx);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(gateState(world.session).pending.callId, 'call-1');

  const blocked = await tool.execute({ questions: [{ question: '第二张问的？' }] }, makeExec(world.session).exec);
  assert.equal(blocked.ok, false);
  assert.match(blocked.message, /It asked: 1. 第一张问的？/);
});


function makeAgentScope(ctx) {
  const presetKey = {};
  const presetScope = createScope(ctx, presetKey);
  const agentKey = {};
  const agentScope = createScope(ctx, agentKey, { parent: presetKey });
  return { agent: { ctx: agentScope.ctx }, agentKey, presetScope };
}

async function announceAgent(ctx, agent, agentKey) {
  await ctx.serial(scopeTarget(agent, agentKey), 'agent/created', { agent });
}

function fakeProvider(name, rank) {
  const names = ['grilling', 'implement-spec', 'code-review', 'retro'];
  const invocation = { modelInvocable: true, userInvocable: true };
  return {
    name,
    list: async () => names.map((skill) => ({
      name: skill,
      description: name + ' ' + skill,
      invocation,
      source: 'project-agents',
      provider: name,
      rank,
      locator: skill,
    })),
    get: async (candidate) => ({
      name: candidate.name,
      description: name + ' ' + candidate.name,
      invocation,
      source: 'project-agents',
      provider: name,
      content: name + ' body',
    }),
  };
}

await test('复盘：预设能在代理启动前列出随包的手动入口', async () => {
  const { ctx } = await assemble();
  const scope = {};
  createScope(ctx, scope);
  const list = await ctx.skills.list({ scope });
  assert.deepEqual(list.filter((skill) => skill.provider === SKILL_PROVIDER_NAME).map((skill) => skill.name), ['retro']);
  const retro = await ctx.skills.get('retro', { scope });
  assert.deepEqual(retro.invocation, { modelInvocable: false, userInvocable: true });
  assert.equal(retro.resourceBase.path, join(root, 'skills', 'retro'));
});

await test('技能覆盖：agent 层注册后，四个技能以随包正文出现', async () => {
  const { ctx } = await assemble();
  const { agent, agentKey } = makeAgentScope(ctx);
  await announceAgent(ctx, agent, agentKey);
  const list = await ctx.skills.list({ scope: agentKey });
  for (const name of ['grilling', 'implement-spec', 'code-review', 'retro']) {
    const summary = list.find((skill) => skill.name === name);
    assert.ok(summary, name + ' 应当在目录里');
    assert.equal(summary.provider, SKILL_PROVIDER_NAME);
    assert.equal(summary.source, 'plugin');
  }
  const grilling = await ctx.skills.get('grilling', { scope: agentKey });
  assert.match(grilling.content, /grilling_form/);
  assert.equal((await ctx.skills.get('implement-spec', { scope: agentKey })).invocation.modelInvocable, false);
  assert.equal((await ctx.skills.get('code-review', { scope: agentKey })).invocation.modelInvocable, true);
  const retro = await ctx.skills.get('retro', { scope: agentKey });
  assert.deepEqual(retro.invocation, { modelInvocable: false, userInvocable: true });
  assert.equal(retro.resourceBase.path, join(root, 'skills', 'retro'));
});

await test('技能覆盖：四个随包技能都优先于预设加载的工作区同名技能', async () => {
  const { ctx } = await assemble();
  const { agent, agentKey, presetScope } = makeAgentScope(ctx);
  presetScope.ctx.skills.registerProvider(() => fakeProvider('fake-preset', 200));
  await announceAgent(ctx, agent, agentKey);
  const list = await ctx.skills.list({ scope: agentKey });
  for (const name of ['grilling', 'implement-spec', 'code-review', 'retro']) {
    const skill = list.find((entry) => entry.name === name);
    assert.equal(skill?.provider, SKILL_PROVIDER_NAME, name);
    const loaded = await ctx.skills.get(name, { scope: agentKey });
    assert.equal(loaded?.path, join(root, 'skills', name, 'SKILL.md'), name);
  }
});

await test('技能覆盖：没挂技能服务的组合里退化成不注册，工具照常注册', async () => {
  const { ctx, tool } = await assemble(undefined, { skills: false });
  assert.equal(ctx.get('skills'), undefined);
  assert.equal(tool.name, 'grilling_form');
  const { agent, agentKey } = makeAgentScope(ctx);
  await announceAgent(ctx, agent, agentKey);
});

await test('技能覆盖：插件卸下时 provider 跟着退场，预设层那份回来', async () => {
  const ctx = host();
  const fiber = ctx.plugin(plugin);
  await fiber.await();
  const { agent, agentKey, presetScope } = makeAgentScope(ctx);
  presetScope.ctx.skills.registerProvider(() => fakeProvider('fake-preset', 200));
  await announceAgent(ctx, agent, agentKey);
  assert.equal((await ctx.skills.get('code-review', { scope: agentKey })).provider, SKILL_PROVIDER_NAME);
  assert.equal((await ctx.skills.get('retro', { scope: agentKey })).provider, SKILL_PROVIDER_NAME);
  await fiber.dispose();
  const after = await ctx.skills.list({ scope: agentKey });
  assert.equal(after.some((skill) => skill.provider === SKILL_PROVIDER_NAME), false);
  assert.equal(after.find((skill) => skill.name === 'code-review').provider, 'fake-preset');
  const retro = await ctx.skills.get('retro', { scope: agentKey });
  assert.equal(retro.provider, 'fake-preset');
  assert.equal(retro.content, 'fake-preset body');
});


await test('配置：保留缺省值以便读取旧配置，接受新的显式开关值', async () => {
  const config = plugin.Config({});
  assert.equal(config.grillingEnhanced.get(), undefined);
  assert.equal(plugin.Config({ grillingEnhanced: false }).grillingEnhanced.get(), false);
});

await test('缺省 config：工具照常注册；空 config 也一样', async () => {
  const omitted = await assemble(undefined);
  assert.equal(omitted.tool.name, 'grilling_form');
  const empty = await assemble({});
  assert.equal(empty.tool.name, 'grilling_form');
});

await test('拼错键当场抛，不静默接受一个什么都不做的配置', async () => {
  await assert.rejects(() => assemble({ carrrier: true }), /unknown config key\(s\) "carrrier"/);
  await assert.rejects(() => assemble({ carrier: true }), /unknown config key\(s\) "carrier"/);
  await assert.rejects(() => assemble('carrier'), /config must be an object/);
});

await test('配置：沿用旧配置的关闭意图，显式新值优先', async () => {
  for (const key of ['formTool', 'grillingSkill']) {
    const legacy = await assemble(plugin.Config({ [key]: false }));
    assert.equal(legacy.tool, undefined, key);
    const updated = await assemble(plugin.Config({ [key]: false, grillingEnhanced: true }));
    assert.equal(updated.tool.name, 'grilling_form', key);
  }
});

await test('配置：关掉 grilling 覆盖后回落到预设那份，其余三个随包技能照旧', async () => {
  const { ctx, tool } = await assemble(configRefs({ grillingEnhanced: false }));
  assert.equal(tool, undefined);
  const { agent, agentKey, presetScope } = makeAgentScope(ctx);
  presetScope.ctx.skills.registerProvider(() => fakeProvider('fake-preset', 200));
  await announceAgent(ctx, agent, agentKey);

  const list = await ctx.skills.list({ scope: agentKey });
  assert.equal(list.find((skill) => skill.name === 'grilling').provider, 'fake-preset');
  for (const name of ['implement-spec', 'code-review', 'retro']) {
    assert.equal(list.find((skill) => skill.name === name).provider, SKILL_PROVIDER_NAME, name);
  }
  assert.equal((await ctx.skills.get('grilling', { scope: agentKey })).provider, 'fake-preset');
});

await test('配置：拨动 grilling 增强开关，工具和技能目录一起更新', async () => {
  const config = configRefs();
  const { ctx } = await assemble(config);
  const { agent, agentKey, presetScope } = makeAgentScope(ctx);
  presetScope.ctx.skills.registerProvider(() => fakeProvider('fake-preset', 200));
  await announceAgent(ctx, agent, agentKey);

  const providerOf = async () => (await ctx.skills.list({ scope: agentKey }))
    .find((skill) => skill.name === 'grilling').provider;
  assert.equal(await providerOf(), SKILL_PROVIDER_NAME);
  assert.equal(ctx.tools.get('grilling_form').name, 'grilling_form');

  config.set('grillingEnhanced', false);
  ctx.emit('loader/volatile-update', [['grillingEnhanced']]);
  assert.equal(await providerOf(), 'fake-preset');
  assert.equal(ctx.tools.get('grilling_form'), undefined);

  config.set('grillingEnhanced', true);
  ctx.emit('loader/volatile-update', [['grillingEnhanced']]);
  assert.equal(await providerOf(), SKILL_PROVIDER_NAME);
  assert.equal(ctx.tools.get('grilling_form').name, 'grilling_form');
});

await test('包内 cordis.patch.yml 就是那条装配行：id 与宿主导出名同名、且不带 config', async () => {
  const patches = parseEntryYaml(readFileSync(join(root, 'cordis.patch.yml'), 'utf8'));
  assert.equal(patches.length, 1, '包内 cordis.patch.yml 应当只有一条 patch 条目');
  const rows = patches[0].insert ?? [];
  assert.equal(rows.length, 1, '包内 cordis.patch.yml 应当只有一条装配行');
  const [row] = rows;

  assert.equal(row.id, plugin.name);
  assert.equal(row.name, pkgName);
  assert.equal('config' in row, false, '装配行不该带 config');
});

console.log(`${passed}/${total} passed`);
