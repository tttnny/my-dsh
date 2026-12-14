import assert from 'node:assert/strict';
import * as creator from '../index.js';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { kernelAnchor } from '../build.mjs';

const require = createRequire(kernelAnchor());
const load = name => import(pathToFileURL(require.resolve('@deepseek-ai/' + name)).href);
const { Context } = await load('cordis');
const { default: Tools, defineTool } = await load('dsh-tools');
const { default: SystemPrompt } = await load('dsh-system-prompt');
const ptc = await load('dsh-tool-registry-ptc');
const ctx = new Context();
const image = { type: 'image', attachment: { attachmentId: 'sha256:' + 'a'.repeat(64), mediaType: 'image/png', width: 1, height: 1, bytes: 1 } };
const cuaDescription = 'Run a TypeScript program with the desktop cua global.';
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
  const events = [];
  const agent = { ctx, session: {
    id: 'test', seq: 0, snapshotEvents: () => [], header: { cwd: process.cwd() },
    append: name => events.push(name),
  } };
  ctx.provide('workingDirectory', { get: () => process.cwd(), ensure: () => process.cwd() });
  for (const name of ['cua_run_code', 'workflow']) {
    ctx.tools.register(defineTool({
      name, description: name === 'cua_run_code' ? cuaDescription : 'Run a workflow.', parameters: {},
      output: { schema: { type: 'string' }, render: () => name === 'cua_run_code' ? [image] : [{ type: 'text', text: 'ok' }] },
      execute: async (_, exec) => {
        if (name === 'workflow') {
          const info = { id: 'test', meta: {} };
          ctx.emit('workflow/start', info);
          ctx.emit('workflow/end', info, { stopReason: 'completed' });
          exec.concludeTurn();
        }
        return 'ok';
      },
    }));
  }
  assert.deepEqual(ctx.tools.getAll().map(t => t.name), ['run_code']);
  const { ToolStep } = await load('dsh-tools/pipeline');
  const toolStep = ToolStep.capture(ctx.tools, agent);
  const prompt = await ctx.systemPrompt.assemble({ scope: agent, toolStep });
  assert.equal(prompt.sections.filter(s => s.name === 'creator-run-code:cua').length, 0);
  const sdk = prompt.sections.filter(s => s.name === 'tools:sdk');
  assert.equal(sdk.length, 1);
  assert.ok(sdk[0].text.includes('ask_user_question:'));
  assert.ok(sdk[0].text.includes(cuaDescription), 'tools:sdk carries nested tool descriptions');
  assert.equal(prompt.sections.filter(s => s.name === 'tools:ptc-only').length, 1);

  const code = [
    'await tools.cua_run_code({});',
    'const answer = await tools.ask_user_question({ questions: [{ id: "test", question: "Test?" }] });',
    'const list = await tools.plugin_manager({ action: "list_plugins" });',
    'if (answer.answers[0].id !== "test" || JSON.parse(list).total !== 1) throw Error("unexpected result");',
    'await tools.workflow({});',
  ].join('\n');
  const result = await ctx.tools.execute({
    calls: [{ type: 'tool-call', id: 'test', name: 'run_code', arguments: JSON.stringify({ code, description: 'test' }) }],
    agent, toolStep, signal: new AbortController().signal,
  });
  assert.equal(result.results[0].result.isError, false, JSON.stringify(result.results[0].result));
  assert.equal(result.concluded, true);
  assert.deepEqual(result.additionalContexts[0].content, [image]);
  assert.ok(events.includes('tool-workflow/run-start'));
  assert.ok(events.includes('tool-workflow/run-end'));
  console.log('PTC, questions, plugin listing, screenshot forwarding and nested workflow records OK');
} finally {
  await ctx.fiber.dispose();
}
