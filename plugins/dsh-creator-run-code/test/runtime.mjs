import assert from 'node:assert/strict';
import * as creator from '../index.js';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { kernelAnchor } from '../build.mjs';

const require = createRequire(kernelAnchor());
const load = name => import(pathToFileURL(require.resolve('@deepseek-ai/' + name)).href);
const { Context } = await load('cordis');
const { default: Tools } = await load('dsh-tools');
const { default: SystemPrompt } = await load('dsh-system-prompt');
const ptc = await load('dsh-tool-registry-ptc');
const ctx = new Context();
let childCounter = 0;
try {
  await ctx.plugin((await load('dsh-session-data-persisted')).default);
  await ctx.plugin((await load('dsh-session-projection')).default);
  await ctx.plugin(SystemPrompt);
  await ctx.plugin(Tools);
  for (const name of ['fs-local', 'subprocess-local', 'sandbox-local']) {
    await ctx.plugin((await load('dsh-' + name)).default, {});
  }
  await ctx.plugin((await load('dsh-sandbox-policy')).default, { mode: 'danger-full-access', workspaceRoot: process.cwd() });
  await ctx.plugin((await load('dsh-ptc-runtime-node')).NodePtcRuntime, { executionMode: 'persistent-in-memory' });
  await ctx.plugin(ptc);
  await ctx.plugin(creator);
  ctx.provide('userQuestions', { ask: async () => ({ answers: [{ id: 'test', selected: [] }] }) });
  ctx.provide('pluginManager', { listPlugins: async () => [{ id: 'fixture' }] });
  await ctx.plugin(await load('dsh-tool-ask-user'));
  await ctx.plugin(await load('dsh-plugin-manager/tools'));
  ctx.provide('workingDirectory', { get: () => process.cwd(), ensure: () => process.cwd() });
  await ctx.plugin((await load('dsh-agent')).default);
  await ctx.plugin((await load('dsh-subagent')).default);
  ctx.subagents.registerProvider({
    name: 'spawn',
    capabilities: { agentOptions: true, agentPreset: false, outputSchema: true, depthLimit: true },
    inheritsParentContext: false,
    async start() {
      const id = 'child-' + (++childCounter);
      return {
        id,
        result: Promise.resolve({ output: [{ type: 'text', text: 'WF_CHILD_OK' }], stopReason: 'completed' }),
        dispose: async () => {},
      };
    },
  });
  await ctx.plugin((await load('dsh-workflow-ptc')).default, { provider: 'spawn' });
  await ctx.plugin(await load('dsh-tool-workflow'));

  const events = [];
  const agent = { id: 'test', ctx, session: {
    id: 'test', seq: 0, snapshotEvents: () => [], header: { cwd: process.cwd() },
    append: (name, data) => events.push([name, data]),
  } };
  await ctx.agents.register(agent);
  const { ToolStep } = await load('dsh-tools/pipeline');
  const toolStep = ToolStep.capture(ctx.tools, agent);
  const prompt = await ctx.systemPrompt.assemble({ scope: agent, toolStep });
  const sdk = prompt.sections.filter(s => s.name === 'tools:sdk');
  assert.equal(sdk.length, 1);
  assert.ok(sdk[0].text.includes('ask_user_question:'));
  assert.ok(sdk[0].text.includes('plugin_manager:'));
  assert.ok(sdk[0].text.includes('workflow:'), 'tools:sdk carries the nested workflow tool description');
  assert.equal(prompt.sections.filter(s => s.name === 'tools:ptc-only').length, 1);

  const code = [
    'const answer = await tools.ask_user_question({ questions: [{ id: "test", question: "Test?" }] });',
    'const list = await tools.plugin_manager({ action: "list_plugins" });',
    'if (answer.answers[0].id !== "test" || JSON.parse(list).total !== 1) throw Error("unexpected result");',
    'const run = await tools.workflow({ meta: { name: "smoke", description: "smoke test" }, script: "const reply = await agent(\'Reply with OK\'); return { reply }" });',
    'if (run.kind !== "foreground" || run.agentsStarted !== 1 || run.result.reply !== "WF_CHILD_OK") throw Error("unexpected workflow result: " + JSON.stringify(run));',
  ].join('\n');
  const result = await ctx.tools.execute({
    calls: [{ type: 'tool-call', id: 'test', name: 'run_code', arguments: JSON.stringify({ code, description: 'test' }) }],
    agent, toolStep, signal: new AbortController().signal,
  });
  assert.equal(result.results[0].result.isError, false, JSON.stringify(result.results[0].result));

  const workflowEvents = events.filter(([name]) => name.startsWith('tool-workflow/'));
  assert.deepEqual(workflowEvents.map(([name]) => name), [
    'tool-workflow/run-start',
    'tool-workflow/agent-start',
    'tool-workflow/agent-end',
    'tool-workflow/run-end',
  ]);
  const start = workflowEvents[0][1];
  assert.deepEqual(Object.keys(start).sort(), ['name', 'runId']);
  assert.equal(start.name, 'smoke');
  assert.equal(typeof start.runId, 'string');
  for (const [, data] of workflowEvents.slice(1)) assert.equal(data.runId, start.runId);
  const agentStart = workflowEvents[1][1];
  assert.deepEqual(Object.keys(agentStart).sort(), ['childId', 'label', 'runId', 'seq']);
  assert.equal(agentStart.seq, 1);
  assert.equal(agentStart.label, 'Reply with OK');
  assert.equal(agentStart.childId, 'child-1');
  const agentEnd = workflowEvents[2][1];
  assert.deepEqual(Object.keys(agentEnd).sort(), ['outcome', 'runId', 'seq']);
  assert.equal(agentEnd.seq, 1);
  assert.equal(agentEnd.outcome, 'completed');
  const runEnd = workflowEvents[3][1];
  assert.deepEqual(Object.keys(runEnd).sort(), ['runId', 'stopReason']);
  assert.equal(runEnd.stopReason, 'completed');

  const origin = events.find(([name]) => name === 'creator-run-code/workflow-origin');
  const dispatch = events.find(([name, data]) => name === 'tool/ptc-dispatch-start' && data.name === 'workflow');
  assert.deepEqual(origin[1], { runId: start.runId, callId: dispatch[1].subCallId });
  console.log('PTC, questions, plugin listing and real nested workflow records OK');
} finally {
  await ctx.fiber.dispose();
}
