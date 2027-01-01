import assert from 'node:assert/strict';
import test from 'node:test';
import { requireParser } from './comments.mjs';
import { inspectRetiredApiSource } from './retired-api-contract.mjs';

const ts = requireParser()('typescript');
const run = (code, path = 'test/runtime.mjs') => inspectRetiredApiSource(path, code, ts).map(i => i.message);

test('.mjs 测试桩中的旧 PTC executionMode 与 capabilities.outputSchema 被拦截', () => {
  const issues = run(`ctx.plugin(NodePtcRuntime, { executionMode: 'per-call' });\nconst opts = { capabilities: { outputSchema: true } };`);
  assert.equal(issues.length, 2, issues.join('\n'));
  assert.match(issues[0], /executionMode/u);
  assert.match(issues[1], /outputSchema/u);
});

test('普通 outputSchema 与无关 executionMode 不误报，合法替代写法通过', () => {
  assert.deepEqual(run(`
    const toolDef = { outputSchema: { type: 'object' } };
    const other = { executionMode: 'interactive' };
    const p = { outputSchema: true, keep: 1 };
    ctx.agents.create({ sessionId: 's' });
    ctx.on('agent/request-finish', () => {});
    ctx.on('workspace/session-stop', ({ sessionIds }) => console.log(sessionIds));
    'session/events';
  `), []);
});

test('已删分区、端点、事件、agentLoop.create 与 createFromData mode 全部检出', () => {
  const issues = run(`
    getSectionOrder('TOOL_WORKFLOW');
    sectionRegistry.getSectionOrder('TOOL_RALPH');
    remote.call('session/page');
    const ep = 'session/page';
    ctx.on('agent/request-error', fn);
    ctx.agentLoop.create({});
    store.createFromData(data, { mode: 'restore' });
    ctx.on('workspace/session-stop', ({ sessionId }) => {});
  `);
  assert.equal(issues.length, 8, issues.map(i => i).join('\n'));
});

test('抽象子类检查支持本文件祖先类继承不误报', () => {
  assert.deepEqual(run(`
    class BaseStore extends SessionPersistence { capabilities() { return { delete: true }; } reserveDeletion(id) {} }
    class SqliteStore extends BaseStore {}
    class Jobs extends JobRegistry { detach(id) {} }
  `, 'src/store.ts'), []);
  const bad = run(`class Broken extends SessionPersistence { capabilities() { return { delete: false }; } }`, 'src/store.ts');
  assert.equal(bad.length, 1);
  assert.match(bad[0], /reserveDeletion/u);
});

test('0.4.1 移除的 agentPresets.recompose、deepseekAccount 方法与类型、shell 校验函数被检出', () => {
  const issues = run(`
    await ctx.agentPresets.recompose(agent.ctx, 'ptc');
    deepseekAccount.resolveRequestCredential('/v1/x');
    ctx.deepseekAccount.openChatHistoryExport(client);
    ctx.deepseekAccount.getNotifications(q);
    const stub = { resolveRequestCredential: async () => ({}) };
    import type { ChatHistoryExport, AccountNotificationPayload } from '@deepseek-ai/dsh-deepseek-account/types';
    import { assertServiceableBashConfig } from '@deepseek-ai/dsh-bash-local';
    import { assertServiceablePwshConfig } from '@deepseek-ai/dsh-pwsh-local';
  `);
  assert.equal(issues.length, 8, issues.join('\n'));
});

test('0.4.1 writeText/writeBytes createMode 必填与合法替代、剪贴板 writeText 不误报', () => {
  const bad = run(`
    await ctx.fs.writeText(target, text);
    await ctx.fs.writeBytes(target, bytes, { expected: { version: '1' } });
    await ctx.fs.writeText(target, text, { expected });
  `);
  assert.equal(bad.length, 3, bad.join('\n'));
  assert.deepEqual(run(`
    await ctx.fs.writeText(target, text, { createMode: 0o644 });
    await ctx.fs.writeBytes(target, bytes, { createMode: 0o600, expected }, signal);
    const opts = { createMode: 0o644 };
    await ctx.fs.writeText(target, text, opts);
    await ctx.fs.writeText(target, text, { createMode });
    await navigator.clipboard.writeText(preview.text);
    await ctx.agentPresets.select(agent, 'ptc');
    ctx.deepseekAuth.authorize({ accepts: ['account'] });
  `), []);
});

test('0.4.1 SOURCE_DISPOSAL_FAILED、旧侧栏渲染器 ID 与 pendingSubmissions 被检出', () => {
  const issues = run(`
    const c = 'SOURCE_DISPOSAL_FAILED';
    const id = '@deepseek-ai/dsh-client-ui-sidebar-documentpreview/text';
    const list = snapshot.pendingSubmissions;
  `);
  assert.equal(issues.length, 3, issues.join('\n'));
  assert.deepEqual(run(`const ok = '@deepseek-ai/dsh-client-ui-sidebar-documentpreview/code'; session.inbox.queue;`), []);
});

test('0.4.1 MCP_INSTRUCTIONS_TOO_LARGE 被检出，其他 MCP 错误码不误报', () => {
  const issues = run(`const code = 'MCP_INSTRUCTIONS_TOO_LARGE';`);
  assert.equal(issues.length, 1, issues.join('\n'));
  assert.match(issues[0], /MCP_INSTRUCTIONS_TOO_LARGE/u);
  assert.deepEqual(run(`const code = 'MCP_SERVER_FAILED';`), []);
});
