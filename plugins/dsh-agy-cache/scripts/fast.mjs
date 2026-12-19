import assert from 'node:assert/strict';
import { test } from 'node:test';
import { upstream } from './native-modules.mjs';
import { buildReportDigest, continuationBytes, DEFAULT_REPORT_BYTES, INPUT_BYTES, reportDeltaBudget } from '../src/reports.ts';
import { compactBeforeInput, pressureLimits } from '../src/pressure.ts';
import { canonicalizeToolHistory, canonicalizeTools, createToolSchemaCache, edge, referenceBounds } from '../src/requests.ts';
import { scopedSessionHeader } from '../src/session-scope.ts';
import { diagnose } from './diagnose.mjs';

const text = text => ({ type: 'text', text });
const user = value => ({ role: 'user', content: [text(value)] });
const tool = { role: 'assistant', content: [{ type: 'tool-call', id: 'call-A', name: 'run_code', arguments: '{"task":"🧪"}' }] };
const reply = { role: 'tool', toolCallId: 'call-A', content: [text('结果'), text('✓')] };
const head = [user(' 日期 '), tool, reply];
const rendered = `User: 日期\n\nTool: [result of the assistant's call run_code {"task":"🧪"} (call-A)]\n结果\n✓`;

test('按实际角色、参数、工具 ID、图片与 Unicode 字节计算续接上限', () => {
  assert.equal(continuationBytes(head), Buffer.byteLength(rendered));
  assert.equal(continuationBytes([user(' 中文 ')]), 6);
  for (const delta of [-1, 0, 1]) {
    const pad = 'a'.repeat(INPUT_BYTES + delta - Buffer.byteLength(rendered + '\n\nUser: '));
    assert.equal(continuationBytes([...head, user(pad)]), INPUT_BYTES + delta);
  }
  const withImg = [{ role: 'user', content: [text('看图'), { type: 'image', attachment: { attachmentId: 'img-1', width: 10, height: 10 } }] }];
  assert.ok(Number.isFinite(continuationBytes(withImg)));
  assert.equal(continuationBytes([tool]), Infinity);
  assert.equal(continuationBytes([{ role: 'user', content: [{ type: 'file' }] }]), Infinity);
  assert.equal(continuationBytes([{ role: 'system', content: [text('sys')] }, user('hi')]), Infinity);
});

test('会话头策略：主与压缩共享稳定标识，后台 purpose 全隔离，保留显式头', () => {
  const route = { provider: 'magpie', model: 'agy-tui/gemini-4-neon', sessionId: 'sess-1' };
  const main = scopedSessionHeader(route, null, true);
  const compact = scopedSessionHeader({ ...route, purpose: 'compaction' }, null, true);
  const report = scopedSessionHeader({ ...route, purpose: 'timeline-report' }, null, true);
  const title = scopedSessionHeader({ ...route, purpose: 'session-title' }, null, true);
  assert.ok(main && main.startsWith('dsh-main-') && !main.includes('sess-1'));
  assert.equal(compact, main);
  assert.ok(report && report.startsWith('dsh-timeline-') && report !== main);
  assert.ok(title && title.startsWith('dsh-bg-') && title !== main && title !== report);
  assert.equal(scopedSessionHeader(route, 'custom-header', true), undefined);
  assert.equal(scopedSessionHeader(route, null, false), undefined);
  assert.ok(scopedSessionHeader({ ...route, purpose: 'timeline-report' }, 'custom-header', false)?.startsWith('dsh-timeline-'));
  assert.equal(scopedSessionHeader({ ...route, model: 'group/agy-tui' }, null, true), undefined);
});

test('O(budget) UTF-8 切边与超大 JSON 尾校验在多字节与 2MB 文本上精确无乱码', () => {
  const sample = '头'.repeat(200_000) + '🧪'.repeat(50_000) + 'a'.repeat(400_000) + '尾'.repeat(200_000);
  const start = performance.now();
  const left = edge(sample, 60_000, false);
  const right = edge(sample, 40_000, true);
  const elapsed = performance.now() - start;
  assert.ok(elapsed < 100, `edge took ${elapsed}ms`);
  assert.ok(Buffer.byteLength(left) <= 60_000 && left.isWellFormed());
  assert.ok(Buffer.byteLength(right) <= 40_000 && right.isWellFormed());
  assert.equal(edge('🧪' + 'a'.repeat(49_999), 50_000, true), 'a'.repeat(49_999));
  assert.equal(edge('a' + '🧪' + 'a'.repeat(49_999), 50_000, true), 'a'.repeat(49_999));
  const nonJson = '问题\n{' + 'x'.repeat(200_000) + ' not json';
  assert.equal(referenceBounds(nonJson), undefined);
  const goodJson = '问题\n' + JSON.stringify({ data: 'x'.repeat(200_000) });
  assert.ok(referenceBounds(goodJson));
});

test('512K、640K、768K 容量，输出预留与明确保留量', () => {
  const policy = { thresholdRatio: 0.8, headroomTokens: 65536, retainRatio: 0.16 };
  for (const window of [512000, 640000, 768000]) {
    const result = pressureLimits(window, 8192, policy);
    assert.equal(result.threshold, window * 0.8);
    assert.equal(result.retain, Math.floor((window - 8192) * 0.16));
  }
  assert.equal(pressureLimits(512000, 65536, policy).threshold, 380928);
  assert.equal(pressureLimits(512000, 8192, { ...policy, retainTokens: 420000 }), undefined);
});

test('复现分支输入，在模型调用前判断新一轮是否越界', async () => {
  const route = { provider: 'magpie', model: 'agy-tui/gemini-4-hydrogen' };
  const input = { role: 'user', source: { kind: 'user' }, content: [text('x'.repeat(193953))] };
  const answer = { role: 'assistant', source: { ...route, kind: 'model' }, content: [text('completed')] };
  const config = { auto: true, thresholdRatio: 0.8, headroomTokens: 65536, retainRatio: 0.16, modelPolicies: [] };
  for (const [capacity, reason] of [[512000, 'cross'], [640000, 'below'], [768000, 'below'], [512000, 'tool'], [512000, 'changed'], [512000, 'cancel'], [512000, 'other']]) {
    const abort = new AbortController();
    const history = [user('system'), input, answer, input, answer, input, answer];
    history[0].role = 'system';
    if (reason === 'tool') history[6] = { ...answer, content: tool.content };
    if (reason === 'other') history[6] = { ...answer, source: { ...answer.source, model: 'other' } };
    const session = { seq: 8, surface: { nodes: history.map((_, i) => i), contentGeneration: 4 }, requestHeader: () => ({ config: route }), deriveMessages: () => history };
    const calls = [];
    const serviceFor = () => ({ config, compactRegion: async (start, end) => calls.push([start, end]) });
    const ctx = { get: k => k === 'agentPresets' ? { serviceFor } : undefined, tokenMeter: {
      estimateMessage: m => 8 + Math.ceil(m.content[0].text.length / 4),
      measure: () => ({ totalTokens: 373861, nodes: history.map((_, seq) => ({ seq, tokens: 50000 })) }),
    }, llm: { resolveModelInfo: async () => {
      if (reason === 'changed') session.seq++;
      if (reason === 'cancel') abort.abort();
      return { context: { contextWindow: capacity } };
    } } };
    await compactBeforeInput(ctx, { session }, [input], abort.signal);
    assert.deepEqual(calls, reason === 'cross' ? [[1, 4]] : []);
  }
  const callsMid = [];
  const midHistory = [user('system'), input, answer, input, answer, input, answer];
  midHistory[0].role = 'system';
  const midSession = { seq: 8, surface: { nodes: midHistory.map((_, i) => i), contentGeneration: 4 }, requestHeader: () => ({ config: route }), deriveMessages: () => midHistory };
  const midCtx = {
    get: name => name === 'compaction' ? { config, compactRegion: async (s, e) => callsMid.push([s, e]) } : undefined,
    tokenMeter: { estimateMessage: () => 170000, measure: () => ({ totalTokens: 250000, nodes: midHistory.map((_, i) => ({ seq: i, tokens: 45000 })) }) },
    llm: { resolveModelInfo: async () => ({ context: { contextWindow: 512000 } }) },
  };
  await compactBeforeInput(midCtx, { session: midSession }, [input], new AbortController().signal);
  assert.deepEqual(callsMid, [[1, 4]]);
});

test('原始生成回归，两次调用时识别先命中随后归零的上报', () => {
  const raw = [{ input: 57382, read: 0, output: 1178 }, { input: 57730, read: 57383, output: 394 }, { input: 115545, read: 0, output: 158 }];
  const rows = [raw[0], { ...raw[2], output: 552 }];
  assert.equal(diagnose(rows, raw).hiddenHits, 1);
  assert.equal(diagnose(rows, raw).rows[1].reportedRead, 0);
  assert.equal(diagnose([raw[0]], [raw[0]]).hiddenHits, 0);
  assert.throws(() => diagnose(rows, raw.slice(0, 2)), /Unmatched/);
  const z = { input: 2, read: 0, output: 0 };
  assert.throws(() => diagnose([z, z], [z, z, z]), /Ambiguous/);
  assert.throws(() => diagnose([z], [{ ...z, read: -1 }]), /Invalid/);
});

test('时间线报告摘要严守字节预算，剥离系统提醒并保留目标、错误与最新进展', () => {
  const big = [
    { role: 'system', content: [text('You are an AI agent.\n' + 'SDK'.repeat(15000))] },
    { role: 'user', id: 'u1', source: { kind: 'user' }, content: [text('目标：消除 agy-tui 高冷读')] },
    { role: 'user', id: 'rem', source: { kind: 'runtime-context' }, content: [text('<system-reminder>\nAGENTS.md 样板 ' + '规则'.repeat(2000) + '\n</system-reminder>')] },
    ...Array.from({ length: 60 }, (_, i) => [
      { role: 'assistant', content: [{ type: 'tool-call', id: `c${i}`, name: 'run_code', arguments: JSON.stringify({ description: `步骤 ${i}`, code: 'x'.repeat(800) }) }] },
      { role: 'tool', toolCallId: `c${i}`, isError: i === 20, content: [text(`输出 ${i} ` + '🧪测'.repeat(500))] },
    ]).flat(),
    { role: 'assistant', content: [text('最终结论：21/21 检查全通')] },
  ];
  const digest = buildReportDigest(big, DEFAULT_REPORT_BYTES, 'Record:');
  assert.ok(Buffer.byteLength(digest) <= DEFAULT_REPORT_BYTES);
  assert.ok(digest.isWellFormed());
  assert.ok(digest.includes('目标：消除 agy-tui 高冷读'));
  assert.ok(digest.includes('最终结论：21/21 检查全通'));
  assert.ok(digest.includes('ERROR'));
  assert.equal(digest.includes('AGENTS.md 样板'), false);
  assert.equal(digest.includes('SDKSDKSDK'), false);
  const interleaved = [];
  for (let i = 0; i < 40; i++) {
    interleaved.push({ role: 'assistant', content: [text(`Milestone ${i}: ` + 'a'.repeat(220))] });
    interleaved.push({ role: 'assistant', content: [{ type: 'tool-call', id: `m${i}`, name: 'mcp_tools_run_code', arguments: JSON.stringify({ description: `MCP 核查 ${i}`, code: 'tools.timeline_tasks({})' }) }] });
    interleaved.push({ role: 'tool', toolCallId: `m${i}`, isError: false, content: [text(`out ${i} ` + 'b'.repeat(260))] });
  }
  interleaved.push({ role: 'assistant', content: [text('LATEST_CRITICAL_CONCLUSION_999')] });
  const tight = buildReportDigest(interleaved, 5000, 'Record:');
  assert.ok(Buffer.byteLength(tight) <= 5000 && tight.isWellFormed());
  assert.ok(tight.includes('LATEST_CRITICAL_CONCLUSION_999'));
  assert.ok(tight.includes('run_code(MCP 核查'));
  const tiny = buildReportDigest(interleaved, 260, 'Record:');
  assert.ok(Buffer.byteLength(tiny) <= 260 && tiny.isWellFormed());
  assert.ok(tiny.includes('LATEST_CRITICAL_CONCLUSION_999'));
  const emptyTiny = buildReportDigest([{ role: 'user', content: [text('<system-reminder>only reminder</system-reminder>')] }], 20, 'Record:');
  assert.ok(Buffer.byteLength(emptyTiny) <= 20 && emptyTiny.isWellFormed());
  assert.equal(reportDeltaBudget(20000), 10000);
  assert.equal(reportDeltaBudget(2000), 2000);
  assert.equal(reportDeltaBudget(500), 500);
});

test('真实 agy-tui 组装函数与续接字节逐项对照', async () => {
  const { turnOf, INPUT_BUDGET } = await upstream('index.mjs');
  assert.equal(INPUT_BYTES, INPUT_BUDGET);
  const wire = [
    { role: 'user', content: ' 日期 ' },
    { role: 'assistant', content: '', tool_calls: [{ id: 'call-A', function: { name: 'run_code', arguments: '{"task":"🧪"}' } }] },
    { role: 'tool', tool_call_id: 'call-A', content: '结果\n✓' },
  ];
  assert.equal(Buffer.byteLength(turnOf(wire, Infinity).prompt), continuationBytes(head));
});

test('canonicalizeTools 深排工具 schema 对象键、缓存复用且不改动已规范化或空表', () => {
  const cache = createToolSchemaCache();
  assert.equal(canonicalizeTools(undefined, cache), undefined);
  const empty = [];
  assert.equal(canonicalizeTools(empty, cache), empty);
  const unsorted = Object.freeze([{
    name: 'run_code',
    description: 'Run code',
    parameters: Object.freeze({
      type: 'object',
      properties: Object.freeze({
        code: Object.freeze({ type: 'string', description: 'src' }),
        args: Object.freeze({ type: 'array', items: Object.freeze({ type: 'object', required: ['b'], properties: Object.freeze({ z: { type: 'number' }, a: { type: 'string' } }) }) }),
      }),
      required: ['code'],
      additionalProperties: false,
    }),
  }]);
  const first = canonicalizeTools(unsorted, cache);
  assert.notEqual(first, unsorted);
  assert.equal(canonicalizeTools(unsorted, cache), first);
  assert.equal(canonicalizeTools(first, cache), first);
  assert.deepEqual(Object.keys(first[0].parameters), ['additionalProperties', 'properties', 'required', 'type']);
  assert.deepEqual(Object.keys(first[0].parameters.properties), ['args', 'code']);
  assert.deepEqual(Object.keys(first[0].parameters.properties.code), ['description', 'type']);
  assert.deepEqual(Object.keys(first[0].parameters.properties.args.items.properties), ['a', 'z']);
  const history = Object.freeze({
    tools: unsorted,
    updates: Object.freeze([{ messageId: 'dev-1', additions: unsorted }]),
  });
  const canonicalHist = canonicalizeToolHistory(history, cache);
  assert.notEqual(canonicalHist, history);
  assert.equal(canonicalHist.tools, first);
  assert.equal(canonicalHist.updates[0].additions, first);
  assert.equal(canonicalizeToolHistory(canonicalHist, cache), canonicalHist);
  assert.equal(canonicalizeToolHistory(undefined, cache), undefined);
});
