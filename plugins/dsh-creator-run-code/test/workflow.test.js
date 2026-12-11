import assert from 'node:assert/strict';
import test from 'node:test';
import { recordWorkflows } from '../workflow.js';

function fixture() {
  const listeners = new Map();
  const warnings = [];
  const ctx = {
    on: (event, listener) => listeners.set(event, listener),
    effect: () => {},
    logger: { warn: (...args) => warnings.push(args) },
  };
  recordWorkflows(ctx);
  return { emit: (event, ...args) => listeners.get(event)(...args), warnings };
}

function invocation(records, nested = true) {
  return {
    name: 'workflow',
    arguments: { meta: { name: 'audit' } },
    agent: { session: { append: (...record) => records.push(record) } },
    parent: nested ? {} : undefined,
  };
}

test('records each nested workflow in the calling session through settlement', async () => {
  const { emit } = fixture();
  const foreground = [];
  const background = [];
  const first = { id: 'first', meta: { name: 'audit' } };
  const second = { id: 'second', meta: { name: 'audit' } };
  const foregroundRun = emit('tools/execute', invocation(foreground), async () => {
    await Promise.resolve();
    emit('workflow/start', first);
    emit('workflow/agent-start', first, { seq: 1, label: 'Review', phase: 'Check', childId: 'child' });
    return { kind: 'foreground' };
  });
  const result = emit('tools/execute', invocation(background), () => {
    emit('workflow/start', second);
    return { kind: 'background' };
  });
  assert.deepEqual(result, { kind: 'background' });
  assert.deepEqual(await foregroundRun, { kind: 'foreground' });

  emit('workflow/agent-end', first, { seq: 1, outcome: 'completed', childId: 'child' });
  emit('workflow/end', first, { stopReason: 'completed' });
  emit('workflow/end', second, { stopReason: 'cancelled' });
  emit('workflow/end', second, { stopReason: 'completed' });

  assert.deepEqual(foreground, [
    ['tool-workflow/run-start', { runId: 'first', name: 'audit' }],
    ['tool-workflow/agent-start', { runId: 'first', seq: 1, label: 'Review', phase: 'Check', childId: 'child' }],
    ['tool-workflow/agent-end', { runId: 'first', seq: 1, outcome: 'completed' }],
    ['tool-workflow/run-end', { runId: 'first', stopReason: 'completed' }],
  ]);
  assert.deepEqual(background, [
    ['tool-workflow/run-start', { runId: 'second', name: 'audit' }],
    ['tool-workflow/run-end', { runId: 'second', stopReason: 'cancelled' }],
  ]);
});

test('leaves native records to DSH and contains recording errors', () => {
  const { emit, warnings } = fixture();
  const native = [];
  const info = { id: 'audit-run', meta: { name: 'audit' } };
  emit('tools/execute', invocation(native, false), () => emit('workflow/start', info));
  emit('workflow/end', info, { stopReason: 'completed' });
  assert.deepEqual(native, []);

  const exec = invocation([]);
  exec.agent.session.append = () => { throw new Error('session closed'); };
  const result = emit('tools/execute', exec, () => {
    emit('workflow/start', info);
    return 'workflow result';
  });
  emit('workflow/end', info, { stopReason: 'completed' });
  assert.equal(result, 'workflow result');
  assert.equal(warnings.length, 1);
});
