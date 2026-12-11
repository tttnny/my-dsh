import assert from 'node:assert/strict';
import test from 'node:test';
import { creatorToolRegistry, renderCreatorSdk } from '../registry.js';

function fixture() {
  const available = new Map();
  const native = {
    register: tool => available.set(tool.name, tool),
    get: (name, scope) => available.get(scope)?.get(name),
    getAll: scope => [...(available.get(scope)?.values() ?? [])],
  };
  const runCode = { name: 'run_code' };
  let bindings;
  const program = {
    include: source => { bindings = source; },
    get: name => name === runCode.name ? runCode : undefined,
    getAll: () => [runCode],
  };
  const registry = creatorToolRegistry(program, native);
  const setTools = (scope, tools) => available.set(scope, new Map(tools.map(tool => [tool.name, tool])));
  return { registry, bindings, setTools };
}

test('routes long or interactive tools directly only when visible to the current Agent', () => {
  const { registry, bindings, setTools } = fixture();
  const install = { name: 'plugin_manager' };
  const ask = { name: 'ask_user_question' };
  const plan = { name: 'exit_plan_mode' };
  const workflow = { name: 'workflow' };
  setTools('creator', [ask, workflow, install]);
  setTools('child', [workflow]);

  assert.deepEqual(registry.getAll('creator').map(tool => tool.name), ['run_code', ask.name, install.name]);
  assert.deepEqual(registry.getAll('child').map(tool => tool.name), ['run_code']);
  assert.equal(registry.get(install.name, 'creator'), install);
  assert.equal(registry.get(install.name, 'child'), undefined);
  assert.equal(registry.get(workflow.name, 'creator'), undefined);
  assert.equal(bindings.get(install.name, 'creator'), undefined);
  assert.deepEqual(bindings.getAll('creator'), [workflow]);
  assert.equal(bindings.get(workflow.name, 'creator'), workflow);

  setTools('creator', [plan, workflow, ask, install]);
  assert.equal(registry.get(plan.name, 'creator'), plan);
  assert.equal(bindings.get(plan.name, 'creator'), undefined);
});

test('adapts the CUA instructions while preserving the binding identity', () => {
  const { bindings, setTools } = fixture();
  const description = 'Operate apps. Call other session tools directly outside cua_run_code. Inspect returned images.';
  const cua = { name: 'cua_run_code', description, execute: () => 'fixture' };
  setTools('creator', [cua]);

  assert.equal(bindings.get(cua.name, 'creator'), cua);
  assert.equal(bindings.getAll('creator')[0], cua);
  const sdk = renderCreatorSdk(description);
  assert.match(sdk, /Call this binding from run_code/);
  assert.match(sdk, /Inspect returned images/);
  assert.doesNotMatch(sdk, /Call other session tools directly/);
});
