import assert from 'node:assert/strict';
import test from 'node:test';

const React = {
  createElement(type, props, ...children) {
    return { type, props: props ?? null, children };
  },
};

let captured;
globalThis.window = { __ModuleLoader__: { load: (entry) => { captured = entry; } } };
await import('../client.js?client-test=' + Date.now());
delete globalThis.window;

const exported = captured.factory((spec) => {
  if (spec === 'react') return React;
  throw new Error('unexpected require: ' + spec);
});

function fakeCtx() {
  const definitions = [];
  const registrations = [];
  const official = (props) => ({ official: true, props });
  const ctx = {
    uiConversation: { events: { register: (definition) => { definitions.push(definition); return () => {}; } } },
    slots: {
      entriesOfSlot: () => [{ options: { key: 'workflow-run' }, component: official, locale: 'workflowRun', inject: () => ({ openSession() {} }) }],
      inject: (_name, callback) => callback(),
      register: (options, component) => { registrations.push({ options, component }); return () => {}; },
    },
    effect: (callback) => callback(),
  };
  return { ctx, definitions, registrations, official };
}

test('registers the origin and recording-failure definitions plus the workflow-run badge layer', () => {
  assert.equal(captured.id, '@lynn123411/dsh-creator-run-code');
  assert.deepEqual(exported.inject, ['slots', 'uiConversation']);
  const { ctx, definitions, registrations } = fakeCtx();
  exported.apply(ctx);

  assert.deepEqual(definitions.map((definition) => definition.kind), [
    'creator-run-code-workflow-origin',
    'creator-run-code-recording-failure',
  ]);
  const wrapper = registrations.find((entry) => entry.options.key === 'workflow-run');
  assert.equal(wrapper.options.priority, -1);
  assert.equal(wrapper.options.locale, 'workflowRun');
  assert.equal(typeof wrapper.component, 'function');
  assert.ok(registrations.some((entry) => entry.options.key === 'creator-run-code-recording-failure'));
});

test('looks up the call id from the plugin-owned origin record and wires the badge click to inspectCall', () => {
  const { ctx, definitions, registrations, official } = fakeCtx();
  exported.apply(ctx);
  const origin = definitions.find((definition) => definition.kind === 'creator-run-code-workflow-origin');
  const match = origin.match({ type: 'creator-run-code/workflow-origin', data: { runId: 'r1', callId: 'call-1' } });
  assert.deepEqual(match, { id: 'r1', role: 'start' });
  assert.equal(origin.match({ type: 'other' }), null);
  origin.start(undefined, { event: { data: { runId: 'r1', callId: 'call-1' } } });

  const wrapper = registrations.find((entry) => entry.options.key === 'workflow-run').component;
  let inspected;
  const tree = wrapper({ node: { id: 'r1' }, inspectCall: (callId) => { inspected = callId; } });
  const button = tree.children.find((child) => child.type === 'button');
  assert.ok(button, 'origin badge rendered');
  assert.equal(button.children[0], 'run_code');
  button.props.onClick();
  assert.equal(inspected, 'call-1');

  const plain = wrapper({ node: { id: 'unknown' } });
  assert.equal(plain.type, official, 'no badge for a top-level workflow run');
});

test('builds the visible recording-failure node from the session record', () => {
  const { ctx, definitions } = fakeCtx();
  exported.apply(ctx);
  const definition = definitions.find((d) => d.kind === 'creator-run-code-recording-failure');
  const match = definition.match({ type: 'creator-run-code/recording-failure', seq: 3, data: { message: 'boom' } });
  assert.deepEqual(match, { id: '3', role: 'start' });
  const state = definition.start(undefined, { event: { data: { message: 'boom' } } });
  const node = definition.buildViewNode({
    key: 'k', id: '3', state, start: { event: { seq: 3 }, location: {} },
  });
  assert.equal(node.kind, 'creator-run-code-recording-failure');
  assert.equal(node.data.message, 'boom');
});
