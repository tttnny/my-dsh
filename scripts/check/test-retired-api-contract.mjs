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
