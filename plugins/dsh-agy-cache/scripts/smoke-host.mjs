import assert from 'node:assert/strict';
import sharp from 'sharp';
import { Context } from '@deepseek-ai/cordis';
import { buildSessionHeader } from '@deepseek-ai/dsh-session';
import { Session } from '@deepseek-ai/dsh-session-store';
import { ArraySessionData } from '@deepseek-ai/dsh-session-data';
import { imageOffloadProjection } from '@deepseek-ai/dsh-compaction-image-offload/projection';
import ToolResultPruner from '@deepseek-ai/dsh-compaction-tool-result-pruner';
import * as plugin from '../lib/index.js';
import { LlmRuntime, LlmAdapter } from '@deepseek-ai/dsh-llm';
import test from 'node:test';

const agy = { provider: 'magpie', model: 'agy-tui/gemini-4-neon' };
function setup(route = agy, events = []) {
  const data = new ArraySessionData({ header: buildSessionHeader('session-test'), events, inheritedEventCount: 0 }, {
    getState: () => ({ meta: {}, value: { config: route } }),
  });
  const session = Session.fromData(data, { mode: events.length ? 'restore' : 'create', projections: [imageOffloadProjection] });
  if (!events.length) session.append('request/header', { header: { config: route }, reason: 'initial' });
  return session;
}
const text = text => ({ type: 'text', text });
function tool(session, step, content, isError = false, turn = 1) {
  const callId = `call-${session.seq}`;
  const message = { id: `msg-${session.seq}`, role: 'tool', source: { kind: 'tool', callId }, toolCallId: callId, content, isError };
  return session.append('tool/result', { turn, step, message }, { surfaceOp: 'append' });
}
function host(config) {
  const ctx = new Context();
  ctx.provide('tokenMeter', { estimateMessage: message => message.content.length * 7 });
  ctx.provide('logger', { warn: (label, error) => assert.fail(`${label}: ${error.message}`) });
  plugin.apply(ctx, config);
  return ctx;
}
const signal = new AbortController().signal;
const decision = { kind: 'enter', messages: [], startsRequestSeries: true };
async function step(ctx, session, step, modelSelection = agy, cancel = signal) {
  const result = await ctx.waterfall({}, 'agent/pre-step', { agent: { session }, turn: 1, step, modelSelection, signal: cancel }, async () => decision);
  assert.equal(result, decision);
}

const image = n => ({ type: 'image', attachment: { attachmentId: `id-${n}`, mediaType: 'image/png', bytes: 42, width: 1, height: 1 } });
const other = { provider: 'magpie', model: 'codex/gpt-6' };
function assistant(session, step) {
  const message = { id: `msg-${session.seq}`, role: 'assistant', source: { kind: 'model', ...agy }, content: [text('ok')] };
  session.append('assistant/message', { turn: 1, step, message }, { surfaceOp: 'append' });
}
function imageCount(session) {
  return session.deriveMessages().flatMap(m => m.content).filter(b => b.type === 'image' && !b.offloaded).length;
}
async function overflow(ctx, session, nativeRecovery, route = agy) {
  const failure = { code: 'IMAGE_OFFLOAD_REQUIRED', offloadImages: 10 };
  return ctx.waterfall({}, 'agent/request-error', { agent: { session }, failure, provider: route.provider, signal }, nativeRecovery);
}
function streamHost(ctx, chunks = []) {
  const calls = [];
  const runtime = {
    stream(request) {
      return ctx.waterfall(runtime, 'llm/stream', request, () => {
        calls.push(request);
        return (async function* () { yield* chunks; })();
      });
    },
  };
  return { runtime, calls };
}

test('原生裁剪会改写已发历史，提前预览能让原生裁剪无事可做', async () => {
  const ctx = host();
  const pruner = new ToolResultPruner(ctx, { thresholdChars: 8192, headChars: 4096, tailChars: 1024 });
  const blocks = [text('开头' + '🧪'.repeat(10000)), image(1), text('中'.repeat(4000) + '结尾')];
  const baseline = setup();
  tool(baseline, 1, blocks);
  assert.equal(pruner.pruneSession(baseline).pruned.length, 1);
  const session = setup();
  const event = tool(session, 1, blocks);
  await step(ctx, session, 2);
  const records = await session.readEvents();
  const projected = session.deriveMessages()[0];
  const value = projected.content.map(b => b.text ?? '').join('');
  assert.ok(Array.from(value).length < 4096 && Buffer.byteLength(value) <= 10240);
  assert.ok(value.startsWith('开头') && value.endsWith('结尾') && value.isWellFormed());
  assert.ok(value.includes(`session_event_read({seq: ${event.seq}})`));
  assert.deepEqual(projected.content[1], image(1));
  assert.deepEqual(records[event.seq].data.message.content, blocks);
  assert.equal(records.at(-2).type, 'compaction/prune');
  assert.equal(records.at(-2).data.shadowedTokenCount, 21);
  assert.deepEqual(records.at(-1).sourceEventSeqs, [event.seq]);
  assert.deepEqual(setup(agy, [...records]).deriveMessages(), [projected]);
  assert.equal(pruner.pruneSession(session).pruned.length, 0);
  await step(ctx, session, 2);
  assert.equal(session.seq, records.length);
});

test('只处理尚未发送的同一批工具结果，保留错误、短文本及旧消息', async () => {
  const ctx = host();
  const session = setup();
  const long = [text('x'.repeat(15000))];
  tool(session, 1, long);
  assistant(session, 2);
  tool(session, 2, long);
  tool(session, 2, [text('a'.repeat(4096))]);
  tool(session, 2, long, true);
  tool(session, 2, long);
  await step(ctx, session, 3);
  const results = session.deriveMessages();
  assert.deepEqual(results.map(m => Array.from(m.content[0].text).length), [15000, 2, 4096, 4096, 15000, 4096]);
  const before = session.seq;
  tool(session, 3, long, false, 2);
  await step(ctx, session, 4);
  assert.equal(session.seq, before + 1);
});

test('同一会话切换模型、重名路由、并发和取消均相互隔离', async () => {
  const ctx = host();
  const routes = [other, { ...agy, provider: 'other' }, { ...agy, model: 'agy-tui/' },
    { ...agy, model: 'group/agy-tui/gemini-4-neon' }, { ...agy, model: 'agy-tui-backup/neon' }];
  await Promise.all(routes.map(async route => {
    const session = setup(agy);
    tool(session, 1, [text('x'.repeat(20000))]);
    await step(ctx, session, 2, route);
    await step(ctx, session, 2, agy, AbortSignal.abort());
    assert.equal(session.seq, 2);
    const old = setup(route);
    tool(old, 1, [text('x'.repeat(20000))]);
    await step(ctx, old, 2);
    assert.equal(old.seq, 2);
  }));
  for (const model of ['gemini-4-carbon', 'gemini-4-neon', 'gemini-4-hydrogen']) {
    const route = { ...agy, model: `agy-tui/${model}` };
    const session = setup(route);
    tool(session, 1, [text('y'.repeat(18000))]);
    await step(ctx, session, 2, route);
    assert.equal(session.seq, 4);
  }
});

test('只在内核确认卸载后处理旧工具图片，避开用户和最新一批', async () => {
  const ctx = host({ recentToolImages: 3 });
  for (const route of [agy, other]) {
    const s = setup(route);
    const first = tool(s, 1, Array.from({ length: 16 }, (_, i) => image(i)));
    s.append('user/message', { role: 'user', id: 'u1', source: { kind: 'user' }, content: [image(22)] }, { surfaceOp: 'append' });
    assistant(s, 2);
    tool(s, 2, [image(17), image(18)]);
    tool(s, 2, [image(19), image(20)]);
    const retry = { kind: 'retry' };
    assert.equal(await overflow(ctx, s, async () => retry, route), retry);
    assert.equal(imageCount(s), 21);
    const result = await overflow(ctx, s, async () => {
      s.append('image/offload', { targets: [{ seq: first.seq, imageIndexes: [0,1,2,3,4,5,6,7,8,9] }] });
      return retry;
    }, route);
    assert.equal(result, retry);
    assert.equal(imageCount(s), route === agy ? 5 : 11);
    assert.equal(s.deriveMessages()[1].content[0].offloaded, undefined);
    assert.deepEqual(setup(route, [...await s.readEvents()]).deriveMessages(), s.deriveMessages());
  }
});

test('报告仅传有限证据，保持生成要求、路由、信号和返回流，原请求不可变', () => {
  const { runtime, calls } = streamHost(host());
  const question = { role: 'user', content: [text('Write a Timeline report')] };
  const system = { role: 'system', content: [text('system')] };
  const messages = [system, { role: 'assistant', content: [{ type: 'reasoning', text: 'private' }, text('status')] },
    ...Array.from({ length: 100 }, (_, i) => ({ role: 'tool', content: [image(i), text(`tool-${i} ${'x'.repeat(10000)}`)] })), question];
  const report = Object.freeze({ ...agy, messages: Object.freeze(messages), signal, purpose: 'timeline-report', maxTokens: 3000 });
  runtime.stream(report);
  assert.equal(calls.length, 1);
  const compact = calls[0];
  assert.equal(compact.signal, signal);
  assert.equal(compact.messages.length, 2);
  assert.equal(compact.messages[0], system);
  assert.equal(compact.messages[1].content.at(-1), question.content[0]);
  assert.equal(compact.maxTokens, report.maxTokens);
  assert.equal(compact.purpose, report.purpose);
  const body = compact.messages[1].content[0].text;
  assert.ok(body.length < 12200 && body.includes('tool-99') && !body.includes('tool-0 '));
  assert.ok(!JSON.stringify(compact).includes('private'));
  assert.equal(report.messages.length, 103);
  for (const exempt of [{ ...report, ...other }, { ...report, provider: 'different' },
    { ...report, purpose: 'compaction' }, { ...report, purpose: undefined }, { ...report, messages: [question] },
    { ...report, tools: [{ name: 'tool' }] }, { ...report, signal: AbortSignal.abort() }]) {
    runtime.stream(exempt);
    assert.equal(calls.at(-1), exempt);
  }
});

test('真实 LLM 运行时只向适配器发送一次报告，并发主请求保留全部消息', async () => {
  const ctx = host();
  const llm = new LlmRuntime(ctx);
  const sent = [];
  llm.registerAdapter(['magpie'], new class extends LlmAdapter {
    async *stream(request) {
      sent.push(request);
      yield { type: 'finish', reason: { kind: 'stop' } };
    }
  }());
  const messages = [
    { role: 'assistant', source: { kind: 'model', ...agy }, id: 'id-1', content: [text('x'.repeat(50000))] },
    { role: 'user', content: [text('Write a Timeline report')] },
  ];
  await Promise.all(['timeline-report', undefined].map(async purpose => {
    const prepared = await llm.prepareCall(agy);
    const result = await Array.fromAsync(prepared.stream({ ...prepared.config, purpose, messages, signal }));
    assert.equal(result[0].reason.kind, 'stop');
  }));
  assert.equal(sent.length, 2);
  assert.equal(sent.find(r => r.purpose === 'timeline-report').messages.length, 1);
  assert.deepEqual(sent.find(r => r.purpose === undefined).messages, messages);
});

test('多字节文字和换行不超过 agy MCP 的 10,240 字节上限', async () => {
  const ctx = host();
  const session = setup();
  const blocks = [text('前文'+ '测'.repeat(2200)), image(62), text('🧪'.repeat(1400) + '结尾')];
  tool(session, 1, blocks);
  await step(ctx, session, 2);
  const content = session.deriveMessages()[0].content;
  const shown = content.filter(b => b.type === 'text').map(b => b.text).join('\n');
  assert.ok(Buffer.byteLength(shown) <= 10240);
  assert.ok(shown.startsWith('前文') && shown.endsWith('结尾') && shown.includes('session_event_read') && shown.isWellFormed());
  assert.deepEqual(content[1], image(62));
  const exact = [text('界'.repeat(3413)), text('')];
  tool(session, 2, exact);
  await step(ctx, session, 3);
  assert.deepEqual(session.deriveMessages().at(-1).content, exact);
});

test('取消或追加其他消息后不提交过期的预览', async () => {
  for (const mode of ['cancel', 'race']) {
    const session = setup();
    const ctx = host();
    const original = [text('a'.repeat(12000))];
    tool(session, 1, original);
    const ctrl = new AbortController();
    const read = session.readEvents.bind(session);
    let once = false;
    session.readEvents = async (...args) => {
      const records = await read(...args);
      if (!once) {
        once = true;
        if (mode === 'cancel') ctrl.abort();
        else assistant(session, 2);
      }
      return records;
    };
    await step(ctx, session, 2, agy, ctrl.signal);
    assert.deepEqual(session.deriveMessages()[0].content, original);
    assert.ok(!(await read()).some(e => e.type === 'compaction/prune'));
  }
});

test('原始消息边界与下一步追加的前缀完全一致', async () => {
  const session = setup();
  const ctx = host();
  let prefix = [];
  for (let i = 1; i <= 50; i++) {
    assistant(session, i);
    tool(session, i, [text(`step ${i} ` + '测试 output '.repeat(1500))]);
    await step(ctx, session, i + 1);
    const messages = session.deriveMessages();
    assert.deepEqual(messages.slice(0, prefix.length), prefix);
    prefix = messages;
  }
  const pruner = new ToolResultPruner(ctx, {});
  assert.equal(pruner.pruneSession(session).pruned.length, 0);
  assert.deepEqual(setup(agy, [...await session.readEvents()]).deriveMessages(), prefix);
});

test('明确零读参与统计，缺失总量及其他模型不猜测，非零用量原样透传', async () => {
  const complete = Object.freeze({ type: 'usage', usage: Object.freeze({ inputTokens: 41628, outputTokens: 352, totalTokens: 41980 }) });
  const missing = { type: 'usage', usage: { inputTokens: 4, outputTokens: 1 } };
  const gap = { type: 'usage', usage: { inputTokens: 4, outputTokens: 1, totalTokens: 12 } };
  const hit = { type: 'usage', usage: { ...gap.usage, cacheReadTokens: 7 } };
  const chunks = [complete, missing, gap, hit, { type: 'finish', reason: { kind: 'stop' } }];
  const { runtime, calls } = streamHost(host(), chunks);
  const received = await Array.fromAsync(runtime.stream({ ...agy, messages: [], signal }));
  assert.deepEqual(received[0].usage, { ...complete.usage, cacheReadTokens: 0 });
  assert.equal(complete.usage.cacheReadTokens, undefined);
  assert.deepEqual(received.slice(1), chunks.slice(1));
  assert.deepEqual(await Array.fromAsync(runtime.stream({ ...other, messages: [] })), chunks);
  assert.equal(calls.length, 2);
});

test('仅对可回查的超大资料做稳定预览，完整问题与事件不变', async () => {
  const s = setup();
  const ctx = host();
  ctx.provide('agents', { get: () => ({ session: s }) });
  const { runtime, calls } = streamHost(ctx);
  const ref = JSON.stringify({ evidence: '🧪中文'.repeat(28000) });
  const body = '只读核对下方资料。\n' + ref;
  const blocks = [body, '完整问题\n```js\n' + ref + '\n```\n结尾必须保留', '中文'.repeat(120000), 'a'.repeat(512), '核对数据\n{'+ 'x'.repeat(200000)];
  for (const [i, value] of blocks.entries()) {
    const msg = { role: 'user', id: 'msg' + i, source: { kind: 'user' }, content: [text(value)] };
    const event = s.append('user/message', msg, { surfaceOp: 'append' });
    const req = { ...agy, sessionId: s.id, messages: [msg], tools: [{ name: 'run_code' }] };
    const summarize = { ...req, purpose: 'compaction', tools: undefined };
    runtime.stream(summarize);
    assert.equal(calls.at(-1).messages[0].content[0].text, value);
    runtime.stream(req);
    const sent = calls.at(-1).messages[0].content[0].text;
    if (i < 2) {
      assert.ok(Buffer.byteLength(sent) <= 128000 && sent.isWellFormed());
      assert.ok(sent.includes(`session_event_read({seq: ${event.seq}})`) && sent.startsWith(value.slice(0, 9)) && sent.endsWith(value.slice(-9)));
      runtime.stream({ ...req, messages: [msg, { role: 'assistant', content: [text('ok')] }] });
      assert.equal(calls.at(-1).messages[0].content[0].text, sent);
    } else assert.equal(sent, value);
    assert.equal(s.deriveMessages().at(-1).content[0].text, value);
    const instruction = { role: 'user', content: [text('summarize')] };
    runtime.stream({ ...summarize, messages: [msg, instruction] });
    assert.equal(calls.at(-1).messages[0].content[0].text, sent);
    assert.equal(calls.at(-1).messages[1], instruction);
    for (const opt of [{ ...other }, { tools: [] }, { sessionId: 'unrelated' }, { purpose: 'compaction', model: 'agy-tui/other' }, { messages: [{ ...msg, id: 'missing' }] }]) {
      runtime.stream({ ...req, ...opt });
      assert.equal(calls.at(-1).messages[0].content[0].text, value);
    }
  }
});

function mockImages(ctx) {
  const bytes = new Map();
  const store = {
    imageLimits: { maxImageDimension: 2048, maxImagePixels: 2048 ** 2 },
    readImage: async ref => ({ ref, data: bytes.get(ref.attachmentId) }),
    saveImage: async ({ data, mediaType }) => {
      const { width, height } = await sharp(data).metadata();
      const attachmentId = 'id-' + bytes.size;
      bytes.set(attachmentId, data);
      return { width, height, attachmentId, bytes: data.length, mediaType };
    },
  };
  ctx.provide('attachments', store);
  return store;
}
async function screen(store, width, height, background) {
  const data = await sharp({ create: { width, height, channels: 3, background } }).png().toBuffer();
  return { type: 'image', attachment: await store.saveImage({ data, mediaType: 'image/png' }) };
}

test('拼图不缩放，颜色、顺序与未发送原图在恢复后可核对', async () => {
  const ctx = host(), store = mockImages(ctx), s = setup();
  const red = await screen(store, 1440, 900, '#ff0000');
  const blue = await screen(store, 1440, 900, '#0000ff');
  const evt = tool(s, 1, [text('start'), red, blue, text('end')]);
  await step(ctx, s, 2);
  const blocks = s.deriveMessages()[0].content;
  assert.equal(blocks.filter(x => x.type === 'image').length, 1);
  const packed = blocks.find(x => x.type === 'image');
  assert.deepEqual([packed.attachment.width, packed.attachment.height], [1440, 1804]);
  const { data } = await store.readImage(packed.attachment);
  const pix = await sharp(data).removeAlpha().raw().toBuffer();
  assert.deepEqual([...pix.subarray(0, 3)], [255,0,0]);
  assert.deepEqual([...pix.subarray(-3)], [0,0,255]);
  const records = await s.readEvents();
  assert.deepEqual(records[evt.seq].data.message.content, [text('start'), red, blue, text('end')]);
  assert.equal(blocks.at(-1).text, 'end');
  assert.deepEqual(setup(agy, [...records]).deriveMessages(), s.deriveMessages());
});

test('重放 11 张用户图、4 张工具图和 8 批设备截图不触发 50 张阈值', async () => {
  const ctx = host(), store = mockImages(ctx), s = setup();
  const uploaded = Array.from({ length: 11 }, (_, i) => image(i + 500));
  s.append('user/message', { role: 'user', id: 'media', source: { kind: 'user' }, content: uploaded }, { surfaceOp: 'append' });
  tool(s, 1, Array.from({ length: 4 }, (_, i) => image(i + 520)));
  let before = s.deriveMessages();
  let i = 2;
  for (const [w,h] of [[1440,900],[1024,768],[390,844],[320,680]]) {
    const shot = await screen(store, w, h, '#07804c');
    for (let j = 0; j < 2; j++) {
      assistant(s, i); tool(s, i, Array(5).fill(shot));
      await step(ctx, s, ++i);
      const after = s.deriveMessages();
      assert.deepEqual(after.slice(0, before.length), before);
      before = after;
    }
  }
  assert.ok(imageCount(s) <= 35);
  assert.deepEqual(s.deriveMessages()[0].content, uploaded);
  assert.equal((await s.readEvents()).filter(e => e.type === 'image/offload').length, 0);
});

test('过大、尺寸不一致、取消和禁用路径都保留原图，默认不追删截图', async () => {
  for (const mode of ['size','mix','cancel','off','label']) {
    const ctx = host({ groupScreenshots: mode !== 'off' }), store = mockImages(ctx), s = setup();
    const a = await screen(store, 48, 22, '#efefef');
    const b = mode === 'mix' ? await screen(store, 20, 22, '#efefef') : a;
    if (mode === 'size') store.imageLimits.maxImagePixels = 1800;
    const ctrl = new AbortController();
    if (mode === 'cancel') store.readImage = async () => { ctrl.abort(); return { data: new Uint8Array() }; };
    const blocks = mode === 'label' ? [a, text('caption'), b] : [a,b];
    tool(s, 1, blocks); await step(ctx, s, 2, agy, ctrl.signal);
    assert.deepEqual(s.deriveMessages()[0].content, blocks);
    assert.equal(s.seq, 2);
  }
});

function fixture(config) {
  const s = setup({ ...agy, reasoningEffort: 'low' });
  const ctx = host(config);
  ctx.provide('agents', { get: () => ({ session: s }) });
  const { runtime, calls } = streamHost(ctx);
  const emit = (type, data) => ctx.emit(s, 'session/event', s, { type, data });
  const add = (id, value) => {
    const m = { role: 'user', id, source: { kind: 'user' }, content: [text(value)] };
    return [m, s.append('user/message', m, { surfaceOp: 'append' }).seq];
  };
  const [old, start] = add('old', '保留原始要求。\n' + JSON.stringify({ table: '汉字'.repeat(46000) }));
  assistant(s, 1);
  const end = s.surface.nodes.at(-1);
  const [prior] = add('prior', '先前的资料\n' + JSON.stringify({ sample: '12345'.repeat(30000) }));
  const [active] = add('current', '当前任务必须逐字保留。');
  const key = { compactionId: 'test-k', turn: 2 };
  const system = { role: 'system', id: 'head', content: [text('head')] };
  const instruction = { role: 'user', content: [text('You are performing a CONTEXT CHECKPOINT COMPACTION. Create a handoff summary for another LLM that will resume the task.')] };
  const base = { ...agy, sessionId: s.id, tools: [{name: 'run_code'}] };
  const ask = req => { runtime.stream({ ...base, ...req }); return calls.at(-1).messages; };
  const summarize = (opts = {}) => {
    emit('compaction/start', { ...key, ...opts });
    return ask({ purpose: 'compaction', messages: [system, old, s.deriveMessages()[1], instruction] });
  };
  const reply = text('按任务继续，已验证过的证据保留。');
  const checkpoint = { id: 'cp', role: 'user', source: { kind: 'compact-checkpoint', compactionId: key.compactionId },
    content: [text('previous context'), reply, text('</compacted-summary>')] };
  const commit = opts => {
    emit('compaction/summary', { ...key, ...agy, llmStreamCall: true, shadowedSeqs: [start, end], summary: [reply], rawOutput: [reply] });
    s.append('user/message', checkpoint, { surfaceOp: { op: 'replace', startSeq: start, endSeq: end }, sourceEventSeqs: [start, end] });
    emit('compaction/end', { ...key, ...opts });
  };
  const main = () => ({ messages: [system, ...s.deriveMessages()] });
  return { s, ask, old, prior, active, system, checkpoint, instruction, summarize, reply, commit, main, key, emit, calls };
}

test('自动摘要和首个主请求共享真实问答，历史预览稳定且原事件不变', () => {
  const f = fixture();
  const summary = f.summarize();
  assert.equal(f.calls.at(-1).reasoningEffort, 'low');
  assert.ok(JSON.stringify(summary).length < 25000);
  assert.equal(summary[0], f.system);
  assert.equal(summary.at(-1), f.instruction);
  assert.match(JSON.stringify(summary), /保留原始要求/);
  f.commit();
  const next = f.ask(f.main());
  assert.deepEqual(next.slice(0, summary.length), summary);
  assert.equal(next[summary.length].role, 'assistant');
  assert.deepEqual(next[summary.length].content, [f.reply]);
  assert.equal(next.at(-1).content[0].text, f.active.content[0].text);
  assert.match(next.at(-2).content[0].text, /session_event_read/);
  assert.equal(f.s.deriveMessages().at(-2).content[0].text, f.prior.content[0].text);
  assistant(f.s, 2);
  assert.deepEqual(f.ask(f.main()).slice(0, -1), next);
  const otherMessages = f.main().messages;
  for (const opts of [{ ...other }, {sessionId:'alien'}, {purpose:'timeline-report'}, {model:'agy-tui/another'}, {tools:[]}]) {
    assert.deepEqual(f.ask({messages: otherMessages, ...opts}), otherMessages);
  }
});

test('手动压缩、关停、错误、不同检查点及摘要不匹配都保留原生历史', () => {
  for (const mode of ['manual', 'off', 'failed', 'changed', 'source', 'system']) {
    const f = fixture({ resumeCompaction: mode !== 'off' });
    const summary = f.summarize(mode === 'manual' ? {turn: null} : {});
    if (mode === 'manual' || mode === 'off') assert.equal(summary[1], f.old);
    f.commit(mode === 'failed' ? {error:'cancelled'} : {});
    const req = f.main();
    if (mode === 'source') req.messages[1] = {...req.messages[1], source:{kind:'user'}};
    if (mode === 'changed') req.messages[1] = {...req.messages[1], content:[text('different')]};
    if (mode === 'system') req.messages[0] = {...req.messages[0], content:[text('new')]};
    assert.deepEqual(f.ask(req), req.messages);
  }
});

test('摘要续接按剩余字节调节旧资料，保留正在执行的用户要求与新工具结果', () => {
  for (const extra of [154000, 171000, 182000]) {
    const f = fixture();
    const summary = f.summarize();
    f.commit();
    const req = f.main();
    const recent = {role:'tool', toolCallId:'live', content:[text('x'.repeat(extra))]};
    const sent = f.ask({messages:[...req.messages, recent]});
    assert.equal(sent.at(-1), recent);
    assert.equal(sent.at(-2).content[0].text, f.active.content[0].text);
    const excerpt = sent.at(-3).content[0].text;
    assert.ok(Buffer.byteLength(excerpt) <= (extra === 154000 ? 12000 : 6000) && excerpt.includes('session_event_read'));
    if (extra === 154000) assert.ok(Buffer.byteLength(excerpt) > 6000);
    if (extra < 180000) assert.deepEqual(sent.slice(0, summary.length), summary);
    else assert.equal(sent[1].source.kind, 'compact-checkpoint');
  }
});

test('同一会话错误来源和未确认的模型输出不能变成已完成的摘要回答', () => {
  for (const mode of ['different', 'disabled', 'system', 'pending']) {
    const f = fixture(mode === 'disabled' ? {referenceBytes:0} : {});
    f.summarize();
    if (mode !== 'pending') f.commit();
    if (mode === 'different') f.emit('compaction/start', {turn:3,compactionId:'next'});
    const main = f.main();
    if (mode === 'system') main.messages[0] = {...main.messages[0], content:[text('updated')]};
    const sent = f.ask(main);
    if (mode === 'pending') {
      assert.equal(sent.length, main.messages.length);
      assert.equal(sent[1].id, f.old.id);
      assert.match(sent[1].content[0].text, /Reference excerpt/);
    } else assert.deepEqual(sent, main.messages);

  }
});

test('压缩后仅在首个待续步骤后标注实际 MCP 工具名，后续保持同一前缀', () => {
  const f = fixture();
  f.summarize();
  f.commit();
  const priorCall = { id:'old-reply', role:'assistant', source:{kind:'model', ...agy},
    content:[{type:'tool-call',name:'run_code',id:'previous',arguments:'{}'}] };
  const result = {id:'old-result',role:'tool',toolCallId:'previous',source:{kind:'tool',callId:'previous'},content:[text('old result')]};
  const messages = [...f.main().messages,priorCall,result];
  const next = f.ask({messages});
  assert.equal(next.at(-1).role, 'user');
  assert.match(next.at(-1).content[0].text, /mcp_tools_run_code/);
  assert.equal(next.at(-2), result);
  assert.equal(next.at(-3).content[0].name, 'mcp_tools_run_code');
  assert.equal(priorCall.content[0].name, 'run_code');
  const more = f.ask({messages:[...messages,{...priorCall,id:'next'}, {...result,id:'latest'}]});
  assert.deepEqual(more.slice(0,-2),next);
  assert.equal(more.at(-1).id,'latest');
  assert.equal(more.filter(m=>m.role==='user'&&m.content[0].text.includes('mcp_tools_run_code')).length,1);
  const noTool = f.ask({messages, tools:[{name:'session_event_read'}]});
  assert.equal(noTool.at(-1), result);
});

test('历史太长无法续接时工具名提示只插入一次', () => {
  const f = fixture();
  f.summarize();
  f.commit();
  const priorCall = { id:'old', role:'assistant', source:{kind:'model', ...agy},
    content:[{type:'tool-call',name:'run_code',id:'pending',arguments:'{}'}] };
  const result = {id:'last',role:'tool',toolCallId:'pending',source:{kind:'tool',callId:'pending'},content:[text('x'.repeat(200000))]};
  const msg = f.ask({messages:[...f.main().messages,priorCall,result]});
  assert.equal(msg[1].source.kind,'compact-checkpoint');
  assert.equal(msg.at(-2),result);
  assert.match(msg.at(-1).content[0].text,/mcp_tools_run_code/);
});

test('续接映射只覆盖已配对的旧调用，保留参数、ID 和新的活跃调用', () => {
  const f = fixture(); f.summarize(); f.commit();
  const tools = [{name:'run_code'},{name:'read_file'}];
  const msg = {id:'match-1',role:'assistant',source:{kind:'model',...agy},content:[
    {type:'tool-call',name:'read_file',id:'old1',arguments:'{"p":"汉字"}'},
    {type:'tool-call',name:'run_code',id:'old2',arguments:'{}'},
  ]};
  const done = id => ({id:'m-'+id,role:'tool',toolCallId:id,source:{kind:'tool',callId:id},content:[text('ok')]});
  const history = [...f.main().messages,msg,done('old1'),done('old2')];
  const sent = f.ask({tools,messages:history});
  const calls = sent.find(m=>m.id===msg.id).content;
  assert.deepEqual(calls.map(c=>c.name),['mcp_tools_read_file','mcp_tools_run_code']);
  assert.deepEqual(calls.map(c=>[c.id,c.arguments]), msg.content.map(c=>[c.id,c.arguments]));
  assert.equal(msg.content[0].name,'read_file');
  const fresh = {...msg,id:'match-2',content:[{...msg.content[0],id:'live'}]};
  const next = f.ask({tools,messages:[...history,fresh,done('live')]});
  assert.deepEqual(next.slice(0,sent.length),sent);
  assert.equal(next.at(-2),fresh);
});

test('压力预测只在新用户轮次跨越阈值时触发一次安全摘要', async () => {
  const s = setup();
  const ctx = new Context();
  const calls = [];
  const agent = {session:s,options:agy};
  for (let i=1;i<=6;i++) {
    s.append('user/message',{role:'user',id:'q'+i,source:{kind:'user'},content:[text('q')]},{surfaceOp:'append'});
    assistant(s,i);
  }
  const cfg = {auto:true,thresholdRatio:0.8,retainRatio:0.16,headroomTokens:65536,modelPolicies:[]};
  const compact = {config:cfg,compactRegion:async (...a)=>calls.push(a)};
  ctx.provide('agentPresets',{serviceFor:(a,name)=>a===agent&&name==='compaction'?compact:undefined});
  ctx.provide('logger',{warn:msg=>assert.fail(msg)});
  ctx.provide('llm',{resolveModelInfo:async()=>({context:{contextWindow:512000}})});
  ctx.provide('tokenMeter',{estimateMessage:m=>m.content[0].text.length/4,measure:()=>({totalTokens:374000,nodes:s.surface.nodes.map(seq=>({seq,tokens:32000}))})});
  plugin.apply(ctx);
  const invoke = (step, size, choice=agy) => {
    const msg = {role:'user',source:{kind:'user'},id:'new',content:[text('a'.repeat(size))]};
    return ctx.waterfall({},'agent/pre-step',{agent,turn:7,step,messages:[msg],modelSelection:choice,signal},async()=>({...decision,messages:[msg]}));
  };
  await invoke(1,1000);await invoke(2,150000);await invoke(1,150000,other);
  cfg.auto=false; await invoke(1,150000); cfg.auto=true;
  assert.equal(calls.length,0);
  await invoke(1,150000);
  assert.equal(calls.length,1);
  const [start,end,owner,abort] = calls[0];
  assert.equal(start,s.surface.nodes[0]);
  assert.equal(s.deriveMessages()[s.surface.nodes.indexOf(end)].role,'assistant');
  assert.ok(end<s.surface.nodes.at(-2));
  assert.equal(owner,agent);assert.equal(abort,signal);
});
