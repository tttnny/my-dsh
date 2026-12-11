import assert from 'node:assert/strict';

import { Context, Service } from '@deepseek-ai/cordis';
import SystemPrompt from '@deepseek-ai/dsh-system-prompt';
import ToolRuntime from '@deepseek-ai/dsh-tools';
import { NativeToolRegistry } from '@deepseek-ai/dsh-tools/pipeline';

import * as plugin from '../lib/index.js';
import { createMcpConnection } from '../src/server/mcp.ts';

let passed = 0;
let total = 0;
async function test(label, fn) {
  total += 1;
  try {
    await fn();
    passed += 1;
    console.log('  ok   ' + label);
  } catch (error) {
    console.error('  FAIL ' + label + ': ' + error.message);
    throw error;
  }
}

const fakeDetect = async () => ({
  platform: 'darwin',
  supported: true,
  installed: true,
  path: '/Applications/KimiCU.app/Contents/MacOS/kimi-cu',
  version: '0.7.5',
  doctor: { ran: true, ok: true, outcome: 'passed', checks: [], diagnosticChecks: [], raw: '' },
  mcp: { command: '/Applications/KimiCU.app/Contents/MacOS/kimi-cu', args: ['mcp', '-s', 'user'] },
  install: null,
  notes: [],
  checkedAt: 0,
});

async function settle() {
  for (let i = 0; i < 8; i += 1) await Promise.resolve();
}

async function waitFor(predicate, what) {
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error('等不到：' + what);
}

class FakeComputerUse extends Service {
  constructor(ctx) {
    super(ctx, 'computerUse');
    this.registration = undefined;
  }

  get providerName() {
    return this.registration;
  }

  register(name) {
    if (this.registration !== undefined) {
      throw new Error(`computer use provider "${this.registration}" is already registered`);
    }
    return this.ctx.effect(() => {
      this.registration = name;
      return () => {
        this.registration = undefined;
      };
    }, 'computerUse.register()');
  }
}

class FakeMcpManager extends Service {
  constructor(ctx) {
    super(ctx, 'mcpManager');
    this.calls = [];
    this.disposed = 0;
    this.status = { state: 'connecting' };
    this.active = undefined;
    this.changed = Promise.withResolvers();
  }

  list() { return this.active === undefined ? [] : [{ name: this.active, status: this.status, configured: true }]; }

  notify() {
    this.changed.resolve();
    this.changed = Promise.withResolvers();
  }

  async *watch(signal) {
    const aborted = Promise.withResolvers();
    const stop = () => aborted.resolve();
    signal.addEventListener('abort', stop, { once: true });
    try {
      while (!signal.aborted) {
        const pending = this.changed.promise;
        yield this.list();
        await Promise.race([pending, aborted.promise]);
      }
    } finally {
      signal.removeEventListener('abort', stop);
    }
  }

  register(name, entry) {
    this.calls.push({ name, entry });
    this.active = name;
    this.notify();
    return () => {
      this.disposed += 1;
      this.active = undefined;
      this.notify();
    };
  }
}

function host() {
  const ctx = new Context();
  new SystemPrompt(ctx, {});
  new ToolRuntime(ctx);
  ctx.tools.setRoot(new NativeToolRegistry());
  return ctx;
}

await test('组合里没有 computerUse 时行为不变：照常注册 MCP 连接', async () => {
  const ctx = host();
  const mcp = new FakeMcpManager(ctx);
  plugin.apply(ctx, { detect: fakeDetect });
  await waitFor(() => mcp.calls.length === 1, '没有独占服务时应当照常交出工具');
  assert.equal(mcp.calls[0].name, 'kimi-cu');
});

await test('状态工具返回实时 MCP 连接失败与恢复', async () => {
  const ctx = host();
  const mcp = new FakeMcpManager(ctx);
  plugin.apply(ctx, { detect: fakeDetect });
  await waitFor(() => mcp.calls.length === 1, '注册 MCP');
  const tool = ctx.tools.get('kimi_cu_status');
  const exec = { signal: new AbortController().signal };
  mcp.status = { state: 'failed', lastError: 'launcher failed' };
  let status = JSON.parse((await tool.execute({}, exec)).status);
  assert.equal(status.mcpStatus.state, 'failed');
  assert.equal(status.mcpStatus.lastError, 'launcher failed');
  mcp.status = { state: 'connected' };
  status = JSON.parse((await tool.execute({}, exec)).status);
  assert.equal(status.mcpStatus.state, 'connected');
});

await test('槽位空着时先占位，占到了才注册 MCP 连接', async () => {
  const ctx = host();
  const cu = new FakeComputerUse(ctx);
  const mcp = new FakeMcpManager(ctx);
  plugin.apply(ctx, { detect: fakeDetect });
  await waitFor(() => mcp.calls.length === 1, '占到位之后应当注册 MCP 连接');
  assert.equal(cu.providerName, 'kimi-cu', '本插件应当占住桌面操作槽位');
});

await test('槽位被别的后端占着时不抢，也不交出工具', async () => {
  const ctx = host();
  const cu = new FakeComputerUse(ctx);
  const release = cu.register('cua-driver-mcp');
  const mcp = new FakeMcpManager(ctx);
  plugin.apply(ctx, { detect: fakeDetect });
  await settle();
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(cu.providerName, 'cua-driver-mcp', '别的后端占着时不能顶掉它');
  assert.equal(mcp.calls.length, 0, '占不到位就不该注册 mcp__kimi-cu__* 工具');
  const tool = ctx.tools.get('kimi_cu_status');
  const exec = { signal: new AbortController().signal };
  assert.equal(JSON.parse((await tool.execute({}, exec)).status).mcpStatus.state, 'conflict');
  await release();
  await tool.execute({ refresh: true }, exec);
  assert.equal(cu.providerName, 'kimi-cu');
  assert.equal(mcp.calls.length, 1);
});

await test('占位后别的后端再注册会被拒：独占是双向的', async () => {
  const ctx = host();
  const cu = new FakeComputerUse(ctx);
  const mcp = new FakeMcpManager(ctx);
  plugin.apply(ctx, { detect: fakeDetect });
  await waitFor(() => mcp.calls.length === 1, '应当注册 MCP 连接');
  assert.equal(cu.providerName, 'kimi-cu');
  assert.throws(() => cu.register('cua-driver-mcp'), /already registered/);
});

await test('缺装、缺启动文件或 doctor 失败均不占槽，重新检测后补连', async () => {
  const ctx = host();
  const cu = new FakeComputerUse(ctx);
  const mcp = new FakeMcpManager(ctx);
  const ready = await fakeDetect();
  let status = { ...ready, installed: false, mcp: null };
  plugin.apply(ctx, { detect: async () => status });
  const tool = ctx.tools.get('kimi_cu_status');
  const exec = { signal: new AbortController().signal };
  for (const unavailable of [
    status,
    { ...ready, mcp: null, notes: ['mcp-command-missing'] },
    { ...ready, doctor: { ...ready.doctor, ok: false, outcome: 'failed' } },
    { ...ready, doctor: { ...ready.doctor, ok: false, outcome: 'unknown' } },
  ]) {
    status = unavailable;
    await tool.execute({ refresh: true }, exec);
    assert.equal(cu.providerName, undefined);
    assert.equal(mcp.calls.length, 0);
  }
  status = ready;
  await tool.execute({ refresh: true }, exec);
  assert.equal(cu.providerName, 'kimi-cu');
  assert.equal(mcp.calls.length, 1);
});

await test('重检无法确认时保留已连接的工具，明确失败或入口消失才撤回', async () => {
  const ctx = host();
  const cu = new FakeComputerUse(ctx);
  const mcp = new FakeMcpManager(ctx);
  mcp.status = { state: 'connected' };
  const ready = await fakeDetect();
  let status = ready;
  plugin.apply(ctx, { detect: async () => status });
  await waitFor(() => mcp.calls.length === 1, '应当注册 MCP 连接');
  const tool = ctx.tools.get('kimi_cu_status');
  const exec = { signal: new AbortController().signal };
  const unknown = { ...ready.doctor, ok: false, outcome: 'unknown', error: 'timeout' };

  for (const unconfirmed of [
    { ...ready, doctor: unknown },
    { ...ready, installed: false, mcp: null, doctor: unknown, notes: ['detection-failed'] },
  ]) {
    status = unconfirmed;
    const result = JSON.parse((await tool.execute({ refresh: true }, exec)).status);
    assert.equal(result.doctor.outcome, 'unknown');
    assert.equal(result.mcpStatus.state, 'connected');
    assert.equal(cu.providerName, 'kimi-cu');
    assert.equal(mcp.disposed, 0);
  }

  for (const blocked of [
    { ...ready, doctor: { ...ready.doctor, ok: false, outcome: 'failed' } },
    { ...ready, mcp: null, notes: ['mcp-command-missing'] },
  ]) {
    status = ready;
    await tool.execute({ refresh: true }, exec);
    status = blocked;
    await tool.execute({ refresh: true }, exec);
    assert.equal(cu.providerName, undefined);
  }
  assert.equal(mcp.disposed, 2);
});

await test('MCP 注册失败后释放槽，重检能补连', async () => {
  const ctx = host();
  const cu = new FakeComputerUse(ctx);
  const mcp = new FakeMcpManager(ctx);
  const register = mcp.register.bind(mcp);
  mcp.register = () => { throw new Error('duplicate server'); };
  plugin.apply(ctx, { detect: fakeDetect });
  const tool = ctx.tools.get('kimi_cu_status');
  const exec = { signal: new AbortController().signal };
  const status = JSON.parse((await tool.execute({ refresh: true }, exec)).status);
  assert.equal(cu.providerName, undefined);
  assert.equal(status.mcpStatus.state, 'registration-failed');
  mcp.register = register;
  await tool.execute({ refresh: true }, exec);
  assert.equal(cu.providerName, 'kimi-cu');
  assert.equal(mcp.calls.length, 1);
});

await test('MCP 终态失败后撤回工具并释放独占槽', async () => {
  const ctx = host();
  const cu = new FakeComputerUse(ctx);
  const manager = new FakeMcpManager(ctx);
  plugin.apply(ctx, { detect: fakeDetect });
  await waitFor(() => manager.calls.length === 1, '注册 MCP');
  manager.status = { state: 'failed', lastError: 'launcher failed' };
  manager.notify();
  await waitFor(() => cu.providerName === undefined, '连接失败后释放独占槽');
  const tool = ctx.tools.get('kimi_cu_status');
  const status = JSON.parse((await tool.execute({}, { signal: new AbortController().signal })).status);
  assert.equal(manager.disposed, 1);
  assert.deepEqual(status.mcpStatus, { state: 'failed', lastError: 'launcher failed' });
});

await test('升级后复用管理器的重启，等到 MCP 连通才返回成功', async () => {
  const manager = new FakeMcpManager(host());
  const mcp = createMcpConnection(() => {});
  const status = await fakeDetect();
  const restarted = Promise.withResolvers();
  manager.restart = async (name) => {
    assert.equal(name, 'kimi-cu');
    restarted.resolve();
  };
  await mcp.setManager(manager);
  await mcp.sync(status);
  let finished = false;
  const result = mcp.restart(status).finally(() => { finished = true; });
  await restarted.promise;
  await settle();
  assert.equal(finished, false, 'restart 完成时 MCP 仍在连接');
  manager.status = { state: 'connected' };
  manager.notify();
  assert.equal(await result, true);
  assert.equal(manager.calls.length, 1, '可复用注册时不重复创建');
  await mcp.setManager(undefined);
});

await test('卸载插件时撤回 MCP 注册，然后释放独占槽', async () => {
  const ctx = host();
  const slot = new FakeComputerUse(ctx);
  const manager = new FakeMcpManager(ctx);
  const fiber = ctx.plugin((child) => plugin.apply(child, { detect: fakeDetect }));
  await waitFor(() => slot.providerName === 'kimi-cu', '占用独占槽');
  await fiber.dispose();
  assert.equal(manager.disposed, 1);
  assert.equal(slot.providerName, undefined);
});

console.log('\ntest-exclusivity: ' + passed + '/' + total + ' 条断言通过');
