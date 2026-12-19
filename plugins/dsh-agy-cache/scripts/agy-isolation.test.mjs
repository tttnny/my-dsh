import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { Context } from '@deepseek-ai/cordis';
import { LlmAdapter, LlmRuntime } from '@deepseek-ai/dsh-llm';
import { PiAiAdapter } from '@deepseek-ai/dsh-llm-pi-ai';
import { apply } from '../lib/index.js';
import { toWire, upstream } from './native-modules.mjs';

const { park, takeParked, resultOf, findParkedByCall, fitOf, keptRows, keptReplies, matchesRows, matchesReply, normalizeCallIds, turnOf } = await upstream('index.mjs');
const { mcpToolsOf } = await upstream('tools.mjs');
const route = { provider: 'magpie', model: 'agy-tui/gemini-helium', sessionId: 'same-thread' };
const purpose = 'timeline-report';
const report = { ...route, purpose };
const text = text => ({ type: 'text', text });
const history = [
  { role: 'user', id: 'u1', source: { kind: 'user' }, content: [text('inspect files')] },
  { role: 'assistant', id: 'answer', source: { kind: 'model', ...route }, content: [{ type: 'tool-call', id: 'call', name: 'run_code', arguments: '{}' }] },
  { role: 'tool', id: 'result', source: { kind: 'tool', callId: 'call' }, toolCallId: 'call', isError: false, content: [text('file list')] },
];
const messages = [...history, { role: 'user', content: [text('Write a Timeline report')] }];
const tools = [{ name: 'run_code', description: 'Run code', parameters: { type: 'object', properties: {} } }];

function harness(options = {}) {
  const ctx = new Context();
  const session = { id: route.sessionId, seq: 1 };
  ctx.provide('agents', { get: id => id === session.id ? { session, model: { current: () => ({ ...route, reasoningEffort: 'high' }) } } : undefined });
  ctx.provide('logger', { warn: msg => assert.fail(msg) });
  apply(ctx, options);
  return ctx;
}

function prepare(ctx, request, headers = new Headers()) {
  return ctx.waterfall('llm-pi-ai/request-headers', Object.freeze(request), headers, () => headers);
}

test('主请求与压缩共享稳定会话头，全部后台 purpose 各自隔离，不破坏显式头和其他模型', () => {
  const ctx = harness();
  const session = (options, init) => prepare(ctx, options, new Headers(init)).get('x-magpie-session');
  const main = session(route);
  const compact = session({ ...route, purpose: 'compaction' });
  const timeline = session(report);
  const title = session({ ...route, purpose: 'session-title' });
  const review = session({ ...route, purpose: 'auto-review' });
  assert.ok(main && main.startsWith('dsh-main-') && !main.includes(route.sessionId));
  assert.equal(compact, main);
  assert.equal(session(route), main);
  assert.notEqual(session({ ...route, sessionId: 'other' }), main);
  assert.ok(timeline && timeline.startsWith('dsh-timeline-') && !timeline.includes(route.sessionId));
  assert.equal(session(report), timeline);
  assert.equal(new Set([main, timeline, title, review]).size, 4);
  const preset = { 'X-Magpie-Session': 'original', 'X-Magpie-Effort': 'high', 'X-Additional': 'preserved' };
  assert.equal(session(route, preset), 'original');
  assert.equal(session({ ...route, purpose: 'compaction' }, preset), 'original');
  const isolatedFromPreset = prepare(ctx, report, new Headers({ ...preset, 'X-Magpie-Conversation': 'conv-1' }));
  assert.notEqual(isolatedFromPreset.get('x-magpie-session'), 'original');
  assert.equal(isolatedFromPreset.has('x-magpie-conversation'), false);
  assert.equal(isolatedFromPreset.get('x-additional'), 'preserved');
  assert.equal(isolatedFromPreset.get('x-magpie-effort'), 'high');
  for (const input of [{ ...report, model: 'codex/gpt' }, { ...report, provider: 'other' }, { ...report, model: 'group/agy-tui' }]) {
    assert.deepEqual([...prepare(ctx, input, new Headers(preset))], [...new Headers(preset)]);
    assert.equal(prepare(ctx, input).has('x-magpie-session'), false);
  }
  const noAffinity = harness({ sessionAffinity: false });
  assert.equal(prepare(noAffinity, route).has('x-magpie-session'), false);
  assert.ok(prepare(noAffinity, report).get('x-magpie-session')?.startsWith('dsh-timeline-'));
});

test('上游真实工具交接中同作用域会误认，独立报告无法按调用 ID 或参数取走等待记录', () => {
  const ctx = harness();
  const scope = value => value ? createHash('sha256').update(JSON.stringify(['', value, ''])).digest('hex') : '';
  const main = scope(prepare(ctx, route).get('x-magpie-session') || '');
  const separate = scope(prepare(ctx, report).get('x-magpie-session') || '');
  assert.notEqual(main, separate);
  const call = { id: 'call_real_1', name: 'run_code', arguments: { path: 'src/index.ts' } };
  const openAiTools = [{ type: 'function', function: tools[0] }];
  const turn = { home: '/tmp/agy-isolation-home', scope: main, ended: false,
    fit: fitOf(route.model.slice(8), mcpToolsOf({ tools: openAiTools })), messages: [{ role: 'user', content: 'inspect files' }] };
  park([call], turn);
  const key = turn.parkedKey;
  try {
    assert.notEqual(turn.fit, fitOf(route.model.slice(8), mcpToolsOf({})));
    for (const id of [call.id, 'renamed_call_id']) {
      const request = [
        { role: 'user', content: 'inspect files' },
        { role: 'assistant', content: '', tool_calls: [{ id, type: 'function', function: { name: call.name, arguments: JSON.stringify(call.arguments) } }] },
        { role: 'tool', tool_call_id: id, content: 'file list' },
        { role: 'user', content: 'Write a Timeline report' },
      ];
      const { tool, at } = resultOf(request);
      const lookup = tag => findParkedByCall(turn.home, tag, request, [tool], at);
      assert.equal(lookup(main)?.entry.turn, turn);
      assert.equal(lookup(separate) === null, true);
    }
    assert.equal(takeParked(JSON.stringify([turn.home, separate, call.id])), null);
    assert.equal(takeParked(key)?.turn, turn);
    assert.equal(turn.ended, false);
  } finally { takeParked(key); }
});

test('原生 Pi 适配器在传输层隔离主线程与报告会话，主线程历史与推理档位保持一致', async () => {
  const ctx = harness();
  const sent = [];
  const model = { id: route.model, name: 'test', api: 'openai-completions', provider: route.provider, baseUrl: 'https://test.invalid/v1',
    reasoning: true, input: ['text'], contextWindow: 128000, maxTokens: 8192 };
  const piProvider = { id: route.provider, name: 'test', auth: { apiKey: { name: 'offline', resolve: async () => ({ source: 'offline', auth: {} }) } }, getModels: () => [model],
    async *streamSimple(_, context, options) {
      sent.push({ context, options });
      yield { type: 'text_start', contentIndex: 0 };
      yield { type: 'text_delta', contentIndex: 0, delta: 'ok' };
      yield { type: 'text_end', contentIndex: 0, content: 'ok' };
      yield { type: 'done', message: { role: 'assistant', api: model.api, provider: route.provider, model: route.model, content: [text('ok')],
        usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2 }, stopReason: 'stop' } };
    } };
  const profiles = new Map([[route.provider, { piProvider, modelErrors: new Map(), configuredMaxTokens: new Map(), streamIdleTimeoutMs: 4000 }]]);
  const adapter = new PiAiAdapter({ profiles: () => profiles, resolveApiKey: async () => 'offline',
    prepareHeaders: (meta, headers) => prepare(ctx, meta, headers) });
  const llm = new LlmRuntime(ctx);
  llm.registerAdapter([route.provider], adapter);
  const signal = new AbortController().signal;
  for (const options of [{ ...route, tools, messages: history }, { ...report, messages }, { ...route, tools, messages: history }]) {
    const call = await llm.prepareCall({ provider: route.provider, model: route.model, reasoningEffort: 'high' }, signal);
    const result = await Array.fromAsync(call.stream({ ...options, ...call.config, signal }));
    assert.equal(result.at(-1).reason.kind, 'stop', result.at(-1).reason.failure?.message);
  }
  assert.equal(sent.length, 3);
  const [before, background, after] = sent;
  assert.deepEqual(before.context, after.context);
  assert.deepEqual(background.context.messages.slice(0, -1), before.context.messages.filter(m => !m.toolsAdded));
  assert.equal(background.context.tools, undefined);
  assert.equal((before.context.tools || before.context.messages[0].toolsAdded)[0].name, 'run_code');
  for (const call of sent) {
    assert.equal(call.options.sessionId, route.sessionId);
    assert.equal(call.options.reasoning, 'high');
  }
  assert.equal(before.options.headers['x-magpie-session'], after.options.headers['x-magpie-session']);
  assert.ok(before.options.headers['x-magpie-session'].startsWith('dsh-main-'));
  assert.ok(background.options.headers['x-magpie-session'].startsWith('dsh-timeline-'));
  assert.notEqual(before.options.headers['x-magpie-session'], background.options.headers['x-magpie-session']);
});

test('独立报告会话内多轮增量续接命中真实 agy-tui carriedOn，汇总/修复/压缩自动隔离或重置', async () => {
  const ctx = harness();
  const seen = [];
  let replyIndex = 0;
  let failOverflowOnce = false;
  const llm = new LlmRuntime(ctx);
  llm.registerAdapter([route.provider], new class extends LlmAdapter {
    async resolveModel(provider, id) { return { provider, id, name: id, context: { contextWindow: 128000 } }; }
    async *stream(opts) {
      seen.push(opts);
      if (failOverflowOnce) {
        failOverflowOnce = false;
        yield { type: 'finish', reason: { kind: 'error', failure: { code: 'CONTEXT_WINDOW_EXCEEDED', message: 'overflow' } } };
        return;
      }
      const answer = JSON.stringify({ progress: [`report-${++replyIndex}`], uncertainties: [], userActions: [] });
      yield { type: 'text-delta', index: 0, text: answer };
      yield { type: 'usage', usage: { inputTokens: 100, outputTokens: 20, totalTokens: 120 } };
      yield { type: 'finish', reason: { kind: 'stop' } };
    }
  }());
  const ask = async (msgs, extra = {}) => {
    const chunks = await Array.fromAsync(llm.stream({ ...report, messages: msgs, ...extra }));
    return { chunks, sent: seen.at(-1) };
  };
  const q1 = { role: 'user', content: [text('Write a Timeline report for T0..T1')] };
  const r1 = await ask([...history, q1]);
  assert.equal(r1.sent.messages.length, history.length + 1);
  assert.equal(r1.chunks.find(c => c.type === 'usage').usage.cacheReadTokens, 0);
  const ans1 = r1.chunks.find(c => c.type === 'text-delta').text;
  const r1Wire = toWire(r1.sent.messages);
  const kept1 = { ...keptRows(normalizeCallIds(r1Wire), [ans1]), ...keptReplies([ans1]) };
  const rollup = await ask([{ role: 'user', content: [text('Combine child reports')] }], { system: 'style' });
  assert.equal(rollup.sent.messages.length, 1);
  const delta2 = [
    { role: 'assistant', id: 'a2', source: { kind: 'model', ...route }, content: [text('Completed step 1')] },
    { role: 'user', id: 'u2', source: { kind: 'user' }, content: [text('Now step 2')] },
    { role: 'assistant', id: 'a3', source: { kind: 'model', ...route }, content: [{ type: 'tool-call', id: 'call2', name: 'run_code', arguments: '{"x":2}' }] },
    { role: 'tool', id: 't2', source: { kind: 'tool', callId: 'call2' }, toolCallId: 'call2', isError: false, content: [text('res2')] },
  ];
  const q2 = { role: 'user', content: [text('Write a Timeline report for T1..T2')] };
  const rawR2 = [...history, ...delta2, q2];
  const rawR2Norm = normalizeCallIds(toWire(rawR2));
  assert.equal(matchesRows(kept1, rawR2Norm.slice(0, history.length)), false);
  const r2 = await ask(rawR2);
  const r2Wire = toWire(r2.sent.messages);
  const r2Norm = normalizeCallIds(r2Wire);
  const anchor1 = history.length + 1;
  assert.equal(matchesRows(kept1, r2Norm.slice(0, anchor1)), true);
  assert.equal(matchesReply(kept1, r2Norm[anchor1].content), true);
  assert.ok(Buffer.byteLength(turnOf(r2Wire.slice(anchor1 + 1), Infinity).prompt) < 180_000);
  const ans2 = r2.chunks.find(c => c.type === 'text-delta').text;
  const kept2 = { ...keptRows(r2Norm, [ans2]), ...keptReplies([ans2]) };
  const delta3 = [{ role: 'assistant', id: 'a4', source: { kind: 'model', ...route }, content: [text('Step 2 finished')] }];
  const q3 = { role: 'user', content: [text('Write a Timeline report for T2..T3')] };
  const r3 = await ask([...history, ...delta2, ...delta3, q3]);
  const r3Norm = normalizeCallIds(toWire(r3.sent.messages));
  const anchor2 = r2.sent.messages.length;
  assert.equal(matchesRows(kept2, r3Norm.slice(0, anchor2)), true);
  assert.equal(matchesReply(kept2, r3Norm[anchor2].content), true);
  failOverflowOnce = true;
  const countBefore = seen.length;
  const r4 = await ask([...history, ...delta2, ...delta3, { role: 'user', content: [text('Write T3..T4')] }]);
  assert.equal(seen.length, countBefore + 2);
  assert.equal(r4.chunks.at(-1).reason.kind, 'stop');
  assert.equal(r4.sent.messages.length, history.length + delta2.length + delta3.length + 1);
  const compacted = [{ role: 'user', id: 'cp', source: { kind: 'compact-checkpoint' }, content: [text('summary')] }, ...delta3, q3];
  const r5 = await ask(compacted);
  assert.equal(r5.sent.messages.length, compacted.length);
  const repair = await ask([{ role: 'user', content: [text('Repair the draft to meet the format and writing rules.\n\nValidation issue:\ninvalid json')] }], { system: 'style' });
  assert.equal(repair.sent.messages.length, 1);
  const afterRepair = await ask([...compacted.slice(0, -1), { role: 'assistant', id: 'a5', source: { kind: 'model', ...route }, content: [text('Post repair step')] }, { role: 'user', content: [text('Write report after repair')] }]);
  assert.equal(afterRepair.sent.messages.length, compacted.length + 1);
  assert.equal(afterRepair.sent.messages.some(m => m.id?.startsWith('timeline-report-')), false);
  const hugeSys = { role: 'system', content: [text('System SDK ' + 'x'.repeat(42000))] };
  const hugeHistory = [
    hugeSys,
    { role: 'user', id: 'ug', source: { kind: 'user' }, content: [text('Primary goal: eliminate timeline cold reads')] },
    { role: 'user', id: 'ur', source: { kind: 'runtime-context' }, content: [text('<system-reminder>boilerplate</system-reminder>')] },
    ...Array.from({ length: 40 }, (_, i) => [
      { role: 'assistant', source: { kind: 'model', ...route }, content: [{ type: 'tool-call', id: `hc-${i}`, name: 'run_code', arguments: JSON.stringify({ description: `Analyze step ${i}`, code: 'a'.repeat(1200) }) }] },
      { role: 'tool', source: { kind: 'tool', callId: `hc-${i}` }, toolCallId: `hc-${i}`, isError: false, content: [text(`step ${i} log ` + 'z'.repeat(4000))] },
    ]).flat(),
  ];
  const hugeCtx = harness();
  const hugeSent = [];
  const hugeLlm = new LlmRuntime(hugeCtx);
  let hReply = 0;
  hugeLlm.registerAdapter([route.provider], new class extends LlmAdapter {
    async resolveModel(provider, id) { return { provider, id, name: id, context: { contextWindow: 512000 } }; }
    async *stream(opts) {
      hugeSent.push(opts);
      const ans = JSON.stringify({ progress: [`digest-${++hReply}`], uncertainties: [], userActions: [] });
      yield { type: 'text-delta', index: 0, text: ans };
      yield { type: 'finish', reason: { kind: 'stop' } };
    }
  }());
  const askHuge = async msgs => {
    const chunks = await Array.fromAsync(hugeLlm.stream({ ...report, messages: msgs }));
    return { chunks, sent: hugeSent.at(-1), ans: chunks.find(c => c.type === 'text-delta').text };
  };
  const hr1 = await askHuge([...hugeHistory, q1]);
  assert.equal(hr1.sent.messages.length, 1);
  assert.ok(typeof hr1.sent.system === 'string' && Buffer.byteLength(hr1.sent.system) < 512);
  assert.ok(Buffer.byteLength(hr1.sent.messages[0].content[0].text) <= 22000);
  assert.ok(hr1.sent.messages[0].content[0].text.includes('Primary goal: eliminate timeline cold reads'));
  assert.equal(hr1.sent.messages[0].content[0].text.includes('boilerplate'), false);
  const hr1Wire = [{ role: 'system', content: hr1.sent.system }, ...toWire(hr1.sent.messages)];
  const hKept1 = { ...keptRows(normalizeCallIds(hr1Wire), [hr1.ans]), ...keptReplies([hr1.ans]) };
  const hugeDelta = Array.from({ length: 45 }, (_, i) => [
    { role: 'assistant', source: { kind: 'model', ...route }, content: [{ type: 'tool-call', id: `hd-${i}`, name: 'run_code', arguments: JSON.stringify({ description: `Delta step ${i}`, code: 'b'.repeat(1200) }) }] },
    { role: 'tool', source: { kind: 'tool', callId: `hd-${i}` }, toolCallId: `hd-${i}`, isError: false, content: [text(`delta ${i} ` + 'w'.repeat(4500))] },
  ]).flat();
  const hr2 = await askHuge([...hugeHistory, ...hugeDelta, q2]);
  assert.equal(hr2.sent.messages.length, 3);
  const hr2Wire = [{ role: 'system', content: hr2.sent.system }, ...toWire(hr2.sent.messages)];
  const hr2Norm = normalizeCallIds(hr2Wire);
  assert.equal(matchesRows(hKept1, hr2Norm.slice(0, 2)), true);
  assert.equal(matchesReply(hKept1, hr2Norm[2].content), true);
  assert.ok(Buffer.byteLength(turnOf(hr2Wire.slice(3), Infinity).prompt) <= 12000);
  let chainSnap = [...hugeHistory, ...hugeDelta];
  for (let step = 3; step <= 8; step++) {
    chainSnap = [...chainSnap, { role: 'assistant', source: { kind: 'model', ...route }, content: [text(`chain progress ${step}`)] }];
    const nextR = await askHuge([...chainSnap, { role: 'user', content: [text(`Write report #${step}`)] }]);
    assert.equal(nextR.sent.messages.length, step * 2 - 1);
  }
  chainSnap = [...chainSnap, { role: 'assistant', source: { kind: 'model', ...route }, content: [text('chain reset after limit 8')] }];
  const afterLimit = await askHuge([...chainSnap, { role: 'user', content: [text('Write report #9')] }]);
  assert.equal(afterLimit.sent.messages.length, 1);
  assert.ok(afterLimit.sent.messages[0].content[0].text.includes('chain reset after limit 8'));
  const disabled = harness({ continueReports: false, reportBytes: 0 });
  const offSeen = [];
  const offLlm = new LlmRuntime(disabled);
  offLlm.registerAdapter([route.provider], new class extends LlmAdapter {
    async resolveModel(provider, id) { return { provider, id, name: id }; }
    async *stream(opts) { offSeen.push(opts.messages.length); yield { type: 'text-delta', index: 0, text: 'ok' }; yield { type: 'finish', reason: { kind: 'stop' } }; }
  }());
  await Array.fromAsync(offLlm.stream({ ...report, messages: [...history, q1] }));
  await Array.fromAsync(offLlm.stream({ ...report, messages: rawR2 }));
  assert.deepEqual(offSeen, [history.length + 1, rawR2.length]);
});

test('同一批工具结果先给主线程，收到首个内容后即可报告，无需等主线程结束', async () => {
  const ctx = harness();
  const order = [];
  let firstContent;
  let finishMain;
  const ready = new Promise(resolve => { firstContent = resolve; });
  const done = new Promise(resolve => { finishMain = resolve; });
  ctx.on('llm/stream', request => {
    order.push(request.purpose || 'main');
    return (async function* () {
      if (!request.purpose) {
        yield { type: 'usage', usage: { inputTokens: 1, outputTokens: 0, totalTokens: 1 } };
        yield { type: 'block-start', index: 0, blockType: 'text' };
        yield { type: 'text-delta', index: 0, text: '' };
        await ready;
        yield { type: 'text-delta', index: 0, text: 'working' };
        await done;
      }
      yield { type: 'finish', reason: { kind: 'stop' } };
    })();
  });
  const llm = new LlmRuntime(ctx);
  const mainStream = llm.stream({ ...route, tools, messages: history });
  const background = Array.fromAsync(llm.stream({ ...report, messages }));
  const main = Array.fromAsync(mainStream);
  await new Promise(resolve => setTimeout(resolve, 15));
  assert.deepEqual(order, ['main']);
  firstContent();
  await background;
  assert.deepEqual(order, ['main', purpose]);
  finishMain();
  await main;
});

test('接管前取消报告不会影响主线程，主请求中止后不会放行正在等的报告', async () => {
  const ctx = harness();
  let releaseMain;
  let failMain = false;
  const starts = [];
  ctx.on('llm/stream', request => {
    starts.push(request.purpose || 'main');
    return (async function* () {
      if (!request.purpose) {
        await new Promise(resolve => { releaseMain = resolve; });
        if (failMain) { yield { type: 'finish', reason: { kind: 'error', failure: { code: 'DOWN', message: 'down' } } }; return; }
        yield { type: 'text-delta', index: 0, text: 'ok' };
      }
      yield { type: 'finish', reason: { kind: 'stop' } };
    })();
  });
  const llm = new LlmRuntime(ctx);
  const main = Array.fromAsync(llm.stream({ ...route, tools, messages: history }));
  const cancel = new AbortController();
  const aborted = Array.fromAsync(llm.stream({ ...report, messages, signal: cancel.signal }));
  cancel.abort(new Error('report cancelled'));
  await assert.rejects(aborted, /report cancelled/);
  releaseMain();
  assert.equal((await main).at(-1).reason.kind, 'stop');
  assert.deepEqual(starts, ['main']);
  failMain = true;
  const failed = Array.fromAsync(llm.stream({ ...route, tools, messages: history }));
  const waiting = Array.fromAsync(llm.stream({ ...report, messages }));
  releaseMain();
  assert.equal((await failed).at(-1).reason.kind, 'error');
  await assert.rejects(waiting, /handoff did not complete/);
  assert.deepEqual(starts, ['main', 'main']);
});

test('工具 schema 键序规范化消除 Magpie Go 重编码（max_completion_tokens > 65536）导致的 agy-tui fitOf 失配', async () => {
  const sortKeys = value => {
    if (Array.isArray(value)) return value.map(sortKeys);
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.keys(value).sort().map(k => [k, sortKeys(value[k])]));
  };
  const unsortedTool = {
    name: 'run_code',
    description: 'Execute TypeScript program',
    parameters: {
      type: 'object',
      properties: {
        code: { type: 'string', description: 'Program source' },
        description: { type: 'string', description: 'Short summary' },
      },
      required: ['code', 'description'],
      additionalProperties: false,
    },
  };
  const toWireBody = list => ({
    tools: list.map(t => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } })),
  });
  const rawBody = toWireBody([unsortedTool]);
  const goRemarshaledBody = sortKeys(rawBody);
  assert.notEqual(fitOf(route.model, mcpToolsOf(rawBody)), fitOf(route.model, mcpToolsOf(goRemarshaledBody)));
  const ctx = harness();
  const seen = [];
  const llm = new LlmRuntime(ctx);
  llm.registerAdapter([route.provider], new class extends LlmAdapter {
    async resolveModel(provider, id) { return { provider, id, name: id }; }
    async *stream(opts) { seen.push(opts); yield { type: 'finish', reason: { kind: 'stop' } }; }
  }());
  await Array.fromAsync(llm.stream({ ...route, tools: [unsortedTool], messages: history }));
  const canonicalBody = toWireBody(seen.at(-1).tools);
  assert.equal(fitOf(route.model, mcpToolsOf(canonicalBody)), fitOf(route.model, mcpToolsOf(sortKeys(canonicalBody))));
});
