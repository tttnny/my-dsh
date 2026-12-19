import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, readdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { nativeModule, toWire, upstream } from './native-modules.mjs';
import { Context } from '@deepseek-ai/cordis';
import { LlmAdapter, LlmRuntime } from '@deepseek-ai/dsh-llm';
import { buildSessionHeader } from '@deepseek-ai/dsh-session';
import { Session } from '@deepseek-ai/dsh-session-store';
import { ArraySessionData } from '@deepseek-ai/dsh-session-data';
import { apply } from '../lib/index.js';

const file = fileURLToPath(import.meta.url);
const hash = o => createHash('sha256').update(JSON.stringify(o)).digest('hex');
const text = text => ({ type: 'text', text });
const route = { provider: 'magpie', model: 'agy-tui/gemini-4-hydrogen', reasoningEffort: 'low' };
const tools = [{ name: 'run_code', parameters: { type: 'object' }, description: 'test' }];
const sentinel = 'PRIVATE_TEST_VALUE_机密正文';
const [mode, root] = process.argv.slice(2);
const at = name => join(root, name + '.json');
const read = name => JSON.parse(readFileSync(at(name), 'utf8'));
const save = (name, record) => writeFileSync(at(name), JSON.stringify(record));

function session(id, events = []) {
  const header = { config: route, tools };
  const data = new ArraySessionData({ header: buildSessionHeader(id), events, inheritedEventCount: 0 }, { getState: () => ({ meta: {}, value: header }) });
  const s = Session.fromData(data, { mode: events.length ? 'restore' : 'create' });
  if (!events.length) s.append('request/header', { header, reason: 'initial' });
  return s;
}

async function child() {
  const writing = mode === 'write' || mode === 'control';
  const ctx = new Context();
  const live = new Map();
  ctx.provide('agents', { get: id => live.get(id) });
  ctx.provide('logger', { warn: (msg, e) => { throw e ?? Error(msg); } });
  ctx.provide('tokenMeter', { measure: s => ({ totalTokens: 373861, nodes: s.surface.nodes.map(seq => ({ seq, tokens: 40000, heuristicTokens: 40000 })) }), estimateMessage: () => 50 });
  ctx.provide('sessions', { flush: async () => true });
  ctx.provide('sessionProjections', { register: async () => ({ stateOf: () => ({ provider: route.provider, model: route.model }) }) });
  if (mode !== 'control') {
    apply(ctx, mode === 'disabled' ? { cacheCompaction: false, referenceBytes: 0 } : mode === 'different' ? { referenceBytes: 96000 } : {});
  }
  let lastRequest;
  const runtime = new LlmRuntime(ctx);
  runtime.registerAdapter(['magpie'], new class extends LlmAdapter {
    async resolveModel(provider, id) {
      return { provider, id, name: id, context: { contextWindow: 512000 }, reasoning: { efforts: [{ id: 'low', name: 'Low' }] } };
    }
    async *stream(opts) {
      lastRequest = opts;
      if (opts.purpose === 'compaction') yield { type: 'text-delta', index: 0, text: 'Resume with verified facts' };
      yield { type: 'finish', reason: { kind: 'stop' } };
    }
  }());
  const ask = async (s, messages, extra = {}) => {
    lastRequest = undefined;
    const chunks = await Array.fromAsync(runtime.stream({ ...route, sessionId: s.id, tools, messages, ...extra }));
    assert.equal(chunks.at(-1).type, 'finish');
    assert.ok(lastRequest, JSON.stringify(chunks.at(-1).reason));
    return lastRequest;
  };
  const append = (s, m) => s.append(m.role + '/message', m.role === 'user' ? m : { message: m, step: 1, turn: 1 }, { surfaceOp: 'append' });
  const user = (id, value) => ({ id, role: 'user', source: { kind: 'user' }, content: [text(value)] });
  const assistant = (_id, content) => ({ role: 'assistant', source: { kind: 'model', ...route }, content });
  const result = { pid: process.pid };
  const s = session('session-exchange', writing ? [] : read('events'));
  live.set(s.id, { session: s });
  if (writing) {
    append(s, { role: 'system', content: [text('Stable system')] });
    const old = append(s, user('old', sentinel + '\n' + JSON.stringify({ archive: 'A'.repeat(200000) })));
    const end = append(s, assistant('done', [text('decision accepted')]));
    append(s, user('retained', 'keep recent work'));
    append(s, assistant('call', [{ type: 'tool-call', id: 'c1', name: 'run_code', arguments: '{}' }]));
    s.append('tool/result', { turn: 1, step: 1, message: { role: 'tool', source: { kind: 'tool', callId: 'c1' }, toolCallId: 'c1', isError: false, content: [text('original result')] } }, { surfaceOp: 'append' });
    append(s, assistant('tail-done', [text('recent work complete')]));
    const preSurface = s.deriveMessages();
    const preMain = await ask(s, preSurface.slice(0, -1));
    const { keptRows, keptReplies, matchesRows, matchesReply, normalizeCallIds } = await upstream('index.mjs');
    const tailAnswer = preSurface.at(-1).content[0].text;
    const kept = { ...keptRows(normalizeCallIds(toWire(preMain.messages)), [tailAnswer]), ...keptReplies([tailAnswer]) };
    const { default: Engine } = await nativeModule('@deepseek-ai/dsh-compaction-basic', process.env.DSH_COMPACTION);
    s.toolHistory = () => ({ tools, updates: [] });
    const engine = new Engine(ctx, { auto: false });
    s.append('turn/start', { turn: 2 });
    await engine.compactRegion(old.seq, end.seq, { session: s, options: route, ctx }, new AbortController().signal);
    s.append('turn/end', { turn: 2, reason: 'completed' });
    const compactReq = lastRequest;
    const compactNorm = normalizeCallIds(toWire(compactReq.messages));
    result.compactionEffort = compactReq.reasoningEffort ?? null;
    result.compactionHit = compactNorm.length >= 2
      && matchesRows(kept, compactNorm.slice(0, -2))
      && matchesReply(kept, compactNorm.at(-2).content);
    append(s, user('next', 'extra evidence\n' + JSON.stringify({ evidence: 'v'.repeat(200000) })));
    const sent = (await ask(s, s.deriveMessages())).messages;
    result.digest = hash(sent);
    result.cleanPrefix = !sent.some(m => m.content.some(b => b.type === 'text' && b.text.includes('Archived excerpts')));
    result.preview = sent.at(-1).content[0].text.includes('Reference excerpt');
    if (mode === 'write') {
      save('events', await s.readEvents());
      save('outbound', sent);
    }
  } else {
    const raw = s.deriveMessages();
    const sent = (await ask(s, raw)).messages;
    result.digest = hash(sent);
    result.preview = sent.at(-1).content[0].text.includes('Reference excerpt');
    if (mode === 'disabled') {
      assert.deepEqual(sent, raw);
    } else if (mode === 'different') {
      assert.notEqual(hash(sent), hash(read('outbound')));
      assert.equal(result.preview, true);
    } else {
      const prior = read('outbound');
      result.equal = JSON.stringify(prior) === JSON.stringify(sent);
      const follow = (await ask(s, [...raw, assistant('again', [text('ok')])])).messages;
      result.append = hash(follow.slice(0, -1)) === hash(prior);
      const { parkedPrefixMatches } = await upstream('index.mjs');
      result.agy = parkedPrefixMatches(toWire(prior), toWire(follow));
      result.agyControl = parkedPrefixMatches(toWire(prior), toWire([...raw, assistant('again', [text('ok')])]));
    }
  }
  await ctx.fiber.dispose();
  process.stdout.write(JSON.stringify(result));
}

if (mode && mode !== '--quick') await child();
else {
  const temp = resolve(dirname(file), '../../../tmp');
  mkdirSync(temp, { recursive: true });
  const dir = mkdtempSync(join(temp, 'agy-restart-'));
  const run = phase => {
    const r = spawnSync(process.execPath, [file, phase, dir], { encoding: 'utf8', timeout: 15000 });
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout);
  };
  try {
    const a = run('write');
    const ctrl = run('control');
    const extraFiles = readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter(f => f.isFile() && !['events.json', 'outbound.json'].includes(f.name));
    assert.equal(extraFiles.length, 0);
    assert.equal(a.compactionEffort, 'low');
    assert.equal(a.compactionHit, true);
    assert.equal(ctrl.compactionHit, false);
    assert.equal(a.cleanPrefix, true);
    assert.equal(a.preview, true);
    const b = run('restore');
    assert.notEqual(a.pid, b.pid);
    assert.equal(b.equal, true);
    assert.equal(b.append, true);
    assert.equal(b.preview, true);
    assert.equal(b.agy, true);
    assert.equal(b.agyControl, false);
    if (mode !== '--quick') {
      run('disabled');
      run('different');
    }
    process.stdout.write(JSON.stringify({
      processes: [a.pid, b.pid],
      compactionHit: a.compactionHit,
      controlCompactionHit: ctrl.compactionHit,
      cleanPrefix: a.cleanPrefix,
      zeroDiskStore: extraFiles.length === 0,
      same: b.equal,
      preview: b.preview,
      stableAppend: b.append,
      upstreamMatch: b.agy,
      control: b.agyControl,
    }, null, 2) + '\n');
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
