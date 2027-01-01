import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  defaultPstackRoles, normalizePstackRoles, PSTACK_ROLE_IDS, readSeat, seatRoute,
} from '../src/pstack/roles.ts';
import { resolveSessionChoice, SESSION_CHOICES } from '../src/enablement.ts';
import { readConfigState } from '../src/server/config.ts';
import { PstackRuntime } from '../src/pstack/runtime.ts';
import { DispatchCardStore, pstackPageState } from '../src/client/settings/store.ts';

let passed = 0;
async function test(label, fn) {
  await fn();
  passed += 1;
  console.log(`  ok   ${label}`);
}

function refs(overrides = { root: 'pstack' }, roles = defaultPstackRoles()) {
  const value = {
    enabled: true, takeoverMode: 'judge', forceRoute: true, sessionOverrides: overrides,
    logEnabled: false, logDetails: false, endpointUrl: '', judgeModel: '',
    fixedRoute: { provider: '', model: '', effort: '' }, rows: [], pstackRoles: roles,
  };
  const ref = (key) => ({ get: () => value[key] });
  return {
    value,
    refs: {
      enabled: ref('enabled'), takeoverMode: ref('takeoverMode'), forceRoute: ref('forceRoute'),
      sessionOverrides: ref('sessionOverrides'), logEnabled: ref('logEnabled'), logDetails: ref('logDetails'),
      endpointUrl: ref('endpointUrl'), judgeModel: ref('judgeModel'), fixedRoute: ref('fixedRoute'),
      rows: ref('rows'), pstackRoles: ref('pstackRoles'),
    },
  };
}

function fakeAgent(id, ctx, header = {}) {
  const sections = [];
  const tools = [];
  const restrictions = [];
  const providers = [];
  const events = [];
  let disposed = 0;
  const disposer = () => { disposed += 1; };
  const agent = {
    id,
    session: {
      header: { id, ...header },
      append: (type, data) => events.push({ type, data }),
      ownEvents: () => events,
    },
    model: { current: () => ({ provider: 'parent', model: 'parent-model', reasoningEffort: 'low' }) },
    ctx: (() => {
      const systemPrompt = { section: (definition) => { sections.push(definition); return disposer; } };
      const skills = { registerProvider: (create) => { providers.push(create); return disposer; } };
      const toolService = {
        register: (definition) => { tools.push(definition); return disposer; },
        restrict: (filter) => { restrictions.push(filter); return disposer; },
      };
      return {
        systemPrompt, skills, tools: toolService,
        get: name => name === 'systemPrompt' ? systemPrompt
          : name === 'skills' ? skills : name === 'tools' ? toolService : undefined,
      };
    })(),
  };
  return { agent, sections, tools, restrictions, providers, events, disposed: () => disposed };
}

function makeHarness(roles = defaultPstackRoles()) {
  const { value, refs: config } = refs({ root: 'pstack' }, roles);
  const sessions = new Map();
  const agents = new Map();
  const starts = [];
  let models = [{ id: 'm1' }, { id: 'm2' }];
  let resolveFails = false;
  const llm = {
    listModels: async () => models,
    resolveCallConfig: async () => {
      if (resolveFails) throw new Error('route rejected');
      return {};
    },
  };
  const ctx = {
    sessions: { get: id => sessions.get(id) },
    agents: { get: id => agents.get(id), list: () => [...agents.values()] },
    get: name => name === 'llm' ? llm : name === 'agents' ? ctx.agents : name === 'subagents' ? ctx.subagents : undefined,
    subagents: {
      getProvider: name => name === 'spawn' ? { capabilities: { agentOptions: true, depthLimit: true } } : undefined,
      resolveMaxDepth: () => 2,
      startActivation: async (spec) => { starts.push(spec); return { name: 'agent-1' }; },
      resolveName: async (_agent, name) => name,
      interrupt: () => {},
    },
  };
  return {
    value, config, ctx, sessions, agents, starts,
    setModels: next => { models = next; },
    setResolveFails: next => { resolveFails = next; },
  };
}

await test('角色目录固定为 9 个，默认全部 inherit-parent', () => {
  assert.equal(PSTACK_ROLE_IDS.length, 9);
  const roles = defaultPstackRoles();
  assert.deepEqual(Object.keys(roles).sort(), [...PSTACK_ROLE_IDS].sort());
  for (const id of PSTACK_ROLE_IDS) {
    assert.deepEqual(roles[id], [{ inherit: true, provider: '', model: '', effort: '' }]);
  }
  assert.deepEqual(normalizePstackRoles({ 'bug-fix': [] }), roles);
  assert.equal(normalizePstackRoles({ 'bug-fix': [{ provider: 'p', model: 'm', effort: 'high' }] })['bug-fix'][0].inherit, false);
  assert.equal(seatRoute(readSeat({ inherit: false, provider: 'p', model: 'm', effort: 'high' })).provider, 'p');
});

await test('随包 PStack 技能保持手动触发并移除 setup-pstack', () => {
  const root = fileURLToPath(new URL('../skills/pstack/', import.meta.url));
  const meta = JSON.parse(readFileSync(fileURLToPath(new URL('../UPSTREAM.json', import.meta.url)), 'utf8'));
  const dirs = readdirSync(root, { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name);
  const skills = dirs.filter(name => existsSync(join(root, name, 'SKILL.md')));
  assert.equal(skills.length, 59);
  assert.equal(skills.length, meta.adaptedSkills);
  assert.equal(dirs.includes('setup-pstack'), false);
  assert.deepEqual(meta.removedSkills, ['setup-pstack']);
  for (const name of skills) {
    const content = readFileSync(join(root, name, 'SKILL.md'), 'utf8');
    assert.ok(content.includes('disable-model-invocation: true'), `${name} 需要手动触发`);
    assert.equal(content.includes('pstack-models.md'), false, `${name} 不应引用旧角色模型文件`);
  }
  const help = readFileSync(join(root, 'poteto-help', 'SKILL.md'), 'utf8');
  assert.equal(help.includes('not a new-conversation default'), false, 'poteto-help 不应否认 PStack 可作为新会话默认模式');
  assert.ok(help.includes('new-conversation default'), 'poteto-help 应说明 PStack 可作为新会话默认模式');
});

await test('PStack 是第四种互斥会话选择，并可作为新会话默认项', () => {
  assert.deepEqual(SESSION_CHOICES, ['off', 'judge', 'fixed', 'pstack']);
  assert.equal(resolveSessionChoice({ overrides: { s: 'pstack' }, enabled: true, mode: 'judge', forceRoute: true, sessionId: 's' }).choice, 'pstack');
  assert.equal(resolveSessionChoice({ overrides: { s: 'fixed' }, enabled: true, mode: 'judge', forceRoute: true, sessionId: 's' }).choice, 'fixed');
  assert.equal(resolveSessionChoice({ overrides: {}, enabled: true, mode: 'pstack', forceRoute: true, sessionId: 's' }).choice, 'pstack');
  assert.equal(resolveSessionChoice({ overrides: { s: 'off' }, enabled: true, mode: 'pstack', forceRoute: true, sessionId: 's' }).choice, 'off');
  const { refs: config } = refs({ root: 'pstack' });
  const state = readConfigState(config);
  assert.equal(state.pstackRoles['bug-fix'][0].inherit, true);
});

await test('PStack 作为新会话默认模式时，根代理和子代理都会应用 PStack', async () => {
  const h = makeHarness();
  h.value.takeoverMode = 'pstack';
  h.value.sessionOverrides = {};
  const runtime = new PstackRuntime(h.ctx, h.config);
  const root = fakeAgent('root', h.ctx);
  h.sessions.set('root', { header: { id: 'root' } });
  h.agents.set('root', root.agent);
  await runtime.handleCreated(root.agent);
  assert.deepEqual(root.tools.map(tool => tool.name), ['pstack_subagent', 'pstack_interrupt']);
  const child = fakeAgent('child', h.ctx, { parentSession: 'root', origin: 'subagent' });
  h.sessions.set('child', { header: { id: 'child', parentSession: 'root', origin: 'subagent' } });
  h.agents.set('child', child.agent);
  assert.equal(await runtime.isPstackAgent(child.agent), true);
  await runtime.handleCreated(child.agent);
  assert.deepEqual(child.tools.map(tool => tool.name), ['pstack_subagent', 'pstack_interrupt']);
  runtime.dispose();
});

await test('PStack 根代理注册工具、提示段和技能 provider，并隐藏原生委派入口', async () => {
  const h = makeHarness();
  const runtime = new PstackRuntime(h.ctx, h.config);
  const root = fakeAgent('root', h.ctx);
  h.sessions.set('root', { header: { id: 'root' } });
  h.agents.set('root', root.agent);
  await runtime.handleCreated(root.agent);
  assert.deepEqual(root.tools.map(tool => tool.name), ['pstack_subagent', 'pstack_interrupt']);
  assert.equal(root.sections.some(section => section.name === 'pstack:mode'), true);
  assert.equal(root.providers.length, 1);
  assert.deepEqual(root.restrictions[0], { deny: ['subagent', 'subagent_fork', 'list_subagent_models', 'interrupt_agent'] });
  runtime.dispose();
});

await test('PStack 关闭时不会注册任何 PStack 能力', async () => {
  const h = makeHarness();
  h.value.sessionOverrides = { root: 'judge' };
  const runtime = new PstackRuntime(h.ctx, h.config);
  const root = fakeAgent('root', h.ctx);
  h.sessions.set('root', { header: { id: 'root' } });
  h.agents.set('root', root.agent);
  await runtime.handleCreated(root.agent);
  assert.equal(root.tools.length, 0);
  assert.equal(root.sections.length, 0);
  runtime.dispose();
});

await test('会话开始后配置变更不会补挂或摘除 PStack 状态', async () => {
  const h = makeHarness();
  h.value.takeoverMode = 'judge';
  h.value.sessionOverrides = {};
  const runtime = new PstackRuntime(h.ctx, h.config);
  const offRoot = fakeAgent('off-root', h.ctx);
  offRoot.events.push({ type: 'user/message', data: {} });
  h.sessions.set('off-root', { header: { id: 'off-root' } });
  h.agents.set('off-root', offRoot.agent);
  await runtime.handleCreated(offRoot.agent);
  h.value.sessionOverrides = { 'off-root': 'pstack' };
  await runtime.reconcile();
  assert.equal(offRoot.tools.length, 0, '已开始会话不补挂 PStack 工具');
  assert.equal(offRoot.sections.length, 0, '已开始会话不补挂 PStack 提示段');

  const onRoot = fakeAgent('on-root', h.ctx);
  h.sessions.set('on-root', { header: { id: 'on-root' } });
  h.agents.set('on-root', onRoot.agent);
  h.value.takeoverMode = 'pstack';
  await runtime.handleCreated(onRoot.agent);
  const toolsBefore = onRoot.tools.length;
  const sectionsBefore = onRoot.sections.length;
  onRoot.events.push({ type: 'user/message', data: {} });
  h.value.takeoverMode = 'judge';
  h.value.sessionOverrides = { 'off-root': 'judge' };
  await runtime.reconcile();
  assert.equal(onRoot.tools.length, toolsBefore, '已开始会话不摘除 PStack 工具');
  assert.equal(onRoot.sections.length, sectionsBefore, '已开始会话不摘除 PStack 提示段');
  assert.equal(onRoot.disposed(), 0, '已开始会话不触发 PStack disposer');
  runtime.dispose();
});

await test('空白会话选择 PStack 后配置变更会补挂 PStack', async () => {
  const h = makeHarness();
  h.value.takeoverMode = 'judge';
  h.value.sessionOverrides = {};
  const runtime = new PstackRuntime(h.ctx, h.config);
  const root = fakeAgent('blank-root', h.ctx);
  h.sessions.set('blank-root', { header: { id: 'blank-root' } });
  h.agents.set('blank-root', root.agent);
  await runtime.handleCreated(root.agent);
  assert.equal(root.tools.length, 0);
  h.value.sessionOverrides = { 'blank-root': 'pstack' };
  await runtime.reconcile();
  assert.deepEqual(root.tools.map(tool => tool.name), ['pstack_subagent', 'pstack_interrupt']);
  assert.equal(root.sections.some(section => section.name === 'pstack:mode'), true);
  runtime.dispose();
});

await test('配置保存重载后，已开始的 PStack 会话恢复 PStack 能力', async () => {
  const h = makeHarness();
  h.value.takeoverMode = 'pstack';
  h.value.sessionOverrides = {};
  const first = new PstackRuntime(h.ctx, h.config);
  const root = fakeAgent('root', h.ctx);
  root.events.push({
    type: 'system/message',
    data: { message: { source: { kind: 'system-prompt', sections: [{ name: 'pstack:mode', state: 'active' }] } } },
  });
  root.events.push({ type: 'user/message', data: {} });
  h.sessions.set('root', { header: { id: 'root' } });
  h.agents.set('root', root.agent);
  await first.handleCreated(root.agent);
  assert.equal(root.tools.length, 2);
  first.dispose();
  h.value.takeoverMode = 'judge';
  const second = new PstackRuntime(h.ctx, h.config);
  await second.reconcile();
  assert.equal(root.tools.length, 4, '重载后已开始的 PStack 会话应重新挂载工具');
  assert.equal(root.sections.filter(section => section.name === 'pstack:mode').length, 2);
  second.dispose();
});

await test('PStack 会话记录可在没有系统提示历史时恢复 PStack', async () => {
  const h = makeHarness();
  h.value.takeoverMode = 'pstack';
  h.value.sessionOverrides = {};
  const runtime = new PstackRuntime(h.ctx, h.config);
  const root = fakeAgent('root', h.ctx);
  root.events.push({ type: 'user/message', data: {} });
  root.events.push({ type: 'plugin:pstack/session', seq: 1, time: 0, ignorable: true, data: { version: 1 } });
  h.sessions.set('root', { header: { id: 'root' } });
  h.agents.set('root', root.agent);
  await runtime.handleCreated(root.agent);
  assert.deepEqual(root.tools.map(tool => tool.name), ['pstack_subagent', 'pstack_interrupt']);
  runtime.dispose();
});

await test('缺少 PStack 所需服务时不会抛错', async () => {
  const h = makeHarness();
  h.value.takeoverMode = 'pstack';
  const runtime = new PstackRuntime(h.ctx, h.config);
  const root = fakeAgent('root', h.ctx);
  root.agent.ctx.get = () => undefined;
  h.sessions.set('root', { header: { id: 'root' } });
  h.agents.set('root', root.agent);
  await runtime.handleCreated(root.agent);
  assert.equal(root.tools.length, 0);
  assert.equal(root.sections.length, 0);
  runtime.dispose();

  const h2 = makeHarness();
  h2.value.takeoverMode = 'judge';
  h2.value.sessionOverrides = {};
  const runtime2 = new PstackRuntime(h2.ctx, h2.config);
  const root2 = fakeAgent('root2', h2.ctx);
  root2.agent.ctx.get = () => undefined;
  h2.sessions.set('root2', { header: { id: 'root2' } });
  h2.agents.set('root2', root2.agent);
  await runtime2.handleCreated(root2.agent);
  h2.value.sessionOverrides = { root2: 'pstack' };
  await runtime2.reconcile();
  assert.equal(root2.tools.length, 0, '缺少服务时补挂安全跳过');
  runtime2.dispose();
});

await test('pstack_subagent 使用角色席位路由，子代理第一步前应用只读与人格', async () => {
  const roles = defaultPstackRoles();
  roles['bug-fix'] = [{ inherit: false, provider: 'p', model: 'm1', effort: 'high' }];
  const h = makeHarness(roles);
  const runtime = new PstackRuntime(h.ctx, h.config);
  const root = fakeAgent('root', h.ctx);
  h.sessions.set('root', { header: { id: 'root' } });
  h.agents.set('root', root.agent);
  await runtime.handleCreated(root.agent);
  const tool = root.tools.find(item => item.name === 'pstack_subagent');
  const result = await tool.execute({
    description: 'fix bug', prompt: 'do it', role: 'bug-fix', type: 'poteto-agent', readonly: true,
  }, { agent: root.agent, signal: new AbortController().signal });
  assert.equal(result.kind, 'activation');
  assert.equal(result.name, 'agent-1');
  const spec = h.starts[0];
  assert.equal(spec.agentOptions.provider, 'p');
  assert.equal(spec.agentOptions.model, 'm1');
  assert.equal(spec.agentOptions.reasoningEffort, 'high');
  assert.equal(spec.maxDepth, 2);
  assert.equal(spec.delivery, 'parent');
  const child = fakeAgent(spec.childId, h.ctx, { origin: 'subagent', parentSession: 'root' });
  h.sessions.set(spec.childId, { header: child.agent.session.header });
  h.agents.set(spec.childId, child.agent);
  await runtime.handleCreated(child.agent);
  assert.equal(child.restrictions.some(filter => filter.deny?.includes('write')), true);
  assert.equal(child.events.some(event => event.type === 'sandbox/mode' && event.data.mode === 'read-only'), true);
  assert.equal(child.sections.some(section => section.name === 'pstack:persona' && section.text().includes('poteto-mode/SKILL.md')), true);
  runtime.dispose();
});

await test('PStack 子代理从持久插件记录恢复人格与只读限制', async () => {
  const h = makeHarness();
  const runtime = new PstackRuntime(h.ctx, h.config);
  const root = fakeAgent('root', h.ctx);
  h.sessions.set('root', { header: { id: 'root' } });
  h.agents.set('root', root.agent);
  await runtime.handleCreated(root.agent);
  const child = fakeAgent('child', h.ctx, { parentSession: 'root', origin: 'subagent' });
  child.agent.session.ownEvents = () => [{
    type: 'plugin:pstack/child', seq: 1, time: 0, ignorable: true,
    data: { version: 1, type: 'comment-sicko', readonly: false },
  }];
  h.sessions.set('child', { header: { id: 'child', parentSession: 'root', origin: 'subagent' } });
  h.agents.set('child', child.agent);
  await runtime.handleCreated(child.agent);
  assert.equal(child.sections.some(section => section.name === 'pstack:persona'), true);
  assert.deepEqual(child.restrictions[1], { deny: ['write', 'edit', 'apply_patch'] });
  runtime.dispose();
});

await test('多席位角色必须传 seat，seat 选择对应模型', async () => {
  const roles = defaultPstackRoles();
  roles['arena-runners'] = [
    { inherit: false, provider: 'p', model: 'm1', effort: '' },
    { inherit: false, provider: 'p', model: 'm2', effort: 'high' },
  ];
  const h = makeHarness(roles);
  const runtime = new PstackRuntime(h.ctx, h.config);
  const root = fakeAgent('root', h.ctx);
  h.sessions.set('root', { header: { id: 'root' } });
  h.agents.set('root', root.agent);
  await runtime.handleCreated(root.agent);
  const tool = root.tools.find(item => item.name === 'pstack_subagent');
  await assert.rejects(() => tool.execute({ description: 'run', prompt: 'go', role: 'arena-runners' }, { agent: root.agent, signal: new AbortController().signal }), /pass seat/);
  await tool.execute({ description: 'run', prompt: 'go', role: 'arena-runners', seat: 2 }, { agent: root.agent, signal: new AbortController().signal });
  assert.equal(h.starts[0].agentOptions.model, 'm2');
  assert.equal(h.starts[0].agentOptions.reasoningEffort, 'high');
  runtime.dispose();
});

await test('路由不可用时降级继承父模型并返回明确提示', async () => {
  const roles = defaultPstackRoles();
  roles['bug-fix'] = [{ inherit: false, provider: 'p', model: 'missing', effort: 'high' }];
  const h = makeHarness(roles);
  const runtime = new PstackRuntime(h.ctx, h.config);
  const root = fakeAgent('root', h.ctx);
  h.sessions.set('root', { header: { id: 'root' } });
  h.agents.set('root', root.agent);
  await runtime.handleCreated(root.agent);
  const tool = root.tools.find(item => item.name === 'pstack_subagent');
  const result = await tool.execute({ description: 'fix', prompt: 'go', role: 'bug-fix' }, { agent: root.agent, signal: new AbortController().signal });
  assert.equal(h.starts[0].agentOptions, undefined);
  assert.match(result.notice, /parent model/);
  runtime.dispose();
});

await test('PStack 配置 store 读取 pstackRoles，并通过表单只写角色表', async () => {
  const writes = [];
  const roles = defaultPstackRoles();
  roles['bug-fix'] = [{ inherit: false, provider: 'p', model: 'm1', effort: 'high' }];
  const value = { pstackRoles: roles };
  const form = {
    getSnapshot: () => ({ status: 'ready', writable: true, value }),
    subscribe: () => () => {},
    mutate: async (ops) => { writes.push(ops); return true; },
  };
  const store = new DispatchCardStore();
  store.attach({
    form, models: { catalog: async () => ({ ok: true, value: { groups: [] } }) },
    remote: null, credentials: null, t: key => key,
  });
  await store.loadModels();
  assert.equal(store.getState().pstackRoles['bug-fix'][0].model, 'm1');
  const next = defaultPstackRoles();
  assert.equal(await store.savePstack(next), true);
  assert.deepEqual(writes[0], [{ op: 'set', path: ['pstackRoles'], value: next }]);
  assert.equal(store.getState().pstackRoles['bug-fix'][0].inherit, true);
  store.detach();
});

await test('PStack 草稿在配置重发后保留，保存成功才清脏并恢复已保存状态', async () => {
  const roles = defaultPstackRoles();
  let value = { pstackRoles: roles };
  let accept = true;
  const form = {
    getSnapshot: () => ({ status: 'ready', writable: true, value }),
    subscribe: () => () => {},
    mutate: async () => accept,
  };
  const catalog = async () => ({ ok: true, value: { groups: [
    { id: 'p', name: 'Provider', models: [{ id: 'm1', name: 'Model 1' }] },
  ] } });
  const store = new DispatchCardStore();
  store.attach({ form, models: { catalog }, remote: null, credentials: null, t: key => key });
  await store.loadModels();
  const draft = defaultPstackRoles();
  draft['bug-fix'] = [{ inherit: false, provider: 'p', model: 'm1', effort: '' }];
  store.updatePstackDraft(draft);
  assert.equal(store.getState().pstackDirty, true);
  value = { pstackRoles: defaultPstackRoles() };
  store.attach({ form, models: { catalog }, remote: null, credentials: null, t: key => key });
  await store.loadModels();
  store.updatePstackDraft(draft);
  assert.equal(store.getState().pstackDraft['bug-fix'][0].model, 'm1');
  accept = false;
  assert.equal(await store.savePstack(draft), false);
  assert.equal(store.getState().pstackSaveError, 'rejected');
  assert.equal(store.getState().pstackDirty, true);
  accept = true;
  store.updatePstackDraft(draft);
  assert.equal(store.getState().pstackSaveError, '');
  assert.equal(await store.savePstack(draft), true);
  assert.equal(store.getState().pstackDirty, false);
  assert.equal(store.getState().pstackSaved, true);
  store.detach();
});

await test('模型目录不可用时仍可保存 inherit-parent 配置，配置未就绪时禁止编辑和保存', async () => {
  const roles = defaultPstackRoles();
  const form = {
    getSnapshot: () => ({ status: 'ready', writable: true, value: { pstackRoles: roles } }),
    subscribe: () => () => {},
    mutate: async () => true,
  };
  const store = new DispatchCardStore();
  store.attach({
    form, models: { catalog: async () => ({ ok: false }) },
    remote: null, credentials: null, t: key => key,
  });
  await store.loadModels();
  assert.equal(store.getState().catalogStatus, 'unavailable');
  assert.equal(await store.savePstack(roles), true);
  const routed = defaultPstackRoles();
  routed['bug-fix'] = [{ inherit: false, provider: 'p', model: 'm1', effort: '' }];
  assert.equal(await store.savePstack(routed), false, '目录不可用时不能保存未经校验的路由席位');
  assert.equal(store.getState().pstackSaveError, 'invalid');
  store.detach();

  const unavailable = new DispatchCardStore();
  unavailable.attach({
    form: { getSnapshot: () => ({ status: 'unavailable', writable: true }), subscribe: () => () => {}, mutate: async () => true },
    models: { catalog: async () => ({ ok: true, value: { groups: [] } }) },
    remote: null, credentials: null, t: key => key,
  });
  assert.equal(unavailable.getState().available, false);
  assert.equal(pstackPageState(unavailable.getState()).writable, false);
  assert.equal(await unavailable.savePstack(roles), false);
  unavailable.updatePstackDraft(roles);
  assert.equal(unavailable.getState().pstackDirty, false);
  unavailable.detach();
});

await test('模型目录不可用时保留已保存的路由，只阻止新指定的路由', async () => {
  const roles = defaultPstackRoles();
  roles['bug-fix'] = [{ inherit: false, provider: 'p', model: 'm1', effort: 'high' }];
  const writes = [];
  const form = {
    getSnapshot: () => ({ status: 'ready', writable: true, value: { pstackRoles: roles } }),
    subscribe: () => () => {},
    mutate: async (ops) => { writes.push(ops); return true; },
  };
  const store = new DispatchCardStore();
  store.attach({ form, models: { catalog: async () => ({ ok: false }) }, remote: null, credentials: null, t: key => key });
  await store.loadModels();
  assert.equal(store.getState().catalogStatus, 'unavailable');
  const newRoute = defaultPstackRoles();
  newRoute['bug-fix'] = roles['bug-fix'];
  newRoute['perf-issue'] = [{ inherit: false, provider: 'p', model: 'm2', effort: '' }];
  assert.equal(await store.savePstack(newRoute), false, '新指定的路由仍必须等目录可校验');
  const allowed = defaultPstackRoles();
  allowed['bug-fix'] = roles['bug-fix'];
  allowed['hillclimb'] = [
    { inherit: true, provider: '', model: '', effort: '' },
    { inherit: true, provider: '', model: '', effort: '' },
  ];
  assert.equal(await store.savePstack(allowed), true, '未改变的已保存路由可以随其他改动一起保存');
  assert.equal(writes.length, 1);
  assert.equal(await store.savePstack(defaultPstackRoles()), true, '可以把已保存路由改回跟随父模型');
  assert.equal(writes.length, 2);
  store.detach();
});

await test('模型目录重新读取失败时保留已加载的模型显示', async () => {
  let calls = 0;
  const form = {
    getSnapshot: () => ({ status: 'ready', writable: true, value: { pstackRoles: defaultPstackRoles() } }),
    subscribe: () => () => {},
    mutate: async () => true,
  };
  const store = new DispatchCardStore();
  store.attach({ form, models: { catalog: async () => {
    calls += 1;
    return calls === 1
      ? { ok: true, value: { groups: [{ id: 'p', name: 'Provider', models: [{ id: 'm1', name: 'Model 1' }] }] } }
      : { ok: false };
  } }, remote: null, credentials: null, t: key => key });
  await store.loadModels();
  assert.equal(store.getState().models.length, 1);
  await store.loadModels();
  assert.equal(store.getState().catalogStatus, 'unavailable');
  assert.equal(store.getState().models.length, 1, '重读失败时保留旧目录供显示');
  store.detach();
});

console.log(`${passed}/${passed} passed`);
