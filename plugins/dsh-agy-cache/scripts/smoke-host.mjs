import assert from 'node:assert/strict';
import sharp from 'sharp';
import { Context } from '@deepseek-ai/cordis';
import { buildSessionHeader } from '@deepseek-ai/dsh-session';
import { Session } from '@deepseek-ai/dsh-session-store';
import { ArraySessionData } from '@deepseek-ai/dsh-session-data';
import { imageOffloadProjection } from '@deepseek-ai/dsh-compaction-image-offload/projection';
import ToolResultPruner from '@deepseek-ai/dsh-compaction-tool-result-pruner';
import { projectToolUpdates } from '@deepseek-ai/dsh-llm';
import * as plugin from '../lib/index.js';
import { toWire, upstream } from './native-modules.mjs';
import test from 'node:test';
import './agy-isolation.test.mjs';

const { keptRows, keptReplies, matchesRows, matchesReply, normalizeCallIds, resultOf, parkedPrefixMatches } = await upstream('index.mjs');
const agy = { provider: 'magpie', model: 'agy-tui/gemini-4-neon' };
const other = { provider: 'magpie', model: 'group/gemini' };
const signal = new AbortController().signal;
const decision = { action: 'continue', messages: [] };
const text = text => ({ type: 'text', text });
const image = i => ({ type: 'image', attachment: { attachmentId: `img-${i}`, mediaType: 'image/png', bytes: 100, width: 10, height: 10 } });

function setup(route = agy, events = [], tools = [{ name: 'run_code' }]) {
  const header = tools?.length ? { config: route, tools } : { config: route };
  const data = new ArraySessionData({ header: buildSessionHeader('session-test'), events, inheritedEventCount: 0 }, {
    getState: () => ({ meta: {}, value: header }),
  });
  const session = Session.fromData(data, { mode: events.length ? 'restore' : 'create', projections: [imageOffloadProjection] });
  if (!events.length) session.append('request/header', { header, reason: 'initial' });
  return session;
}

function tool(session, step, content, isError = false, turn = 1) {
  return session.append('tool/result', {
    turn, step, message: { role: 'tool', source: { kind: 'tool', callId: `c-${session.seq}` }, toolCallId: `c-${session.seq}`, isError, content },
  }, { surfaceOp: 'append' });
}

function host(config) {
  const ctx = new Context();
  ctx.provide('tokenMeter', { estimateMessage: m => m.content.reduce((n, b) => n + (b.type === 'text' ? Math.ceil(b.text.length / 1000) : 1), 0) });
  ctx.provide('logger', { warn: msg => assert.fail(msg) });
  plugin.apply(ctx, config);
  return ctx;
}

async function step(ctx, session, stepNumber, modelSelection = agy, cancel = signal) {
  return ctx.waterfall({}, 'agent/pre-step', { agent: { session }, turn: 1, step: stepNumber, modelSelection, signal: cancel }, async () => decision);
}

function assistant(session, stepNumber, content = [text('ok')]) {
  return session.append('assistant/message', {
    turn: 1, step: stepNumber, message: { role: 'assistant', source: { kind: 'model', ...agy }, content },
  }, { surfaceOp: 'append' });
}

function imageCount(session) {
  return session.deriveMessages().flatMap(m => m.content).filter(b => b.type === 'image' && !b.offloaded).length;
}

async function overflow(ctx, session, nativeRecovery, route = agy) {
  return ctx.waterfall({}, 'agent/request-error', { agent: { session }, failure: { code: 'IMAGE_OFFLOAD_REQUIRED' }, provider: route.provider, signal }, nativeRecovery);
}

function streamHost(ctx, respond) {
  const calls = [];
  ctx.on('llm/stream', request => {
    calls.push(request);
    const chunks = typeof respond === 'function' ? respond(request, calls.length) : (respond ?? [{ type: 'finish', reason: { kind: 'stop' } }]);
    return (async function* () { for (const c of chunks) yield c; })();
  });
  const runtime = { stream(request) { return ctx.waterfall(this, 'llm/stream', request, () => { throw new Error('unhandled'); }); } };
  return { runtime, calls };
}

test('默认 8192 字符与 10,240 字节双阈值让原生裁剪无事可做，并覆盖超长报错与动态 pruner 阈值', async () => {
  const ctx = host();
  const pruner = new ToolResultPruner(ctx, { thresholdChars: 8192, headChars: 4096, tailChars: 1024 });
  const blocks = [text('开头' + '🧪'.repeat(10000)), image(1), text('中'.repeat(4000) + '结尾')];
  const hugeErr = [text('ERROR_START:' + 'e'.repeat(14000) + ':ERROR_END')];
  const baseline = setup();
  tool(baseline, 1, blocks);
  tool(baseline, 1, hugeErr, true);
  assert.equal(pruner.pruneSession(baseline).pruned.length, 2);
  const session = setup();
  const event = tool(session, 1, blocks);
  const errEvent = tool(session, 1, hugeErr, true);
  const mediumOk = tool(session, 1, [text('m'.repeat(6000))]);
  const smallErr = tool(session, 1, [text('ERR: small failure')], true);
  await step(ctx, session, 2);
  const records = await session.readEvents();
  const derived = session.deriveMessages();
  const value = derived[0].content.map(b => b.text ?? '').join('');
  assert.ok(Array.from(value).length <= 8192 && Buffer.byteLength(value) <= 10240);
  assert.ok(value.startsWith('开头') && value.endsWith('结尾') && value.isWellFormed());
  assert.ok(value.includes(`session_event_read({seq: ${event.seq}})`));
  assert.deepEqual(derived[0].content[1], image(1));
  assert.deepEqual(records[event.seq].data.message.content, blocks);
  const errText = derived[1].content[0].text;
  assert.ok(errText.length <= 8192 && Buffer.byteLength(errText) <= 10240);
  assert.ok(errText.startsWith('ERROR_START:') && errText.endsWith(':ERROR_END'));
  assert.ok(errText.includes(`session_event_read({seq: ${errEvent.seq}})`));
  assert.equal(derived[2].content[0].text.length, 6000);
  assert.equal(derived[3].content[0].text, 'ERR: small failure');
  assert.equal(mediumOk.seq < records.length && smallErr.seq < records.length, true);
  assert.equal(pruner.pruneSession(session).pruned.length, 0);
  await step(ctx, session, 2);
  assert.equal(session.seq, records.length);
  const customCtx = host();
  customCtx.provide('toolResultPruner', { config: { thresholdChars: 3000 } });
  const customSession = setup();
  tool(customSession, 1, [text('z'.repeat(4500))]);
  await step(customCtx, customSession, 2);
  assert.ok(customSession.deriveMessages()[0].content[0].text.length <= 3000);
});

test('只处理尚未发送的同一批工具结果，保留短文本、普通错误及旧消息', async () => {
  const ctx = host();
  const session = setup();
  const long = [text('x'.repeat(15000))];
  tool(session, 1, long);
  assistant(session, 2);
  tool(session, 2, long);
  tool(session, 2, [text('a'.repeat(8192))]);
  tool(session, 2, [text('short err')], true);
  tool(session, 2, long, true);
  await step(ctx, session, 3);
  const results = session.deriveMessages();
  assert.deepEqual(results.map(m => Array.from(m.content[0].text).length), [15000, 2, 8192, 8192, 9, 8192]);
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
      s.append('image/offload', { targets: [{ seq: first.seq, imageIndexes: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] }] });
      return retry;
    }, route);
    assert.equal(result, retry);
    assert.equal(imageCount(s), route === agy ? 5 : 11);
    assert.equal(s.deriveMessages()[1].content[0].offloaded, undefined);
    assert.deepEqual(setup(route, [...await s.readEvents()]).deriveMessages(), s.deriveMessages());
  }
});

test('超大定期报告压缩为有界摘要并隔离系统提示词，reportBytes=0 可恢复全文透传', async () => {
  const messages = [
    { role: 'system', content: [text('Huge SDK ' + 's'.repeat(40000))] },
    { role: 'assistant', content: [text('核心发现：已修复无 id 压缩匹配。' + '查询结果'.repeat(10000))] },
    { role: 'user', content: [text('Write a Timeline report')] },
  ];
  const report = Object.freeze({ ...agy, sessionId: 's-rep', purpose: 'timeline-report', messages, signal });
  const compact = streamHost(host());
  await Array.fromAsync(compact.runtime.stream(report));
  assert.equal(compact.calls.length, 1);
  assert.equal(compact.calls[0].messages.length, 1);
  assert.ok(Buffer.byteLength(compact.calls[0].messages[0].content[0].text) <= 22000);
  assert.ok(compact.calls[0].messages[0].content[0].text.includes('核心发现：已修复无 id 压缩匹配'));
  const raw = streamHost(host({ reportBytes: 0, continueReports: false }));
  await Array.fromAsync(raw.runtime.stream(report));
  assert.equal(raw.calls.length, 1);
  assert.ok(raw.calls[0] === report);
});

test('多字节文字、超长 1MB 输出和换行不超过 agy MCP 的 10,240 字节上限', async () => {
  const ctx = host();
  const session = setup();
  const blocks = [text('前文' + '测'.repeat(2200)), image(62), text('🧪'.repeat(1400) + 'a'.repeat(500000) + '后文')];
  tool(session, 1, blocks);
  const t0 = performance.now();
  await step(ctx, session, 2);
  const elapsed = performance.now() - t0;
  assert.ok(elapsed < 100, `boundFreshTools on 500KB+ took ${elapsed}ms`);
  const content = session.deriveMessages()[0].content;
  const texts = content.filter(b => b.type === 'text').map(b => b.text);
  const totalBytes = texts.reduce((n, t) => n + Buffer.byteLength(t), 0) + Math.max(0, texts.length - 1);
  assert.ok(totalBytes <= 10240);
  assert.ok(texts.join('').isWellFormed() && texts[0].startsWith('前文') && texts.at(-1).endsWith('后文'));
});

test('取消或追加其他消息后不提交过期的预览', async () => {
  const ctx = host();
  const store = mockImages(ctx);
  const s = setup();
  const a = await screen(store, 64, 64, '#ff0000');
  const b = await screen(store, 64, 64, '#0000ff');
  tool(s, 1, [a, b]);
  let mut = false;
  const origRead = store.readImage;
  store.readImage = async (ref, sig) => {
    if (!mut) { mut = true; assistant(s, 2); }
    return origRead(ref, sig);
  };
  await step(ctx, s, 2);
  assert.equal(s.deriveMessages()[0].content.filter(x => x.type === 'image').length, 2);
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

test('仅对可回查的超大资料做稳定且记忆化的预览，不重复扫描会话且不递归重入', async () => {
  const s = setup();
  const ctx = host();
  ctx.provide('agents', { get: () => ({ session: s }) });
  const { runtime, calls } = streamHost(ctx);
  let deriveCalls = 0;
  const origDerive = s.deriveMessages.bind(s);
  s.deriveMessages = () => { deriveCalls++; return origDerive(); };
  const ref = JSON.stringify({ evidence: '🧪中文'.repeat(28000) });
  const body = '只读核对下方资料。\n' + ref;
  const blocks = [body, '完整问题\n```js\n' + ref + '\n```\n结尾必须保留', '中文'.repeat(120000), 'a'.repeat(512), '核对数据\n{' + 'x'.repeat(200000)];
  for (const [i, value] of blocks.entries()) {
    const msg = { role: 'user', id: 'msg' + i, source: { kind: 'user' }, content: [text(value)] };
    const event = s.append('user/message', msg, { surfaceOp: 'append' });
    const req = { ...agy, sessionId: s.id, messages: [msg], tools: [{ name: 'run_code' }] };
    const callsBefore = calls.length;
    await Array.fromAsync(runtime.stream(req));
    assert.equal(calls.length, callsBefore + 1);
    const sent = calls.at(-1).messages[0].content[0].text;
    if (i < 2) {
      assert.ok(Buffer.byteLength(sent) <= 128000 && sent.isWellFormed());
      assert.ok(sent.includes(`session_event_read({seq: ${event.seq}})`) && sent.startsWith(value.slice(0, 9)) && sent.endsWith(value.slice(-9)));
      const derivesAfterFirst = deriveCalls;
      await Array.fromAsync(runtime.stream({ ...req, messages: [msg, { role: 'assistant', content: [text('ok')] }] }));
      assert.equal(calls.at(-1).messages[0].content[0].text, sent);
      assert.equal(deriveCalls, derivesAfterFirst);
    } else assert.equal(sent, value);
    assert.equal(origDerive().at(-1).content[0].text, value);
    for (const opt of [{ ...other }, { tools: [] }, { sessionId: 'unrelated' }, { purpose: 'compaction', model: 'agy-tui/other' }, { messages: [{ ...msg, id: 'missing' }] }]) {
      await Array.fromAsync(runtime.stream({ ...req, ...opt }));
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

test('拼图不缩放、并发读图，颜色、顺序与未发送原图在恢复后可核对', async () => {
  const ctx = host(), store = mockImages(ctx), s = setup();
  const red = await screen(store, 1440, 900, '#ff0000');
  const blue = await screen(store, 1440, 900, '#0000ff');
  let inFlight = 0;
  let maxInFlight = 0;
  const origRead = store.readImage;
  store.readImage = async (ref, sig) => {
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise(resolve => setTimeout(resolve, 10));
    try { return await origRead(ref, sig); } finally { inFlight--; }
  };
  const evt = tool(s, 1, [text('start'), red, blue, text('end')]);
  await step(ctx, s, 2);
  assert.equal(maxInFlight, 2);
  const blocks = s.deriveMessages()[0].content;
  assert.equal(blocks.filter(x => x.type === 'image').length, 1);
  const packed = blocks.find(x => x.type === 'image');
  assert.deepEqual([packed.attachment.width, packed.attachment.height], [1440, 1804]);
  const { data } = await origRead(packed.attachment);
  const pix = await sharp(data).removeAlpha().raw().toBuffer();
  assert.deepEqual([...pix.subarray(0, 3)], [255, 0, 0]);
  assert.deepEqual([...pix.subarray(-3)], [0, 0, 255]);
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
  for (const [w, h] of [[1440, 900], [1024, 768], [390, 844], [320, 680]]) {
    const shot = await screen(store, w, h, '#07804c');
    for (let j = 0; j < 2; j++) {
      assistant(s, i); tool(s, i, [shot, shot, shot, shot, shot]);
      await step(ctx, s, i + 1);
      const now = s.deriveMessages();
      assert.deepEqual(now.slice(0, before.length), before);
      before = now;
      i++;
    }
  }
  assert.ok(imageCount(s) <= 35);
  assert.deepEqual(s.deriveMessages()[0].content, uploaded);
  assert.equal((await s.readEvents()).filter(e => e.type === 'image/offload').length, 0);
});

test('过大、尺寸不一致、取消和禁用路径都保留原图，默认不追删截图', async () => {
  for (const mode of ['size', 'mix', 'cancel', 'off', 'label']) {
    const ctx = host({ groupScreenshots: mode !== 'off' }), store = mockImages(ctx), s = setup();
    const a = await screen(store, 48, 22, '#efefef');
    const b = mode === 'mix' ? await screen(store, 20, 22, '#efefef') : a;
    if (mode === 'size') store.imageLimits.maxImagePixels = 1800;
    const ctrl = new AbortController();
    if (mode === 'cancel') store.readImage = async () => { ctrl.abort(); return { data: new Uint8Array() }; };
    const blocks = mode === 'label' ? [a, text('caption'), b] : [a, b];
    tool(s, 1, blocks); await step(ctx, s, 2, agy, ctrl.signal);
    assert.deepEqual(s.deriveMessages()[0].content, blocks);
    assert.equal(s.seq, 2);
  }
});

test('回合边界压缩继承主推理档位并命中真实 agy-tui 热缓存，原生裁剪区间反而失配', async () => {
  const route = { ...agy, reasoningEffort: 'xhigh' };
  const s = setup(route);
  const ctx = host();
  ctx.provide('agents', { get: () => ({ session: s }) });
  const { runtime, calls } = streamHost(ctx, () => [
    { type: 'text-delta', index: 0, text: 'Verified checkpoint summary' },
    { type: 'finish', reason: { kind: 'stop' } },
  ]);
  const sys = { role: 'system', content: [text('System prompt')] };
  s.append('system/message', { message: sys }, { surfaceOp: 'append' });
  const bigRef = '分析资料\n' + JSON.stringify({ data: '汉字'.repeat(46000) });
  const u1 = { role: 'user', id: 'u1', source: { kind: 'user' }, content: [text(bigRef)] };
  s.append('user/message', u1, { surfaceOp: 'append' });
  assistant(s, 1, [text('Turn 1 answer')]);
  const u2 = { role: 'user', id: 'u2', source: { kind: 'user' }, content: [text('Retained follow-up')] };
  s.append('user/message', u2, { surfaceOp: 'append' });
  assistant(s, 2, [text('Turn 2 answer')]);
  const toolsDef = [{ name: 'run_code' }];
  const surface = s.deriveMessages();
  await Array.fromAsync(runtime.stream({ ...route, sessionId: s.id, tools: toolsDef, messages: surface.slice(0, -1) }));
  const mainSent = calls.at(-1).messages;
  const mainWire = toWire(mainSent);
  const answer2 = surface.at(-1).content[0].text;
  const kept = { ...keptRows(normalizeCallIds(mainWire), [answer2]), ...keptReplies([answer2]) };
  const instruction = { role: 'user', content: [text('You are performing a CONTEXT CHECKPOINT COMPACTION. Summarize earlier context.')] };
  const nativeRegion = [surface[0], surface[1], surface[2], instruction];
  const nativeNorm = normalizeCallIds(toWire(nativeRegion));
  assert.equal(matchesRows(kept, nativeNorm.slice(0, 2)), false);
  const compactChunks = await Array.fromAsync(runtime.stream({
    provider: route.provider, model: route.model, purpose: 'compaction', sessionId: s.id, tools: toolsDef, messages: nativeRegion,
  }));
  assert.equal(compactChunks.at(-1).reason.kind, 'stop');
  const sentCompact = calls.at(-1);
  assert.equal(sentCompact.reasoningEffort, 'xhigh');
  assert.match(sentCompact.messages.at(-1).content[0].text, /Compaction scope boundary: The final 2 message/);
  const compactNorm = normalizeCallIds(toWire(sentCompact.messages));
  assert.equal(matchesRows(kept, compactNorm.slice(0, -2)), true);
  assert.equal(matchesReply(kept, compactNorm.at(-2).content), true);
  s.append('user/message', { role: 'user', id: 'u3-unsent', source: { kind: 'user' }, content: [text('Unsent trailing user turn')] }, { surfaceOp: 'append' });
  await Array.fromAsync(runtime.stream({
    provider: route.provider, model: route.model, purpose: 'compaction', sessionId: s.id, tools: toolsDef, messages: nativeRegion,
  }));
  const trimmedCompact = calls.at(-1);
  assert.equal(trimmedCompact.messages.some(m => m.id === 'u3-unsent'), false);
  const trimmedNorm = normalizeCallIds(toWire(trimmedCompact.messages));
  assert.equal(matchesRows(kept, trimmedNorm.slice(0, -2)), true);
  assert.equal(matchesReply(kept, trimmedNorm.at(-2).content), true);
  await Array.fromAsync(runtime.stream({
    provider: route.provider, model: route.model, purpose: 'compaction', sessionId: s.id, messages: [...surface, instruction],
  }));
  assert.equal(calls.at(-1).reasoningEffort, 'xhigh');
  assert.deepEqual(calls.at(-1).tools, toolsDef);
  assert.doesNotMatch(calls.at(-1).messages.at(-1).content[0].text, /Compaction scope boundary/);
  await Array.fromAsync(runtime.stream({
    provider: route.provider, model: route.model, purpose: 'compaction', sessionId: s.id, tools: [], messages: [...surface, instruction],
  }));
  assert.deepEqual(calls.at(-1).tools, toolsDef);
  const offCtx = host({ cacheCompaction: false });
  offCtx.provide('agents', { get: () => ({ session: s }) });
  const off = streamHost(offCtx);
  await Array.fromAsync(off.runtime.stream({ provider: route.provider, model: route.model, purpose: 'compaction', sessionId: s.id, tools: toolsDef, messages: nativeRegion }));
  assert.equal(off.calls.at(-1).messages.length, nativeRegion.length);
  assert.equal(off.calls.at(-1).reasoningEffort, undefined);
  const mountViaCordis = async cfg => {
    const c = new Context();
    c.provide('logger', { info: () => {}, warn: msg => assert.fail(msg) });
    c.provide('agents', { get: () => ({ session: s }) });
    c.provide('tokenMeter', { estimateMessage: () => 10, measure: () => ({ totalTokens: 0, nodes: [] }) });
    c.provide('attachments', {});
    const sh = streamHost(c);
    c.provide('llm', sh.runtime);
    c.plugin(plugin, cfg);
    await new Promise(r => setTimeout(r, 10));
    return { ctx: c, ...sh };
  };
  const legacyOff = await mountViaCordis({ resumeCompaction: false });
  const legacyHeaders = legacyOff.ctx.waterfall({}, 'llm-pi-ai/request-headers', { provider: route.provider, model: route.model, sessionId: s.id }, new Headers(), () => new Headers());
  assert.match(legacyHeaders.get('x-magpie-session') ?? '', /^dsh-main-/);
  await Array.fromAsync(legacyOff.runtime.stream({ provider: route.provider, model: route.model, purpose: 'compaction', sessionId: s.id, tools: toolsDef, messages: nativeRegion }));
  assert.equal(legacyOff.calls.at(-1).messages.length, nativeRegion.length);
  assert.equal(legacyOff.calls.at(-1).reasoningEffort, undefined);
  const newWins = await mountViaCordis({ cacheCompaction: true, resumeCompaction: false });
  await Array.fromAsync(newWins.runtime.stream({ provider: route.provider, model: route.model, purpose: 'compaction', sessionId: s.id, tools: toolsDef, messages: nativeRegion }));
  assert.equal(newWins.calls.at(-1).reasoningEffort, 'xhigh');
});

test('回合中段压缩命中真实 agy-tui parked 前缀，遇到 tool_handoff 或 overflow 自动安全回退', async () => {
  const route = { ...agy, reasoningEffort: 'low' };
  const s = setup(route);
  const ctx = host();
  ctx.provide('agents', { get: () => ({ session: s }) });
  let mode = 'ok';
  const { runtime, calls } = streamHost(ctx, req => {
    if (mode === 'handoff' && req.tools?.length) {
      return [
        { type: 'block-end', index: 0, block: { type: 'tool-call', id: 'c-held', name: 'run_code', arguments: '{}' } },
        { type: 'finish', reason: { kind: 'tool-calls' } },
      ];
    }
    if (mode === 'empty' && req.tools?.length) {
      return [{ type: 'finish', reason: { kind: 'error', failure: { code: 'EMPTY_RESPONSE', message: 'empty completion' } } }];
    }
    if (mode === 'blank-stop' && req.tools?.length) {
      return [{ type: 'text-delta', index: 0, text: '   \n' }, { type: 'finish', reason: { kind: 'stop' } }];
    }
    if (mode === 'overflow' && req.messages.length > 4) {
      return [{ type: 'finish', reason: { kind: 'error', failure: { code: 'CONTEXT_WINDOW_EXCEEDED', message: 'too long' } } }];
    }
    return [
      { type: 'text-delta', index: 0, text: 'Mid-turn summary ok' },
      { type: 'finish', reason: { kind: 'stop' } },
    ];
  });
  const sys = { role: 'system', content: [text('System')] };
  s.append('system/message', { message: sys }, { surfaceOp: 'append' });
  s.append('user/message', { role: 'user', id: 'u1', source: { kind: 'user' }, content: [text('Old task')] }, { surfaceOp: 'append' });
  assistant(s, 1, [text('Old answer')]);
  s.append('user/message', { role: 'user', id: 'u2', source: { kind: 'user' }, content: [text('Active task')] }, { surfaceOp: 'append' });
  assistant(s, 2, [{ type: 'tool-call', id: 'c-live', name: 'run_code', arguments: '{"x":1}' }]);
  s.append('tool/result', { turn: 1, step: 2, message: { role: 'tool', source: { kind: 'tool', callId: 'c-live' }, toolCallId: 'c-live', isError: false, content: [text('live output')] } }, { surfaceOp: 'append' });
  const surface = s.deriveMessages();
  const waitingWire = toWire(surface.slice(0, 4));
  const instruction = { role: 'user', content: [text('You are performing a CONTEXT CHECKPOINT COMPACTION. Summarize.')] };
  const nativeRegion = [surface[0], surface[1], surface[2], instruction];
  const req = { provider: route.provider, model: route.model, purpose: 'compaction', sessionId: s.id, tools: [{ name: 'run_code' }], messages: nativeRegion };
  const okRes = await Array.fromAsync(runtime.stream(req));
  assert.equal(okRes.at(-1).reason.kind, 'stop');
  const compactWire = toWire(calls.at(-1).messages);
  const cont = resultOf(compactWire);
  assert.ok(cont && cont.tool.tool_call_id === 'c-live' && cont.notes.length === 1);
  assert.equal(parkedPrefixMatches(waitingWire, compactWire, [], cont.at), true);
  mode = 'handoff';
  const beforeHandoff = calls.length;
  const handoffRes = await Array.fromAsync(runtime.stream(req));
  assert.equal(calls.length, beforeHandoff + 2);
  assert.equal(calls.at(-1).tools, undefined);
  assert.equal(calls.at(-1).messages.length, nativeRegion.length);
  assert.equal(handoffRes.at(-1).reason.kind, 'stop');
  assert.equal(handoffRes.find(c => c.type === 'text-delta').text, 'Mid-turn summary ok');
  mode = 'empty';
  const beforeEmpty = calls.length;
  const emptyRes = await Array.fromAsync(runtime.stream(req));
  assert.equal(calls.length, beforeEmpty + 2);
  assert.equal(calls.at(-1).tools, undefined);
  assert.equal(emptyRes.at(-1).reason.kind, 'stop');
  assert.equal(emptyRes.find(c => c.type === 'text-delta').text, 'Mid-turn summary ok');
  mode = 'blank-stop';
  const beforeBlank = calls.length;
  const blankRes = await Array.fromAsync(runtime.stream(req));
  assert.equal(calls.length, beforeBlank + 2);
  assert.equal(calls.at(-1).tools, undefined);
  assert.equal(blankRes.at(-1).reason.kind, 'stop');
  assert.equal(blankRes.find(c => c.type === 'text-delta').text, 'Mid-turn summary ok');
  mode = 'overflow';
  const beforeOverflow = calls.length;
  const overflowRes = await Array.fromAsync(runtime.stream(req));
  assert.equal(calls.length, beforeOverflow + 2);
  assert.equal(calls.at(-1).messages.length, nativeRegion.length);
  assert.equal(overflowRes.at(-1).reason.kind, 'stop');
  mode = 'ok';
  s.append('developer/message', { turn: 1, step: 3, message: { role: 'developer', content: [text('Tool registry update')] } }, { surfaceOp: 'append' });
  assistant(s, 3, [text('Turn finished after developer update')]);
  const devRes = await Array.fromAsync(runtime.stream({ ...req, tools: undefined }));
  assert.equal(devRes.at(-1).reason.kind, 'stop');
  assert.ok(calls.at(-1).messages.some(m => m.role === 'developer'));
  assert.match(calls.at(-1).messages.at(-1).content[0].text, /Compaction scope boundary/);
});

test('压力预测在新用户轮次跨越阈值时触发一次安全摘要，且不再被 referenceBytes=0 误禁用', async () => {
  const s = setup();
  const ctx = new Context();
  const calls = [];
  const agent = { session: s, options: agy };
  for (let i = 1; i <= 6; i++) {
    s.append('user/message', { role: 'user', id: 'q' + i, source: { kind: 'user' }, content: [text('q')] }, { surfaceOp: 'append' });
    assistant(s, i);
  }
  const cfg = { auto: true, thresholdRatio: 0.8, retainRatio: 0.16, headroomTokens: 65536, modelPolicies: [] };
  const compact = { config: cfg, compactRegion: async (...a) => calls.push(a) };
  ctx.provide('agentPresets', { serviceFor: (a, name) => a === agent && name === 'compaction' ? compact : undefined });
  ctx.provide('logger', { warn: msg => assert.fail(msg) });
  ctx.provide('llm', { resolveModelInfo: async () => ({ context: { contextWindow: 512000 } }) });
  ctx.provide('tokenMeter', { estimateMessage: m => m.content[0].text.length / 4, measure: () => ({ totalTokens: 374000, nodes: s.surface.nodes.map(seq => ({ seq, tokens: 32000 })) }) });
  plugin.apply(ctx, { referenceBytes: 0 });
  const invoke = (stepNumber, size, choice = agy) => {
    const msg = { role: 'user', source: { kind: 'user' }, id: 'new', content: [text('a'.repeat(size))] };
    return ctx.waterfall({}, 'agent/pre-step', { agent, turn: 7, step: stepNumber, messages: [msg], modelSelection: choice, signal }, async () => ({ ...decision, messages: [msg] }));
  };
  await invoke(1, 1000); await invoke(2, 150000); await invoke(1, 150000, other);
  cfg.auto = false; await invoke(1, 150000); cfg.auto = true;
  assert.equal(calls.length, 0);
  await invoke(1, 150000);
  assert.equal(calls.length, 1);
  const [start, end, owner, abort] = calls[0];
  assert.equal(start, s.surface.nodes[0]);
  assert.equal(s.deriveMessages()[s.surface.nodes.indexOf(end)].role, 'assistant');
  assert.ok(end < s.surface.nodes.at(-2));
  assert.equal(owner, agent); assert.equal(abort, signal);
});

test('主请求规范化冻结工具 schema 键序，同路由压缩主路径对齐 maxTokens 且回退保留原上限', async () => {
  const route = { provider: 'magpie', model: 'agy-tui/gemini-4-neon', reasoningEffort: 'xhigh' };
  const unsortedTool = Object.freeze({
    name: 'run_code',
    description: 'Run code',
    parameters: Object.freeze({
      type: 'object',
      properties: Object.freeze({ code: Object.freeze({ type: 'string', description: 'src' }) }),
      required: Object.freeze(['code']),
    }),
  });
  const frozenTools = Object.freeze([unsortedTool]);
  const s = setup(route, [], frozenTools);
  const ctx = host();
  ctx.provide('agents', { get: id => id === s.id ? { session: s } : undefined });
  let mode = 'ok';
  const { runtime, calls } = streamHost(ctx, req => {
    if (mode === 'handoff' && req.tools?.length) {
      return [{ type: 'finish', reason: { kind: 'tool-calls' } }];
    }
    return [{ type: 'text-delta', index: 0, text: 'summary ok' }, { type: 'finish', reason: { kind: 'stop' } }];
  });
  const sys = { role: 'system', content: [text('System')] };
  s.append('system/message', { message: sys }, { surfaceOp: 'append' });
  s.append('user/message', { role: 'user', id: 'u1', source: { kind: 'user' }, content: [text('Task')] }, { surfaceOp: 'append' });
  assistant(s, 1, [{ type: 'tool-call', id: 'c1', name: 'run_code', arguments: '{}' }]);
  s.append('tool/result', { turn: 1, step: 1, message: { role: 'tool', source: { kind: 'tool', callId: 'c1' }, toolCallId: 'c1', isError: false, content: [text('ok')] } }, { surfaceOp: 'append' });
  const surface = s.deriveMessages();
  await Array.fromAsync(runtime.stream(Object.freeze({ ...route, sessionId: s.id, tools: frozenTools, messages: surface })));
  assert.deepEqual(Object.keys(calls.at(-1).tools[0].parameters), ['properties', 'required', 'type']);
  assert.deepEqual(Object.keys(unsortedTool.parameters), ['type', 'properties', 'required']);
  await Array.fromAsync(runtime.stream({ provider: 'magpie', model: 'group/deepseek-v4', sessionId: s.id, tools: frozenTools, messages: surface }));
  assert.equal(calls.at(-1).tools, frozenTools);
  const instruction = { role: 'user', content: [text('You are performing a CONTEXT CHECKPOINT COMPACTION. Summarize.')] };
  const compReq = { provider: route.provider, model: route.model, purpose: 'compaction', maxTokens: 16384, sessionId: s.id, messages: [surface[0], surface[1], instruction] };
  await Array.fromAsync(runtime.stream(compReq));
  assert.equal(calls.at(-1).maxTokens, undefined);
  assert.deepEqual(Object.keys(calls.at(-1).tools[0].parameters), ['properties', 'required', 'type']);
  mode = 'handoff';
  await Array.fromAsync(runtime.stream(compReq));
  assert.equal(calls.at(-2).maxTokens, undefined);
  assert.equal(calls.at(-1).maxTokens, 16384);
  assert.equal(calls.at(-1).tools, undefined);
  mode = 'ok';
  const s32k = setup({ ...route, maxTokens: 32768 }, [], frozenTools);
  s32k.append('system/message', { message: sys }, { surfaceOp: 'append' });
  s32k.append('user/message', { role: 'user', id: 'u1', source: { kind: 'user' }, content: [text('Task')] }, { surfaceOp: 'append' });
  assistant(s32k, 1, [{ type: 'tool-call', id: 'c1', name: 'run_code', arguments: '{}' }]);
  s32k.append('tool/result', { turn: 1, step: 1, message: { role: 'tool', source: { kind: 'tool', callId: 'c1' }, toolCallId: 'c1', isError: false, content: [text('ok')] } }, { surfaceOp: 'append' });
  const ctx32k = host();
  ctx32k.provide('agents', { get: id => id === s32k.id ? { session: s32k } : undefined });
  const h32k = streamHost(ctx32k, [{ type: 'text-delta', index: 0, text: 'summary ok' }, { type: 'finish', reason: { kind: 'stop' } }]);
  const surf32k = s32k.deriveMessages();
  await Array.fromAsync(h32k.runtime.stream({ ...compReq, sessionId: s32k.id, messages: [surf32k[0], surf32k[1], instruction] }));
  assert.equal(h32k.calls.length, 1);
  assert.equal(h32k.calls[0].maxTokens, 32768);
  const toolHist = Object.freeze({
    tools: frozenTools,
    updates: Object.freeze([{ messageId: 'dev-add', additions: frozenTools }]),
  });
  const devMsg = { role: 'developer', id: 'dev-add', content: [{ type: 'tool-addition', toolName: 'run_code' }] };
  await Array.fromAsync(runtime.stream({ ...route, sessionId: s.id, tools: frozenTools, toolHistory: toolHist, messages: [...surface, devMsg] }));
  const projectedMain = projectToolUpdates(calls.at(-1).messages, calls.at(-1).tools, 'addition-only', calls.at(-1).toolHistory);
  assert.deepEqual(Object.keys(projectedMain.tools[0].parameters), ['properties', 'required', 'type']);
  mode = 'handoff';
  await Array.fromAsync(runtime.stream({ ...compReq, tools: frozenTools, toolHistory: toolHist, messages: [surface[0], surface[1], devMsg, instruction] }));
  assert.equal(calls.at(-1).tools, undefined);
  assert.equal(calls.at(-1).toolHistory, undefined);
  const projectedFallback = projectToolUpdates(calls.at(-1).messages, calls.at(-1).tools, 'addition-only', calls.at(-1).toolHistory);
  assert.equal(projectedFallback.tools, undefined);
  mode = 'ok';
  const noToolSession = setup({ ...route, maxTokens: 24576 }, [], []);
  noToolSession.append('system/message', { message: sys }, { surfaceOp: 'append' });
  noToolSession.append('user/message', { role: 'user', id: 'u1', source: { kind: 'user' }, content: [text('Q1')] }, { surfaceOp: 'append' });
  assistant(noToolSession, 1, [text('A1')]);
  noToolSession.append('user/message', { role: 'user', id: 'u2', source: { kind: 'user' }, content: [text('Q2')] }, { surfaceOp: 'append' });
  assistant(noToolSession, 2, [text('A2')]);
  const noToolSurf = noToolSession.deriveMessages();
  const noToolCtx = host();
  noToolCtx.provide('agents', { get: id => id === noToolSession.id ? { session: noToolSession } : undefined });
  let noToolMode = 'ok';
  const noToolHost = streamHost(noToolCtx, req => {
    if (noToolMode === 'empty-expanded' && req.messages.length > 4) return [{ type: 'finish', reason: { kind: 'stop' } }];
    return [{ type: 'text-delta', index: 0, text: 'tool-less summary ok' }, { type: 'finish', reason: { kind: 'stop' } }];
  });
  await Array.fromAsync(noToolHost.runtime.stream({ provider: route.provider, model: route.model, purpose: 'compaction', maxTokens: 16384, sessionId: noToolSession.id, messages: [...noToolSurf, instruction] }));
  assert.equal(noToolHost.calls.at(-1).maxTokens, 24576);
  noToolMode = 'empty-expanded';
  const beforeNoTool = noToolHost.calls.length;
  const noToolRes = await Array.fromAsync(noToolHost.runtime.stream({ provider: route.provider, model: route.model, purpose: 'compaction', maxTokens: 16384, sessionId: noToolSession.id, messages: [noToolSurf[0], noToolSurf[1], noToolSurf[2], instruction] }));
  assert.equal(noToolHost.calls.length, beforeNoTool + 2);
  assert.equal(noToolHost.calls.at(-2).maxTokens, 24576);
  assert.equal(noToolHost.calls.at(-1).maxTokens, 16384);
  assert.equal(noToolRes.find(c => c.type === 'text-delta').text, 'tool-less summary ok');
  const crossCtx = host();
  crossCtx.provide('agents', { get: id => id === s.id ? { session: s } : undefined });
  const crossHost = streamHost(crossCtx, [{ type: 'finish', reason: { kind: 'tool-calls' } }]);
  await Array.fromAsync(crossHost.runtime.stream({ provider: route.provider, model: 'agy-tui/gemini-4-carbon', purpose: 'compaction', sessionId: s.id, tools: frozenTools, messages: [surface[0], surface[1], instruction] }));
  assert.equal(crossHost.calls.length, 1);
  assert.deepEqual(Object.keys(crossHost.calls[0].tools[0].parameters), ['properties', 'required', 'type']);
});
