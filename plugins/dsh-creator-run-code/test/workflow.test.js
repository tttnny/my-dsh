import assert from 'node:assert/strict';
import test from 'node:test';
import { RECORDING_FAILURE_NOTICE, recordWorkflows } from '../workflow.js';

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

function invocation(records, nested = true, extra = {}) {
  return {
    name: 'workflow',
    arguments: { meta: { name: 'audit' } },
    agent: { session: { append: (...record) => records.push(record) } },
    parent: nested ? {} : undefined,
    ...extra,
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
    emit('workflow/agent-end', first, { seq: 1, outcome: 'completed', childId: 'child' });
    emit('workflow/end', first, { stopReason: 'completed' });
    return { kind: 'foreground' };
  });
  const result = emit('tools/execute', invocation(background), () => {
    emit('workflow/start', second);
    return { kind: 'background' };
  });
  assert.deepEqual(result, { kind: 'background' });
  assert.deepEqual(await foregroundRun, { kind: 'foreground' });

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

test('isolates concurrent same-name nested workflow runs by AsyncLocalStorage', async () => {
  const { emit } = fixture();
  const firstRecords = [];
  const secondRecords = [];
  const first = { id: 'first', meta: { name: 'audit' } };
  const second = { id: 'second', meta: { name: 'audit' } };
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const firstRun = emit('tools/execute', invocation(firstRecords, true, { callId: 'call-first' }), async () => {
    await gate;
    emit('workflow/start', first);
    return { kind: 'background' };
  });
  const secondRun = emit('tools/execute', invocation(secondRecords, true, { callId: 'call-second' }), async () => {
    await gate;
    emit('workflow/start', second);
    return { kind: 'background' };
  });
  release();
  await Promise.all([firstRun, secondRun]);

  emit('workflow/agent-end', second, { seq: 1, outcome: 'failed' });
  emit('workflow/agent-end', first, { seq: 1, outcome: 'completed' });
  emit('workflow/end', second, { stopReason: 'error' });
  emit('workflow/end', first, { stopReason: 'completed' });

  assert.deepEqual(firstRecords, [
    ['tool-workflow/run-start', { runId: 'first', name: 'audit' }],
    ['creator-run-code/workflow-origin', { runId: 'first', callId: 'call-first' }],
    ['tool-workflow/agent-end', { runId: 'first', seq: 1, outcome: 'completed' }],
    ['tool-workflow/run-end', { runId: 'first', stopReason: 'completed' }],
  ]);
  assert.deepEqual(secondRecords, [
    ['tool-workflow/run-start', { runId: 'second', name: 'audit' }],
    ['creator-run-code/workflow-origin', { runId: 'second', callId: 'call-second' }],
    ['tool-workflow/agent-end', { runId: 'second', seq: 1, outcome: 'failed' }],
    ['tool-workflow/run-end', { runId: 'second', stopReason: 'error' }],
  ]);
});

test('releases the pending session when a nested call rejects after workflow/start', async () => {
  const { emit } = fixture();
  const records = [];
  const info = { id: 'orphan', meta: { name: 'audit' } };
  const pending = emit('tools/execute', invocation(records), async () => {
    emit('workflow/start', info);
    throw new Error('workflow crashed');
  });
  await assert.rejects(pending, /workflow crashed/);

  emit('workflow/agent-end', info, { seq: 1, outcome: 'failed' });
  emit('workflow/end', info, { stopReason: 'error' });
  assert.deepEqual(records, [['tool-workflow/run-start', { runId: 'orphan', name: 'audit' }]]);
});

test('releases the pending session when the nested call settles without workflow/end', async () => {
  const { emit } = fixture();
  const records = [];
  const info = { id: 'missing-end', meta: { name: 'audit' } };
  const result = await emit('tools/execute', invocation(records), async () => {
    emit('workflow/start', info);
    return { kind: 'foreground' };
  });
  assert.deepEqual(result, { kind: 'foreground' });

  emit('workflow/agent-end', info, { seq: 1, outcome: 'completed' });
  emit('workflow/end', info, { stopReason: 'completed' });
  assert.deepEqual(records, [['tool-workflow/run-start', { runId: 'missing-end', name: 'audit' }]]);
});

test('records the calling run_code call id as a plugin-owned origin record', () => {
  const { emit } = fixture();
  const records = [];
  const info = { id: 'origin-run', meta: { name: 'audit' } };
  const result = emit('tools/execute', invocation(records, true, { callId: 'call-42' }), () => {
    emit('workflow/start', info);
    emit('workflow/end', info, { stopReason: 'completed' });
    return 'ok';
  });
  assert.equal(result, 'ok');
  assert.deepEqual(records, [
    ['tool-workflow/run-start', { runId: 'origin-run', name: 'audit' }],
    ['creator-run-code/workflow-origin', { runId: 'origin-run', callId: 'call-42' }],
    ['tool-workflow/run-end', { runId: 'origin-run', stopReason: 'completed' }],
  ]);
});

test('recognises a renamed workflow tool by its meta name instead of the tool name', () => {
  const { emit } = fixture();
  const records = [];
  const info = { id: 'renamed', meta: { name: 'audit' } };
  emit('tools/execute', invocation(records, true, { name: 'renamed_workflow' }), () => {
    emit('workflow/start', info);
    return 'renamed';
  });
  assert.deepEqual(records, [['tool-workflow/run-start', { runId: 'renamed', name: 'audit' }]]);
});

test('leaves native records to DSH and contains recording errors with one visible notice', () => {
  const { emit, warnings } = fixture();
  const native = [];
  const info = { id: 'audit-run', meta: { name: 'audit' } };
  emit('tools/execute', invocation(native, false), () => emit('workflow/start', info));
  emit('workflow/end', info, { stopReason: 'completed' });
  assert.deepEqual(native, []);

  const attempts = [];
  const session = { append: (...record) => { attempts.push(record); throw new Error('session closed'); } };
  const exec = invocation([]);
  exec.agent.session = session;
  const result = emit('tools/execute', exec, () => {
    emit('workflow/start', info);
    return 'workflow result';
  });
  emit('workflow/end', info, { stopReason: 'completed' });
  assert.equal(result, 'workflow result');
  assert.equal(warnings.length, 1);
  assert.equal(attempts.length, 2);
  assert.deepEqual(attempts[1], ['creator-run-code/recording-failure', { message: RECORDING_FAILURE_NOTICE }]);

  const second = invocation([]);
  second.agent.session = session;
  emit('tools/execute', second, () => {
    emit('workflow/start', { id: 'second-run', meta: { name: 'audit' } });
    return 'second result';
  });
  assert.equal(warnings.length, 2);
  assert.equal(attempts.filter(([event]) => event === 'creator-run-code/recording-failure').length, 1);
});
