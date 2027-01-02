import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { rmSync } from 'node:fs';
import fsPromises, * as fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { mock } from 'node:test';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  decideRewrite,
  outcomeReason,
} from '../src/server/dispatch.ts';
import {
  buildJudgeRequest,
  buildProbeRequest,
  clipRuleDescription,
  composeJudgeSubject,
  DESCRIPTION_MAX_CHARS,
  isRowEnabled,
  numberTypeRows,
  readChoice,
  readJudgeAnswer,
  selectableRows,
  SUBJECT_HEAD_CHARS,
  SUBJECT_TAIL_CHARS,
} from '../src/server/judge-prompt.ts';
import { judgeTaskType, probeJudge } from '../src/server/judge-client.ts';
import {
  LogStore, LOG_KEEP, LOG_PAGE_LIMIT, LOG_FILE_MAX_BYTES, LOG_TASK_MAX_BYTES, LOG_DESCRIPTION_MAX_BYTES,
  LOG_COMPACT_LINES,
} from '../src/server/log-store.ts';
import { readConfigRows, readConfigState } from '../src/server/config.ts';
import { isSubagent, readDelegatedTask } from '../src/server/identity.ts';
import { resolveSessionChoice } from '../src/enablement.ts';
import { JudgeBudget } from '../src/server/judge-budget.ts';
import { createJudgePolicy } from '../src/server/judge-policy.ts';
import { isInsecureHttpEndpoint, resolveEndpointUrl } from '../src/server/endpoint.ts';
import {
  createFetchRoutes,
  LOG_ROUTE_PATH,
  PROBE_ROUTE_PATH,
} from '../src/server/router.ts';

const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'));

const tmpRoot = join(root, '..', '..', 'tmp');
await fs.mkdir(tmpRoot, { recursive: true });
const tmpHome = await fs.mkdtemp(join(tmpRoot, 'judge-log-'));
process.on('exit', () => {
  try {
    rmSync(tmpHome, { recursive: true, force: true });
  } catch {
  }
});

function newLog(fileName = 'judgements.json') {
  return new LogStore(join(tmpHome, fileName));
}

async function readLogLines(file) {
  const content = await fs.readFile(file, 'utf8');
  if (content.trim() === '') return [];
  if (content.trimStart().startsWith('[')) return JSON.parse(content);
  return content.split('\n').filter((line) => line.trim() !== '').map((line) => JSON.parse(line));
}

function entryAt(typeId) {
  return {
    typeId, provider: 'p', model: 'm', effort: 'low', at: typeId,
    latencyMs: 1, metrics: { judgeModel: 'judge-x', optionCount: 2, subjectLength: 5 },
  };
}

function withoutId({ id, ...entry }) {
  assert.match(id, /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i);
  return entry;
}

let passed = 0;
let total = 0;
async function test(label, fn) {
  total += 1;
  try {
    await fn();
    passed += 1;
    console.log(`  ok   ${label}`);
  } catch (error) {
    console.error(`  FAIL ${label}: ${error.message}`);
    throw error;
  }
}

function row(overrides = {}) {
  return {
    id: 1,
    enabled: true,
    description: '机械修改',
    provider: 'd1api',
    model: 'deepseek-v4.1-flash',
    effort: 'low',
    ...overrides,
  };
}

const routeJudgeEndpoint = { url: 'http://judge.invalid', model: 'judge-x', apiKey: '' };

function routeFor(path, overrides = {}) {
  const route = createFetchRoutes({
    log: () => ({ entries: [], recovered: false }),
    probe: async () => ({ ok: false, latencyMs: 0, reason: 'unconfigured' }),
    ...overrides,
  }).find((candidate) => candidate.path === path);
  assert.ok(route, `路由已注册：${path}`);
  return route;
}

console.log(`# ${root}`);

await test('判断成功时三项一起写出', () => {
  const outcome = { kind: 'matched', row: row(), latencyMs: 12 };
  const decision = decideRewrite(outcome);
  assert.equal(decision.kind, 'rewrite');
  assert.deepEqual(decision.rewrite, {
    provider: 'd1api',
    model: 'deepseek-v4.1-flash',
    reasoningEffort: 'low',
  });
});

await test('判断失败时一个字段都不写', () => {
  for (const reason of ['unreachable', 'timeout', 'unmatched', 'incomplete']) {
    const decision = decideRewrite({ kind: 'fallback', reason, latencyMs: 3 });
    assert.equal(decision.kind, 'none', `reason=${reason} 不该产生改写`);
  }
});

await test('行里缺提供方或强度时也不写', () => {
  for (const broken of [
    row({ provider: '' }),
    row({ model: '' }),
    row({ effort: '' }),
    row({ model: '   ' }),
  ]) {
    const decision = decideRewrite({ kind: 'matched', row: broken, latencyMs: 1 });
    assert.equal(decision.kind, 'none', `残缺行 ${JSON.stringify(broken)} 不该产生改写`);
  }
});

await test('改写时三项齐全，强度不被丢掉', () => {
  const decision = decideRewrite({ kind: 'matched', row: row({ effort: 'max' }), latencyMs: 1 });
  assert.equal(decision.kind, 'rewrite');
  assert.equal(decision.rewrite.provider, 'd1api');
  assert.equal(decision.rewrite.model, 'deepseek-v4.1-flash');
  assert.equal(decision.rewrite.reasoningEffort, 'max');
});

await test('选择模型默认强度时，交给 Host 解析强度', () => {
  const configured = row({ effort: '', useDefaultEffort: true });
  assert.deepEqual(selectableRows([configured]), [configured]);
  assert.deepEqual(decideRewrite({ kind: 'matched', row: configured, latencyMs: 1 }), {
    kind: 'rewrite', rewrite: { provider: configured.provider, model: configured.model },
  });
});

await test('只把填全的行交给判断模型', () => {
  const rows = [
    row({ id: 1 }),
    row({ id: 2, model: '' }),
    row({ id: 3, effort: '  ' }),
    row({ id: 4, provider: '' }),
    row({ id: 5, model: 'kimi-k3', provider: 'a6api', effort: 'high' }),
  ];
  const usable = selectableRows(rows);
  assert.deepEqual(usable.map((r) => r.id), [1, 5]);
});

await test('关掉的行不交给判断模型，哪怕它填得全', () => {
  const rows = [
    row({ id: 1 }),
    row({ id: 0, enabled: false, description: '暂时关掉的' }),
    row({ id: 2, description: '评审代码' }),
  ];
  assert.deepEqual(selectableRows(rows).map((r) => r.description), ['机械修改', '评审代码']);
});

await test('缺 enabled 的行当作打开，只有显式 false 才算关掉', () => {
  assert.equal(isRowEnabled({}), true);
  assert.equal(isRowEnabled({ enabled: undefined }), true);
  assert.equal(isRowEnabled({ enabled: true }), true);
  assert.equal(isRowEnabled({ enabled: false }), false);
});

await test('编号只数交给判断模型的行，按清单顺序从 1 连续', () => {
  const numbered = numberTypeRows([
    { enabled: true, description: 'a', provider: 'p', model: 'm1', effort: 'low' },
    { enabled: false, description: 'b', provider: 'p', model: 'm2', effort: 'low' },
    { enabled: true, description: 'c', provider: 'p', model: 'm3', effort: 'low' },
    { description: 'd', provider: 'p', model: 'm4', effort: 'low' },
  ]);
  assert.deepEqual(numbered.map((r) => r.id), [1, 0, 2, 3], '关掉的行不带编号，后面的行接上');
  assert.deepEqual(numbered.map((r) => r.description), ['a', 'b', 'c', 'd'], '顺序就是清单顺序');
});

await test('编号跳过没填全的行，有效列表没有缺号', () => {
  const numbered = numberTypeRows([
    { enabled: true, description: 'a', provider: 'p', model: 'm1', effort: 'low' },
    { enabled: true, description: 'b', provider: 'p', model: '', effort: 'low' },
    { enabled: true, description: 'c', provider: 'p', model: 'm3', effort: 'low' },
  ]);
  assert.deepEqual(numbered.map((r) => r.id), [1, 0, 2], '没填全的行同样不带编号');
  const offered = selectableRows(numbered);
  assert.deepEqual(offered.map((r) => r.id), [1, 2], '交给判断模型的编号连续，没有缺号');
  assert.deepEqual(
    Object.keys(buildJudgeRequest(offered, 'judge-x', '任务正文').questions.task_type.criteria),
    ['1', '2'],
  );
});

await test('一行都没打开时没有任何编号', () => {
  assert.deepEqual(numberTypeRows([
    { enabled: false, provider: 'p', model: 'm', effort: 'low' },
    { enabled: false, provider: 'p', model: 'm', effort: 'low' },
  ]).map((r) => r.id), [0, 0]);
  assert.deepEqual(numberTypeRows([]).map((r) => r.id), []);
});

await test('判断请求的编号连续，关掉的行不在 criteria 里', () => {
  const rows = numberTypeRows([
    { enabled: true, description: '机械修改', provider: 'd1api', model: 'm1', effort: 'low' },
    { enabled: false, description: '暂时关掉的', provider: 'd1api', model: 'm2', effort: 'low' },
    { enabled: true, description: '评审代码', provider: 'a6api', model: 'k3', effort: 'high' },
  ]);
  const request = buildJudgeRequest(selectableRows(rows), 'judge-x', '任务正文');
  assert.deepEqual(request.questions.task_type.criteria, {
    '1': '机械修改', '2': '评审代码',
  });
});

await test('判断请求与答复读取用的是同一份编号', () => {
  const offered = selectableRows(numberTypeRows([
    { enabled: true, description: 'a', provider: 'p', model: 'm1', effort: 'low' },
    { enabled: false, description: 'b', provider: 'p', model: 'm2', effort: 'low' },
    { enabled: true, description: 'c', provider: 'p', model: '', effort: 'low' },
    { enabled: true, description: 'd', provider: 'p', model: 'm4', effort: 'low' },
  ]));
  const request = buildJudgeRequest(offered, 'judge-x', '任务正文');
  assert.deepEqual(request.questions.task_type.criteria, { '1': 'a', '2': 'd' });
  const decision = readJudgeAnswer({ answers: { task_type: { choice: '2' } } }, offered);
  assert.equal(decision.kind, 'row');
  assert.equal(decision.row.description, 'd', '答复的 2 就是预览里编号 2 的那行');
});

await test('答复按打开行的编号认，关掉的行原来的位置由后面的行接上', () => {
  const offered = selectableRows(numberTypeRows([
    { enabled: true, description: 'A', provider: 'p', model: 'm1', effort: 'low' },
    { enabled: false, description: 'B', provider: 'p', model: 'm2', effort: 'low' },
    { enabled: true, description: 'C', provider: 'p', model: 'm3', effort: 'low' },
  ]));
  const decision = readJudgeAnswer({ answers: { task_type: { choice: '2' } } }, offered);
  assert.equal(decision.kind, 'row');
  assert.equal(decision.row.description, 'C');
  assert.equal(readJudgeAnswer({ answers: { task_type: { choice: '3' } } }, offered).kind, 'unmatched');
});

await test('判断选中一个被关掉的行时不改写', () => {
  const outcome = { kind: 'matched', row: row({ enabled: false }), latencyMs: 1 };
  const decision = decideRewrite(outcome);
  assert.equal(decision.kind, 'none');
  assert.equal(outcomeReason(outcome, decision), 'incomplete');
});

await test('改写成功时日志不记原因', () => {
  const outcome = { kind: 'matched', row: row(), latencyMs: 3 };
  assert.equal(outcomeReason(outcome, decideRewrite(outcome)), undefined);
});

await test('保留原路由的原因分别记录，选中的残缺行记 incomplete', () => {
  for (const reason of ['unreachable', 'timeout', 'unmatched']) {
    const outcome = { kind: 'fallback', reason, latencyMs: 3 };
    assert.equal(outcomeReason(outcome, decideRewrite(outcome)), reason);
  }
  const incomplete = { kind: 'matched', row: row({ effort: '' }), latencyMs: 3 };
  assert.equal(outcomeReason(incomplete, decideRewrite(incomplete)), 'incomplete');
});

await test('判断请求只要求选一个已列出的类型编号', () => {
  const request = buildJudgeRequest([row({ id: 1 }), row({ id: 2, description: '评审代码' })], 'judge-x', '任务正文');
  assert.equal(request.model, 'judge-x');
  assert.deepEqual(request.state, { message: '任务正文' });
  assert.deepEqual(Object.keys(request.questions), ['task_type']);
  const question = request.questions.task_type;
  assert.equal(question.type, 'choice');
  assert.deepEqual(question.criteria, { '1': '机械修改', '2': '评审代码' });
  assert.match(question.instructions, /number of exactly one listed type/);
  assert.doesNotMatch(question.instructions, /\bnone\b|catch-all/i);
});

await test('判断请求：超长描述按码点截断并写明省掉多少字', () => {
  const exact = '甲'.repeat(DESCRIPTION_MAX_CHARS);
  assert.equal(clipRuleDescription(exact), exact, '刚好到上限不截断');
  const over = exact + '乙'.repeat(5);
  const clipped = clipRuleDescription(over);
  assert.ok(clipped.startsWith(exact));
  assert.match(clipped, /5 characters omitted/);
  assert.equal(clipped.includes('乙'), false);
  const request = buildJudgeRequest([row({ id: 1, description: over })], 'judge-x', '任务正文');
  assert.equal(request.questions.task_type.criteria['1'], clipped);
  const emoji = '😀'.repeat(DESCRIPTION_MAX_CHARS + 1);
  const emojiClipped = clipRuleDescription(emoji);
  assert.ok(emojiClipped.startsWith('😀'.repeat(DESCRIPTION_MAX_CHARS)), '不切开代理对');
  assert.match(emojiClipped, /1 characters omitted/);
});

await test('判断模型的输入：标签在前、任务正文在后', () => {
  assert.equal(
    composeJudgeSubject('评审一处改动', '评审 src 下这一组改动，只看不写'),
    'Delegation label: 评审一处改动\n\n评审 src 下这一组改动，只看不写',
  );
});

await test('没有标签时只发任务正文，不留空标签行', () => {
  assert.equal(composeJudgeSubject('', '把测试跑一遍'), '把测试跑一遍');
  assert.equal(composeJudgeSubject('   ', '把测试跑一遍'), '把测试跑一遍');
});

await test('只有标签没有任务正文时只发标签', () => {
  assert.equal(composeJudgeSubject('评审一处改动', ''), 'Delegation label: 评审一处改动');
  assert.equal(composeJudgeSubject('评审一处改动', '   '), 'Delegation label: 评审一处改动');
});

await test('两样都没有时输入为空，判断仍然照常发出去', () => {
  assert.equal(composeJudgeSubject('', ''), '');
});

await test('短任务原样发，一个字都不动', () => {
  const task = '把测试跑一遍，跑完把失败的用例名贴回来。';
  assert.equal(composeJudgeSubject('', task), task);
});

await test('长任务留开头与结尾，中间省掉的字数写明白', () => {
  const head = '甲'.repeat(SUBJECT_HEAD_CHARS);
  const middle = '乙'.repeat(500);
  const tail = '丙'.repeat(SUBJECT_TAIL_CHARS);
  const subject = composeJudgeSubject('', head + middle + tail);
  assert.ok(subject.startsWith(head), '开头照留');
  assert.ok(subject.endsWith(tail), '结尾照留');
  assert.doesNotMatch(subject, /乙/, '中间那段不在里面');
  assert.match(subject, /500 characters omitted/);
});

await test('刚好到上限的任务不算被截断', () => {
  const exact = '丁'.repeat(SUBJECT_HEAD_CHARS + SUBJECT_TAIL_CHARS);
  assert.equal(composeJudgeSubject('', exact), exact);
  assert.doesNotMatch(composeJudgeSubject('', exact), /omitted/);
});

await test('答复读取：三种形状都认', () => {
  assert.equal(readChoice({ answers: { task_type: { choice: '3' } } }), '3');
  assert.equal(readChoice({ task_type: { choice: '3' } }), '3');
  assert.equal(readChoice({ task_type: '3' }), '3');
  assert.equal(readChoice({ answers: { task_type: { choice: 3 } } }), '3');
  assert.equal(readChoice({ answers: { task_type: { choice: '  2  ' } } }), '2', '首尾空白要剪掉');
});

await test('答复读取：空值和无效形状算没有答复', () => {
  for (const payload of [
    undefined,
    null,
    {},
    { answers: {} },
    { answers: { task_type: {} } },
    { answers: { task_type: { choice: '' } } },
    { answers: { task_type: { choice: '   ' } } },
    { answers: { task_type: { choice: {} } } },
    { answers: { other: { choice: '1' } } },
  ]) {
    assert.equal(readChoice(payload), undefined, `${JSON.stringify(payload)} 应算没有答复`);
  }
});

await test('答复匹配：编号对上清单才算选中', () => {
  const selected = row({ id: 3, description: '其他可处理任务' });
  const rows = [row({ id: 1 }), row({ id: 0, enabled: false }), selected];
  for (const choice of ['3', 3]) {
    assert.deepEqual(readJudgeAnswer({ answers: { task_type: { choice } } }, rows), { kind: 'row', row: selected });
  }
  for (const choice of [' 3 ', '\n3', '\t3\n']) {
    assert.deepEqual(readJudgeAnswer({ answers: { task_type: { choice } } }, rows), { kind: 'row', row: selected }, `带空白的 ${JSON.stringify(choice)} 也是这个编号`);
  }
  assert.deepEqual(readJudgeAnswer({ answers: { task_type: { choice: ' 1 ' } } }, rows), { kind: 'row', row: rows[0] });
  assert.deepEqual(readJudgeAnswer({ answers: { task_type: { choice: '\n1' } } }, rows), { kind: 'row', row: rows[0] });
  for (const choice of ['03', '+3', '3.0', '3e0', '0x3', '0b11', 'none', ' none ', 'Option 3']) {
    assert.equal(readJudgeAnswer({ task_type: choice }, rows).kind, 'unmatched', `不能把 ${JSON.stringify(choice)} 当成规范编号`);
  }
  assert.equal(readJudgeAnswer({ answers: { task_type: { choice: '2' } } }, rows).kind, 'unmatched');
  assert.equal(readJudgeAnswer({ task_type: 0 }, rows).kind, 'unmatched');
  assert.equal(readJudgeAnswer({ answers: { task_type: { choice: '评审' } } }, rows).kind, 'unmatched');
  assert.equal(readJudgeAnswer({ answers: { task_type: {} } }, rows).kind, 'empty');
});

await test('判断调用：连不上时落到 unreachable，不抛错', async () => {
  const outcome = await judgeTaskType(
    { url: 'http://127.0.0.1:1/v1/systemone', model: 'judge-x', apiKey: '' },
    [row()],
    '任务正文',
    async () => {
      throw new Error('connection refused');
    },
  );
  assert.equal(outcome.kind, 'fallback');
  assert.equal(outcome.reason, 'unreachable');
});

await test('判断调用：端点答非 200 时也落到 unreachable', async () => {
  const outcome = await judgeTaskType(
    { url: 'http://judge.invalid', model: 'judge-x', apiKey: '' },
    [row()],
    '任务正文',
    async () => new Response('nope', { status: 500 }),
  );
  assert.equal(outcome.kind, 'fallback');
  assert.equal(outcome.reason, 'unreachable');
});

await test('判断调用：答复里的编号对不上清单时落到 unmatched', async () => {
  const outcome = await judgeTaskType(
    { url: 'http://judge.invalid', model: 'judge-x', apiKey: '' },
    [row({ id: 1 })],
    '任务正文',
    async () => new Response(JSON.stringify({ answers: { task_type: { choice: '9' } } }), { status: 200 }),
  );
  assert.equal(outcome.kind, 'fallback');
  assert.equal(outcome.reason, 'unmatched');
});

await test('判断调用：答复为空时落到 unmatched', async () => {
  const outcome = await judgeTaskType(
    { url: 'http://judge.invalid', model: 'judge-x', apiKey: '' },
    [row({ id: 1 })],
    '任务正文',
    async () => new Response(JSON.stringify({ answers: { task_type: {} } }), { status: 200 }),
  );
  assert.equal(outcome.kind, 'fallback');
  assert.equal(outcome.reason, 'unmatched');
});

await test('判断调用：返回 none 时保留原路由并记录 unmatched', async () => {
  const outcome = await judgeTaskType(
    { url: 'http://judge.invalid', model: 'judge-x', apiKey: '' },
    [row()],
    '任务正文',
    async () => Response.json({ answers: { task_type: { choice: 'none' } } }),
  );
  assert.equal(outcome.kind, 'fallback');
  assert.equal(outcome.reason, 'unmatched');
  assert.equal(outcome.metrics.optionCount, 1);
  const decision = decideRewrite(outcome);
  assert.deepEqual(decision, { kind: 'none' });
  assert.equal(outcomeReason(outcome, decision), 'unmatched');
});

await test('判断调用：成功时带回选中的行与耗时', async () => {
  const outcome = await judgeTaskType(
    { url: 'http://judge.invalid', model: 'judge-x', apiKey: 'k' },
    [row({ id: 2, description: '评审代码' })],
    '任务正文',
    async () => new Response(JSON.stringify({ answers: { task_type: { choice: '2' } } }), { status: 200 }),
  );
  assert.equal(outcome.kind, 'matched');
  assert.equal(outcome.row.description, '评审代码');
  assert.equal(Object.hasOwn(outcome, 'latencyMs'), false, '耗时只从 PhaseTimings 读，不再另带一份');
  assert.deepEqual(outcome.metrics, { judgeModel: 'judge-x', optionCount: 1, subjectLength: 4 });
  assert.equal(Object.hasOwn(outcome, 'prompt'), false);
});

await test('判断调用：空清单和只有不可选类型的清单都不发请求', async () => {
  for (const rows of [[], [row({ enabled: false }), row({ model: '' })]]) {
    let called = false;
    const outcome = await judgeTaskType(
      { url: 'http://judge.invalid', model: 'judge-x', apiKey: '' },
      rows,
      '任务正文',
      async () => {
        called = true;
        return Response.json({ answers: { task_type: { choice: '1' } } });
      },
    );
    assert.equal(called, false);
    assert.equal(outcome.kind, 'fallback');
    assert.equal(outcome.metrics, undefined);
  }
});

await test('判断调用：超时走 timeout，且不重试', async () => {
  let calls = 0;
  let signal;
  let finishResponse;
  let started;
  const startedPromise = new Promise((resolve) => { started = resolve; });
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const pending = judgeTaskType(
      { url: 'http://judge.invalid', model: 'judge-x', apiKey: '' },
      [row()],
      '任务正文',
      async (_url, init) => {
        calls += 1;
        signal = init.signal;
        started();
        return new Promise((resolve) => { finishResponse = resolve; });
      },
    );
    await startedPromise;
    mock.timers.tick(5000);
    const outcome = await pending;
    assert.equal(calls, 1, '不重试');
    assert.equal(outcome.kind, 'fallback');
    assert.equal(outcome.reason, 'timeout');
    assert.equal(signal.aborted, true);
  } finally {
    finishResponse?.(new Response('{}'));
    mock.timers.reset();
  }
});

await test('日志：读取保留最近 LOG_KEEP 条，新的在前', async () => {
  const store = newLog('keep.json');
  await store.init();
  for (let i = 1; i <= LOG_KEEP + 5; i += 1) store.append(entryAt(i));
  await store.flush();
  const list = await store.readLatest();
  assert.equal(list.length, LOG_KEEP);
  assert.equal(list[0].typeId, LOG_KEEP + 5);
  assert.equal(list[LOG_KEEP - 1].typeId, 6);
});

await test('日志：页面那一层只取最近 10 条，文件里还有更多', async () => {
  const store = newLog('page.json');
  await store.init();
  for (let i = 1; i <= 25; i += 1) store.append(entryAt(i));
  assert.equal(LOG_PAGE_LIMIT, 10);
  const all = store.list();
  const page = all.slice(0, LOG_PAGE_LIMIT);
  assert.equal(page.length, 10);
  assert.equal(page[0].typeId, 25);
  assert.equal(page[9].typeId, 16);
  assert.ok(all.length > page.length, '文件里的记录比页面展示的多');
  await store.flush();
});

await test('日志：换了进程也读得回来', async () => {
  const file = join(tmpHome, 'restart.json');
  const first = new LogStore(file);
  await first.init();
  const input = { ...entryAt(1), id: '177b4a7e-0d45-4592-8417-038f92a9adb1' };
  first.append(input);
  first.append(input);
  const appended = first.list();
  assert.deepEqual(appended.map(withoutId), [entryAt(1), entryAt(1)]);
  assert.equal(new Set([input.id, ...appended.map(({ id }) => id)]).size, 3);
  await first.flush();

  const second = new LogStore(file);
  await second.init();
  assert.deepEqual(second.list(), appended);
});

await test('日志：多个进程竞争恢复时只保留一份损坏备份，继续写入并保留最新记录', async () => {
  const file = join(tmpHome, 'shared.json');
  const damaged = Buffer.from([0x7b, 0xff]);
  await fs.writeFile(file, damaged);
  const url = new URL('../src/server/log-store.ts', import.meta.url).href;
  const writer = [
    `import { LogStore } from ${JSON.stringify(url)};`,
    `import { once } from 'node:events';`,
    'const store = new LogStore(process.argv[1]);',
    'await store.init();',
    'const go = once(process.stdin, "data");',
    'process.stdout.write("ready\\n");',
    'await go;',
    'const block = Number(process.argv[2]);',
    'for (let index = 1; index <= 60; index++) {',
    '  const at = block * 60 + index;',
    '  store.append({ at, typeId: at, provider: "p", model: "m", effort: "low", latencyMs: 1 });',
    '}',
    'await store.flush();',
  ].join('\n');
  const workers = Array.from({ length: 4 }, (_, index) => {
    const child = spawn(process.execPath, ['--input-type=module', '--eval', writer, file, String(index)], {
      stdio: ['pipe', 'pipe', 'inherit'],
    });
    const closed = once(child, 'close');
    const ready = Promise.race([
      once(child.stdout, 'data'),
      closed.then(() => { throw new Error('日志子进程未就绪'); }),
    ]);
    return { child, ready, closed };
  });
  try {
    await Promise.all(workers.map(({ ready }) => ready));
    for (const { child } of workers) child.stdin.end('go');
    for (const { closed } of workers) assert.deepEqual(await closed, [0, null]);
    const reader = new LogStore(file);
    const { entries, recovered } = await reader.readLatestWithRecovery();
    assert.equal(recovered, true);
    assert.deepEqual(entries.map(({ at }) => at), Array.from({ length: LOG_KEEP }, (_, index) => 240 - index));
    assert.equal(new Set(entries.map(({ id }) => id)).size, LOG_KEEP);
    const backups = (await fs.readdir(tmpHome)).filter((name) => name.startsWith('shared.json.corrupt-'));
    assert.equal(backups.length, 1);
    const backup = join(tmpHome, backups[0]);
    assert.deepEqual(await fs.readFile(backup), damaged);
    assert.equal((await fs.stat(backup)).mode & 0o077, 0);
  } finally {
    for (const { child } of workers) child.stdin.end();
    await Promise.allSettled(workers.map(({ closed }) => closed));
  }
});

await test('日志：新详情可跨进程读取，旧记录继续兼容，无关字段被丢弃', async () => {
  const file = join(tmpHome, 'private.json');
  const withText = (id) => ({
    ...entryAt(id),
    requestSummary: 'task text', childLabel: 'task label', parentTitle: 'title text',
    metrics: { ...entryAt(id).metrics, extra: 'private criteria' },
  });
  const legacyFallback = { ...entryAt(1), typeId: null, reason: 'unmatched' };
  await fs.writeFile(file, JSON.stringify([withText(1), withText(1), legacyFallback]), 'utf8');
  const store = new LogStore(file);
  assert.deepEqual(await store.readLatest(), [entryAt(1), entryAt(1), legacyFallback]);
  const details = { taskText: '运行测试\n记录结果', typeDescription: '执行任务' };
  store.append({ ...withText(2), ...details });
  const appended = store.list()[0];
  assert.deepEqual(withoutId(appended), { ...entryAt(2), ...details });
  await store.flush();
  const expected = [appended, entryAt(1), entryAt(1), legacyFallback];
  assert.deepEqual(await readLogLines(file), expected);
  assert.deepEqual(await new LogStore(file).readLatest(), expected);
});

await test('日志：先追加后读盘时，刚记下的一条不会被旧记录盖掉', async () => {
  const file = join(tmpHome, 'race.json');
  await fs.writeFile(file, JSON.stringify([entryAt(1)]), 'utf-8');
  const store = new LogStore(file);
  const loading = store.init();
  store.append(entryAt(2));
  await loading;
  await store.flush();
  const list = store.list();
  assert.deepEqual([withoutId(list[0]), ...list.slice(1)], [entryAt(2), entryAt(1)]);
});

for (const readBeforeWrite of [true, false]) {
  const label = readBeforeWrite
    ? '日志：读到旧文件时保留本地已提交记录，不恢复被本地写入淘汰的旧记录'
    : '日志：本地提交期间读到另一实例的新文件，保留新记录，不恢复已淘汰的旧记录';
  await test(label, async () => {
    const file = join(tmpHome, `read-overlap-${readBeforeWrite}.json`);
    const local = entryAt(2);
    const remote = entryAt(3);
    const legacy = { ...entryAt(1), taskText: '' };
    const sizedLocal = { ...local, id: '177b4a7e-0d45-4592-8417-038f92a9adb1' };
    const bytesWithLocal = Buffer.byteLength(JSON.stringify([sizedLocal, legacy]));
    legacy.taskText = 'x'.repeat(LOG_FILE_MAX_BYTES - bytesWithLocal + Number(readBeforeWrite) + 1);
    await fs.writeFile(file, JSON.stringify([legacy]), 'utf8');

    const store = new LogStore(file);
    const other = new LogStore(file);
    const readFile = fs.readFile;
    const paused = Promise.withResolvers();
    const resume = Promise.withResolvers();
    let intercept = true;
    fsPromises.readFile = async (source, ...args) => {
      if (source !== file || !intercept) return readFile(source, ...args);
      intercept = false;
      const oldBytes = readBeforeWrite ? await readFile(source, ...args) : undefined;
      paused.resolve();
      await resume.promise;
      return oldBytes ?? readFile(source, ...args);
    };
    syncBuiltinESMExports();

    const reading = store.readLatest();
    try {
      await Promise.race([paused.promise, reading.then(() => assert.fail('读盘必须先暂停'))]);
      store.append(local);
      await store.flush();
      const [savedLocal, ...retained] = store.list();
      assert.deepEqual(withoutId(savedLocal), local);
      assert.deepEqual(retained.map(({ at }) => at), readBeforeWrite ? [] : [1]);
      let expected = [savedLocal];
      if (!readBeforeWrite) {
        other.append(remote);
        await other.flush();
        const [savedRemote] = other.list();
        assert.deepEqual(withoutId(savedRemote), remote);
        expected = [savedRemote, savedLocal];
      }
      resume.resolve();
      assert.deepEqual((await reading).map(({ id, at }) => [id, at]), expected.map(({ id, at }) => [id, at]));
      assert.deepEqual(await readLogLines(file), expected);
    } finally {
      resume.resolve();
      await Promise.allSettled([reading, store.flush(), other.flush()]);
      fsPromises.readFile = readFile;
      syncBuiltinESMExports();
    }
  });
}

await test('日志：整理文件后仍在等待的记录只展示一次，期间新追加的记录也会写盘', async () => {
  const file = join(tmpHome, 'rename-race.json');
  await fs.writeFile(file, JSON.stringify([entryAt(1)]), 'utf8');
  const store = new LogStore(file);
  const rename = fs.rename;
  const renamed = Promise.withResolvers();
  const resume = Promise.withResolvers();
  let paused = false;
  fsPromises.rename = async (from, to) => {
    await rename(from, to);
    if (to === file && !paused) {
      paused = true;
      renamed.resolve();
      await resume.promise;
    }
  };
  syncBuiltinESMExports();

  try {
    store.append(entryAt(2));
    const first = store.list()[0];
    await Promise.race([
      renamed.promise,
      store.flush().then(() => assert.fail('整理必须暂停在实际替换完成之后')),
    ]);
    assert.deepEqual(await readLogLines(file), [first, entryAt(1)]);
    assert.deepEqual((await store.readLatest()).map(({ at }) => at), [2, 1]);

    store.append(entryAt(3));
    store.append(entryAt(4));
    assert.deepEqual((await store.readLatest()).map(({ at }) => at), [4, 3, 2, 1]);
    resume.resolve();
    await store.flush();
    assert.deepEqual((await new LogStore(file).readLatest()).map(({ at }) => at), [4, 3, 2, 1]);
    assert.deepEqual(store.list().map(({ at }) => at), [4, 3, 2, 1]);
  } finally {
    resume.resolve();
    await store.flush();
    fsPromises.rename = rename;
    syncBuiltinESMExports();
  }
});

await test('日志：只保存合法的状态、阶段、选中项与阶段耗时', async () => {
  const file = join(tmpHome, 'event.json');
  const store = new LogStore(file);
  const event = {
    status: 'kept', stage: 'preflight', matchedTypeId: 2,
    matchedTypeKey: '177b4a7e-0d45-4592-8417-038f92a9adb1', reason: 'unavailable-route',
  };
  store.append({
    ...entryAt(1), ...event, typeId: null,
    phaseTimingsMs: { eligibility: 0, judge: 1.25, preflight: 2, task: -1, apply: Infinity, unknown: 9 },
  });
  store.append({
    ...entryAt(2), status: 'rewritten', stage: 'answer', matchedTypeId: 1.5,
    matchedTypeKey: 'foreign key', phaseTimingsMs: { judge: '1', apply: NaN }, reason: 'unmatched',
  });
  await store.flush();
  assert.deepEqual((await new LogStore(file).readLatest()).map(withoutId), [
    { ...entryAt(2), reason: 'unmatched' },
    { ...entryAt(1), ...event, typeId: null, phaseTimingsMs: { eligibility: 0, judge: 1.25, preflight: 2 } },
  ]);
});

await test('日志：新详情按 UTF-8 字节截断，旧详情读回时保持原样', async () => {
  const file = join(tmpHome, 'detail-limit.json');
  const details = {
    taskText: '甲🧪'.repeat(LOG_TASK_MAX_BYTES),
    typeDescription: '乙🧪'.repeat(LOG_DESCRIPTION_MAX_BYTES),
  };
  const legacy = { ...entryAt(1), ...details };
  await fs.writeFile(file, JSON.stringify([legacy]), 'utf8');
  const store = new LogStore(file);
  assert.deepEqual(await store.readLatest(), [legacy]);
  store.append({ ...entryAt(2), ...details });
  await store.flush();
  const [appended, old] = await new LogStore(file).readLatest();
  assert.deepEqual(old, legacy);
  for (const [field, limit] of [['taskText', LOG_TASK_MAX_BYTES], ['typeDescription', LOG_DESCRIPTION_MAX_BYTES]]) {
    const prefix = appended[field].slice(0, -1);
    assert.ok(prefix.length > 0 && details[field].startsWith(prefix) && prefix.isWellFormed());
    assert.ok(Buffer.byteLength(appended[field]) <= limit);
    assert.match(appended[field], /…$/);
  }
});

await test('日志：文件大小按实际序列化字节限制，优先保留最新的记录', async () => {
  const file = join(tmpHome, 'file-limit.json');
  const store = new LogStore(file);
  const total = LOG_KEEP / 2;
  const oversized = { ...entryAt(total + 1), taskText: '"'.repeat(LOG_FILE_MAX_BYTES / 2) };
  await fs.writeFile(file, JSON.stringify([oversized]), 'utf8');
  assert.deepEqual(await store.readLatest(), [oversized]);
  for (let i = 1; i <= total; i += 1) {
    store.append({ ...entryAt(i), taskText: '"'.repeat(LOG_TASK_MAX_BYTES) });
  }
  await store.flush();
  const bytes = await fs.readFile(file);
  assert.ok(bytes.length <= LOG_FILE_MAX_BYTES);
  const persisted = await readLogLines(file);
  assert.ok(persisted.length > 1 && persisted.length < total);
  assert.deepEqual(persisted.map(({ at }) => at), Array.from({ length: persisted.length }, (_, index) => total - index));
  assert.deepEqual(store.list(), persisted);
});

await test('日志：同一批并发追加只追加一次，超过上限整理时的新追加落到下一批', async () => {
  const file = join(tmpHome, 'batch.json');
  const store = new LogStore(file);
  await store.init();
  const rename = fsPromises.rename;
  const appendFile = fsPromises.appendFile;
  let rewrites = 0;
  let appends = 0;
  try {
    fsPromises.appendFile = async (target, ...args) => {
      if (target === file) appends += 1;
      return appendFile(target, ...args);
    };
    fsPromises.rename = async (from, to, ...args) => {
      if (to === file) rewrites += 1;
      return rename(from, to, ...args);
    };
    syncBuiltinESMExports();
    for (let i = 1; i <= 40; i += 1) store.append(entryAt(i));
    await store.flush();
    assert.equal(appends, 1, '40 条同步追加只追加一次');
    assert.equal(rewrites, 0, '未超过上限不整理文件');
    assert.equal((await new LogStore(file).readLatest()).length, 40);

    for (let i = 41; i <= 110; i += 1) store.append(entryAt(i));
    await store.flush();
    assert.ok(110 > LOG_COMPACT_LINES);
    assert.equal(rewrites, 1, '超过整理阈值时只整理一次');
    const compacted = await new LogStore(file).readLatest();
    assert.equal(compacted.length, LOG_KEEP);
    assert.equal(compacted[0].typeId, 110);

    const entered = Promise.withResolvers();
    const paused = Promise.withResolvers();
    fsPromises.rename = async (from, to, ...args) => {
      if (to === file) {
        rewrites += 1;
        if (rewrites === 2) {
          entered.resolve();
          await paused.promise;
        }
      }
      return rename(from, to, ...args);
    };
    syncBuiltinESMExports();
    for (let i = 111; i <= 170; i += 1) store.append(entryAt(i));
    await entered.promise;
    for (let i = 171; i <= 175; i += 1) store.append(entryAt(i));
    paused.resolve();
    await store.flush();
    assert.equal(rewrites, 2, '整理期间的新追加合并成下一批，而不是每条重写一次');
    const persisted = await new LogStore(file).readLatest();
    assert.equal(persisted.length, LOG_KEEP);
    assert.deepEqual(persisted.slice(0, 10).map(({ typeId }) => typeId), [175, 174, 173, 172, 171, 170, 169, 168, 167, 166]);
  } finally {
    fsPromises.rename = rename;
    fsPromises.appendFile = appendFile;
    syncBuiltinESMExports();
    await store.flush();
  }
});

await test('日志：缺失文件从空日志起步，数组内的旧记录仍能读取', async () => {
  const missing = newLog('missing.json');
  await missing.init();
  assert.deepEqual(missing.list(), []);
  assert.deepEqual(await missing.readLatestWithRecovery(), { entries: [], recovered: false });

  const partial = join(tmpHome, 'partial.json');
  await fs.writeFile(partial, JSON.stringify([{ typeId: 3, model: 'm' }, null, 'x']), 'utf-8');
  const partialStore = new LogStore(partial);
  await partialStore.init();
  assert.equal(partialStore.list().length, 1);
  assert.equal(partialStore.list()[0].typeId, 3);
  assert.equal(partialStore.list()[0].provider, '');
});

await test('日志：刷新发现 JSON 损坏时重建空日志，追加遇到错误格式时也会恢复', async () => {
  const file = join(tmpHome, 'broken.json');
  const malformed = '{不是 JSON';
  const wrongFormat = '{"records":[]}';
  await fs.writeFile(file, malformed);
  const store = new LogStore(file);
  assert.deepEqual(await store.readLatestWithRecovery(), { entries: [], recovered: true });
  assert.equal(await fs.readFile(file, 'utf8'), '');

  await fs.writeFile(file, wrongFormat);
  store.append(entryAt(1));
  await store.flush();
  const { entries, recovered } = await new LogStore(file).readLatestWithRecovery();
  assert.equal(recovered, true);
  assert.deepEqual(entries.map(withoutId), [entryAt(1)]);
  assert.deepEqual(await readLogLines(file), entries);
  const backups = (await fs.readdir(tmpHome)).filter(name => name.startsWith('broken.json.corrupt-'));
  assert.equal(backups.length, 2);
  const contents = await Promise.all(backups.map(name => fs.readFile(join(tmpHome, name), 'utf8')));
  assert.deepEqual(new Set(contents), new Set([malformed, wrongFormat]));
});

await test('日志：单行损坏时备份原文件并保留其余有效记录', async () => {
  const file = join(tmpHome, 'partial-lines.json');
  const withId = (n) => ({ ...entryAt(n), id: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}` });
  const first = withId(1);
  const second = withId(2);
  const original = `${JSON.stringify(first)}\n{不完整\n${JSON.stringify(second)}\n`;
  await fs.writeFile(file, original, 'utf8');
  const { entries, recovered } = await new LogStore(file).readLatestWithRecovery();
  assert.equal(recovered, true);
  assert.deepEqual(entries.map(withoutId), [entryAt(2), entryAt(1)]);
  const backups = (await fs.readdir(tmpHome)).filter(name => name.startsWith('partial-lines.json.corrupt-'));
  assert.equal(backups.length, 1);
  assert.equal(await fs.readFile(join(tmpHome, backups[0]), 'utf8'), original);
  assert.equal((await fs.readFile(file, 'utf8')).includes('{不完整'), false);
  assert.deepEqual((await readLogLines(file)).map(withoutId), [entryAt(2), entryAt(1)]);
});

await test('日志：权限错误继续报错，重试损坏恢复时复用原备份', async () => {
  const file = join(tmpHome, 'recover-retry.json');
  const damaged = '{不完整';
  await fs.writeFile(file, damaged);
  const store = new LogStore(file);
  const readFile = fs.readFile;
  const rename = fs.rename;
  const denied = Object.assign(new Error('permission denied'), { code: 'EACCES' });
  fsPromises.readFile = async (target, ...args) => {
    if (target === file) throw denied;
    return readFile(target, ...args);
  };
  syncBuiltinESMExports();
  try {
    await assert.rejects(store.readLatestWithRecovery(), { code: 'EACCES' });
    assert.equal((await fs.readdir(tmpHome)).some(name => name.startsWith('recover-retry.json.corrupt-')), false);
  } finally {
    fsPromises.readFile = readFile;
    syncBuiltinESMExports();
  }

  let failBackup = true;
  fsPromises.rename = async (from, to) => {
    if (failBackup ? to.startsWith(`${file}.corrupt-`) : to === file) throw denied;
    await rename(from, to);
  };
  syncBuiltinESMExports();
  try {
    await assert.rejects(store.readLatestWithRecovery(), { code: 'EACCES' });
    assert.equal(await fs.readFile(file, 'utf8'), damaged);
    assert.equal((await fs.readdir(tmpHome)).some(name => name.startsWith('recover-retry.json.corrupt-')), false);

    failBackup = false;
    await assert.rejects(store.readLatestWithRecovery(), { code: 'EACCES' });
    assert.equal(await fs.readFile(file, 'utf8'), damaged);
    const backups = (await fs.readdir(tmpHome)).filter(name => name.startsWith('recover-retry.json.corrupt-'));
    assert.equal(backups.length, 1);
    assert.equal(await fs.readFile(join(tmpHome, backups[0]), 'utf8'), damaged);
  } finally {
    fsPromises.rename = rename;
    syncBuiltinESMExports();
  }

  assert.deepEqual(await store.readLatestWithRecovery(), { entries: [], recovered: true });
  assert.equal(await fs.readFile(file, 'utf8'), '');
  assert.equal((await fs.readdir(tmpHome)).filter(name => name.startsWith('recover-retry.json.corrupt-')).length, 1);
});

await test('日志：读出来的副本改不动内部记录', async () => {
  const store = newLog('copy.json');
  await store.init();
  store.append(entryAt(1));
  store.list()[0].model = 'tampered';
  store.list()[0].metrics.judgeModel = 'tampered';
  assert.deepEqual(withoutId(store.list()[0]), entryAt(1));
  await store.flush();
});

await test('端点地址：没带路径时自动补上，已经带了就不再补', () => {
  assert.equal(resolveEndpointUrl('http://judge.invalid'), 'http://judge.invalid/v1/systemone');
  assert.equal(resolveEndpointUrl('http://judge.invalid/'), 'http://judge.invalid/v1/systemone');
  assert.equal(resolveEndpointUrl('  http://judge.invalid  '), 'http://judge.invalid/v1/systemone');
  assert.equal(resolveEndpointUrl('http://judge.invalid/v1/systemone'), 'http://judge.invalid/v1/systemone');
  assert.equal(resolveEndpointUrl('http://judge.invalid/v1/systemone/'), 'http://judge.invalid/v1/systemone');
  assert.equal(resolveEndpointUrl('http://judge.invalid/systemone'), 'http://judge.invalid/systemone');
  assert.equal(resolveEndpointUrl('http://judge.invalid/v1'), 'http://judge.invalid/v1/systemone', '只差默认路径的后半段');
  assert.equal(resolveEndpointUrl('http://judge.invalid/api'), 'http://judge.invalid/api/v1/systemone');
  assert.equal(resolveEndpointUrl(''), '', '没有地址就没有请求地址');
  assert.equal(resolveEndpointUrl(undefined), '');
});

await test('端点地址：只补路径，保留查询参数和片段', () => {
  assert.equal(resolveEndpointUrl('https://judge.invalid/v1?region=cn'), 'https://judge.invalid/v1/systemone?region=cn');
  assert.equal(resolveEndpointUrl('https://judge.invalid?path=/v1'), 'https://judge.invalid/v1/systemone?path=/v1');
  assert.equal(resolveEndpointUrl('https://judge.invalid/systemone?region=cn#note'), 'https://judge.invalid/systemone?region=cn#note');
  assert.equal(resolveEndpointUrl('http://v1'), 'http://v1/v1/systemone');
});

await test('明文 http 地址：只有本机地址不算明文风险', () => {
  assert.equal(isInsecureHttpEndpoint('https://judge.invalid'), false);
  assert.equal(isInsecureHttpEndpoint('http://localhost:9000'), false);
  assert.equal(isInsecureHttpEndpoint('http://127.0.0.1:9000'), false);
  assert.equal(isInsecureHttpEndpoint('http://[::1]:9000'), false);
  assert.equal(isInsecureHttpEndpoint('http://judge.invalid'), true);
  assert.equal(isInsecureHttpEndpoint(''), false);
});

await test('配置读取：编号按清单顺序给，永远从 1 连着', () => {
  const refs = {
    enabled: { get: () => true },
    takeoverMode: { get: () => 'judge' },
    sessionOverrides: { get: () => ({}) },
    logEnabled: { get: () => true },
    endpointUrl: { get: () => 'http://judge.invalid' },
    judgeModel: { get: () => 'judge-x' },
    fixedRoute: { get: () => ({ provider: '', model: '', effort: '' }) },
    rows: {
      get: () => [
        { description: 'a', provider: 'p', model: 'm1', effort: 'low' },
        { description: 'b', provider: 'p', model: 'm2', effort: 'high' },
      ],
    },
  };
  const config = readConfigState(refs);
  const rows = numberTypeRows(readConfigRows(refs.rows.get()));
  assert.deepEqual(rows.map((r) => r.id), [1, 2]);
  assert.deepEqual(rows.map((r) => r.enabled), [true, true], '存储里没写 enabled 的行当作打开');
  assert.equal(rows[1].description, 'b');
  assert.equal(config.endpointUrl, 'http://judge.invalid/v1/systemone', '读出来的是拼好的完整地址');
  assert.equal(config.logDetails, true);
  assert.equal(config.forceRoute, true);
  assert.equal(readConfigState({ ...refs, logDetails: { get: () => false } }).logDetails, false);
});

await test('配置读取：旧 takeoverMode 仍兼容，显式 forceRoute 优先', () => {
  const make = (takeoverMode, forceRoute) => ({
    enabled: { get: () => true },
    takeoverMode: { get: () => takeoverMode },
    ...(forceRoute === undefined ? {} : { forceRoute: { get: () => forceRoute } }),
    sessionOverrides: { get: () => ({}) },
    logEnabled: { get: () => true },
    endpointUrl: { get: () => '' },
    judgeModel: { get: () => '' },
    fixedRoute: { get: () => ({ provider: '', model: '', effort: '' }) },
    rows: { get: () => [] },
  });
  assert.equal(readConfigState(make('force')).takeoverMode, 'judge');
  assert.equal(readConfigState(make('force')).forceRoute, true);
  assert.equal(readConfigState(make('when-unspecified')).forceRoute, false);
  assert.equal(readConfigState(make('force', false)).forceRoute, false);
  assert.equal(readConfigState(make('when-unspecified', true)).forceRoute, true);
  assert.equal(readConfigState(make('judge')).forceRoute, true);
  assert.equal(readConfigState(make('pstack')).takeoverMode, 'pstack');
});

await test('配置读取：关掉的行留在清单里但不占编号', () => {
  const refs = {
    enabled: { get: () => true },
    takeoverMode: { get: () => 'judge' },
    sessionOverrides: { get: () => ({}) },
    logEnabled: { get: () => true },
    endpointUrl: { get: () => 'http://judge.invalid' },
    judgeModel: { get: () => 'judge-x' },
    fixedRoute: { get: () => ({ provider: '', model: '', effort: '' }) },
    rows: {
      get: () => [
        { description: 'a', provider: 'p', model: 'm1', effort: 'low' },
        { enabled: false, description: 'b', provider: 'p', model: 'm2', effort: 'high' },
        { enabled: true, description: 'c', provider: 'p', model: 'm3', effort: 'low' },
      ],
    },
  };
  const rows = numberTypeRows(readConfigRows(refs.rows.get()));
  assert.deepEqual(rows.map((r) => [r.id, r.enabled]), [[1, true], [0, false], [2, true]]);
  assert.deepEqual(rows.map((r) => r.description), ['a', 'b', 'c'], '顺序就是清单顺序');
});

await test('配置读取：固定模式的固定模型原样读回', () => {
  const refs = {
    enabled: { get: () => true },
    takeoverMode: { get: () => 'fixed' },
    sessionOverrides: { get: () => ({}) },
    logEnabled: { get: () => true },
    endpointUrl: { get: () => '' },
    judgeModel: { get: () => '' },
    fixedRoute: { get: () => ({ provider: 'a6api', model: 'kimi-k3', effort: 'high' }) },
    rows: { get: () => [] },
  };
  const config = readConfigState(refs);
  assert.deepEqual(config.fixedRoute, { provider: 'a6api', model: 'kimi-k3', effort: 'high' });
  assert.equal(config.takeoverMode, 'fixed');
});

await test('连通性检查：一条类型都没有，照样能测出这个模型可用', async () => {
  const seen = [];
  const outcome = await probeJudge(
    { url: 'http://judge.invalid', model: 'judge-x', apiKey: '' },
    async (url, init) => {
      seen.push(JSON.parse(init.body));
      return new Response(JSON.stringify({ answers: { task_type: { choice: '1' } } }), { status: 200 });
    },
  );
  assert.equal(outcome.ok, true, '端点答得出就该算通');
  const criteria = seen[0].questions.task_type.criteria;
  assert.deepEqual(Object.keys(criteria), ['1']);
});

await test('连通性检查：HTTP 失败按原因分类并保留状态码', async () => {
  for (const [status, reason] of [[401, 'authentication'], [403, 'authentication'], [429, 'rate-limited'],
    [502, 'server-error'], [404, 'http-error']]) {
    const outcome = await probeJudge(routeJudgeEndpoint, async () => new Response('nope', { status }));
    assert.equal(outcome.ok, false);
    assert.equal(outcome.reason, reason);
    assert.equal(outcome.httpStatus, status);
  }
});

await test('连通性检查：连不上时给出 unreachable，而不是抛出去', async () => {
  const outcome = await probeJudge(
    { url: 'http://127.0.0.1:1/v1/systemone', model: 'judge-x', apiKey: '' },
    async () => {
      throw new Error('connection refused');
    },
  );
  assert.equal(outcome.ok, false);
  assert.equal(outcome.reason, 'unreachable');
});

await test('连通性检查：地址或模型没填时给出 unconfigured', async () => {
  let called = false;
  const outcome = await probeJudge(
    { url: '  ', model: 'judge-x', apiKey: '' },
    async () => {
      called = true;
      return new Response('{}', { status: 200 });
    },
  );
  assert.equal(outcome.ok, false);
  assert.equal(outcome.reason, 'unconfigured');
  assert.equal(called, false, '没填地址就不该发请求');
});

await test('连通性检查：答复其他编号或 none 时给出 unmatched', async () => {
  for (const choice of ['7', 'none', '01', '0x1', '1e0']) {
    const outcome = await probeJudge(
      { url: 'http://judge.invalid', model: 'judge-x', apiKey: '' },
      async () => Response.json({ answers: { task_type: { choice } } }),
    );
    assert.equal(outcome.ok, false);
    assert.equal(outcome.reason, 'unmatched');
    assert.equal(outcome.httpStatus, 200);
  }
});

await test('连通性检查：不是 JSON 的成功响应也保留 HTTP 状态码', async () => {
  const outcome = await probeJudge(routeJudgeEndpoint, async () => new Response('<html>'));
  assert.equal(outcome.ok, false);
  assert.equal(outcome.reason, 'unmatched');
  assert.equal(outcome.httpStatus, 200);
});

await test('连通性检查的请求体：只带模型，任务正文是那一段固定说明', () => {
  const body = buildProbeRequest('judge-x');
  assert.equal(body.model, 'judge-x');
  assert.equal(body.questions.task_type.type, 'choice');
  assert.match(body.state.message, /连接测试/);
});

await test('探测路由：一条类型都没有也照样去测端点', async () => {
  let requests = 0;
  const route = routeFor(PROBE_ROUTE_PATH, {
    probe: () => probeJudge(routeJudgeEndpoint, async () => {
      requests += 1;
      throw new Error('connection refused');
    }),
  });
  const response = await route.fetch(new Request(`http://host${PROBE_ROUTE_PATH}`, { method: 'POST' }), {});
  const body = await response.json();
  assert.equal(requests, 1);
  assert.equal(body.ok, false);
  assert.equal(body.reason, 'unreachable');
});

await test('探测路由：地址与模型都在、端点答得出时算通（清单仍是空的）', async () => {
  const request = new Request(`http://host${PROBE_ROUTE_PATH}`, { method: 'POST' });
  const route = routeFor(PROBE_ROUTE_PATH, {
    probe: (signal) => {
      assert.equal(signal, request.signal);
      return probeJudge(routeJudgeEndpoint, async () => Response.json({ answers: { task_type: { choice: '1' } } }));
    },
  });
  const response = await route.fetch(request, {});
  const body = await response.json();
  assert.equal(body.ok, true, '端点答得出就该算通，跟类型清单无关');
});

await test('日志路由：磁盘还没读完时也要等，不能报成空日志', async () => {
  let release;
  const gate = new Promise((resolveGate) => { release = resolveGate; });
  const route = routeFor(LOG_ROUTE_PATH, {
    log: async () => {
      await gate;
      return { entries: [entryAt(1)], recovered: true };
    },
  });
  const pending = route.fetch(new Request(`http://host${LOG_ROUTE_PATH}`), {});
  release();
  const body = await (await pending).json();
  assert.equal(body.entries.length, 1, '等到了那条记录，而不是空数组');
  assert.equal(body.recovered, true);
});

await test('日志路由：接口只回最近 10 条，不是文件里的全部', async () => {
  const route = routeFor(LOG_ROUTE_PATH, {
    log: () => ({
      entries: Array.from({ length: 40 }, (_unused, index) => entryAt(40 - index)), recovered: false,
    }),
  });
  const response = await route.fetch(new Request(`http://host${LOG_ROUTE_PATH}`), {});
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.entries.length, 10);
  assert.equal(body.entries[0].typeId, 40, '新的在前');
});

await test('HTTP 路由只保留日志与试通，不再暴露 key-status', () => {
  const routes = createFetchRoutes({
    log: () => ({ entries: [], recovered: false }),
    probe: async () => ({ ok: false, latencyMs: 0, reason: 'unconfigured' }),
  });
  assert.deepEqual(routes.map((route) => route.path), [LOG_ROUTE_PATH, PROBE_ROUTE_PATH]);
});

function policyRefs(overrides = {}) {
  const value = {
    enabled: true,
    takeoverMode: 'fixed',
    forceRoute: true,
    sessionOverrides: {},
    logEnabled: true,
    logDetails: false,
    endpointUrl: '',
    judgeModel: '',
    fixedRoute: { provider: 'p1', model: 'm1', effort: 'low', useDefaultEffort: false },
    rows: [],
    ...overrides,
  };
  return Object.fromEntries(Object.keys(value).map((key) => [key, { get: () => value[key] }]));
}

function budgetRun(fn) {
  const budget = new JudgeBudget();
  return Promise.resolve().then(() => fn(budget)).finally(() => budget.dispose());
}

await test('单次决策共享目录快照：预检与最终确认不重复拉取，跨决策重新读取', async () => {
  const events = [];
  const llm = {
    listModels: async (provider) => { events.push(`list:${provider}`); return [{ id: 'm1' }]; },
    resolveCallConfig: async () => { events.push('resolve'); },
  };
  const policy = createJudgePolicy({
    refs: policyRefs(), llm: () => llm, resolveKey: async () => 'key',
  });
  const runPipeline = () => budgetRun(async (budget) => {
    const plan = policy.prepare(policy.settings());
    assert.notEqual(typeof plan, 'string');
    const result = await policy.evaluateFixed(plan, budget, {});
    if (result.kind !== 'ready') return result;
    const reason = await policy.checkFinalRoute(plan, result.match.route, budget);
    return { ...result, finalReason: reason };
  });

  const first = await runPipeline();
  assert.equal(first.kind, 'ready');
  assert.equal(first.finalReason, undefined);
  assert.deepEqual(events, ['list:p1', 'resolve'], '一次决策内预检与最终确认共用目录快照');

  events.length = 0;
  const second = await runPipeline();
  assert.equal(second.kind, 'ready');
  assert.deepEqual(events, ['list:p1', 'resolve'], '跨决策重新读取目录，不残留 TTL 缓存');
});

await test('同一决策内候选筛选、预检与最终确认只拉一次 listModels', async () => {
  const judgeRefs = policyRefs({
    takeoverMode: 'judge', endpointUrl: 'http://judge.invalid', judgeModel: 'jm',
    rows: [{ enabled: true, description: '机械修改', provider: 'p1', model: 'm1', effort: 'low' }],
  });
  let listCalls = 0;
  const llm = {
    listModels: async () => { listCalls += 1; return [{ id: 'm1' }]; },
    resolveCallConfig: async (route) => route,
  };
  const policy = createJudgePolicy({
    refs: judgeRefs,
    llm: () => llm,
    resolveKey: async () => 'key',
  });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ answers: { task_type: { choice: '1' } } });
  try {
    await budgetRun(async (budget) => {
      const plan = policy.prepare(policy.settings());
      const result = await policy.evaluate(plan, { label: '机械修改', text: '改一行' }, budget, {});
      assert.equal(result.kind, 'ready');
      assert.equal(await policy.checkFinalRoute(plan, result.match.route, budget), undefined);
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.equal(listCalls, 1);
});

await test('单次决策内并发评估共享在途目录请求，失败结果不缓存', async () => {
  const gate = Promise.withResolvers();
  let calls = 0;
  const llm = {
    listModels: async () => {
      calls += 1;
      await gate.promise;
      return [{ id: 'm1' }];
    },
    resolveCallConfig: async () => {},
  };
  const policy = createJudgePolicy({ refs: policyRefs(), llm: () => llm, resolveKey: async () => 'key' });
  const plan = policy.prepare(policy.settings());
  const running = budgetRun(async (budget) => {
    const [a, b] = await Promise.all([
      policy.evaluateFixed(plan, budget, {}),
      policy.evaluateFixed(plan, budget, {}),
    ]);
    return [a, b];
  });
  await new Promise((resolveTick) => setTimeout(resolveTick, 0));
  assert.equal(calls, 1, '同一决策内并发评估共享同一次 listModels');
  gate.resolve();
  const results = await running;
  assert.deepEqual(results.map((result) => result.kind), ['ready', 'ready']);

  let failNext = true;
  let failCalls = 0;
  const failingLlm = {
    listModels: async () => {
      failCalls += 1;
      if (failNext) { failNext = false; throw new Error('catalog boom'); }
      return [{ id: 'm1' }];
    },
    resolveCallConfig: async () => {},
  };
  const failingPolicy = createJudgePolicy({ refs: policyRefs(), llm: () => failingLlm, resolveKey: async () => 'key' });
  const failPlan = failingPolicy.prepare(failingPolicy.settings());
  const failed = await budgetRun((budget) => failingPolicy.evaluateFixed(failPlan, budget, {}));
  assert.equal(failed.kind, 'keep');
  assert.equal(failed.reason, 'catalog-unavailable');
  const retried = await budgetRun((budget) => failingPolicy.evaluateFixed(failPlan, budget, {}));
  assert.equal(retried.kind, 'ready', '失败的 listModels 不留在快照里，重试重新拉取');
  assert.equal(failCalls, 2);
});

await test('显式路由参数：model、provider、reasoning_effort 任一非空均算显式指定', () => {
  const task = { description: '查一下', prompt: '检查目录结构' };
  const parentOf = (args, name = 'subagent') => ({
    header: { id: 'session-main' },
    snapshotEvents: () => [{ type: 'tool/call', data: { name, callId: 'c-1', arguments: JSON.stringify({ ...task, ...args }) } }],
  });
  const child = {
    id: 'child-1', options: { subagentDepth: 1 },
    session: {
      header: { id: 'child-1', parentSession: 'session-main', origin: 'subagent', delegationDepth: 1 },
      snapshotEvents: () => [{ type: 'subagent/descriptor', data: { label: task.description } }],
    },
  };
  const cases = [
    [{}, false],
    [{ model: '' }, false],
    [{ provider: '', reasoning_effort: '' }, false],
    [{ model: 'explicit-model' }, true],
    [{ provider: 'explicit-provider' }, true],
    [{ reasoning_effort: 'high' }, true],
  ];
  for (const [extra, expected] of cases) {
    const parent = parentOf(extra, extra.reasoning_effort ? 'subagent_fork' : 'subagent');
    assert.equal(readDelegatedTask(child, () => parent, false)?.hasExplicitModel, expected, JSON.stringify(extra));
  }
});

await test('会话覆盖三态与遗留值解析：when-unspecified 保留非强制、布尔 true 不随全局模式漂移', () => {
  const resolve = (value, enabled = true, mode = 'judge', forceRoute = true, overrides = { s: value }) =>
    resolveSessionChoice({ overrides, enabled, mode, forceRoute, sessionId: 's' });
  const choice = (overrides, enabled, mode, sessionId) =>
    resolveSessionChoice({ overrides, enabled, mode, forceRoute: true, sessionId }).choice;
  assert.deepEqual(resolve('when-unspecified', true, 'judge', true), { choice: 'judge', forceRoute: false });
  assert.deepEqual(resolve('when-unspecified', true, 'judge', false), { choice: 'judge', forceRoute: false });
  assert.deepEqual(resolve('force', true, 'judge', false), { choice: 'judge', forceRoute: true });
  assert.deepEqual(resolve(true, false, 'judge', true), { choice: 'judge', forceRoute: true });
  assert.deepEqual(resolve(true, true, 'fixed', true), { choice: 'judge', forceRoute: true });
  assert.equal(choice({ s: true }, true, 'fixed', 's'), 'judge');
  assert.equal(choice({ s: false }, true, 'judge', 's'), 'off');
  assert.equal(choice({ s: 'off' }, true, 'judge', 's'), 'off');
  assert.deepEqual(resolve('off', true, 'judge', true), { choice: 'off', forceRoute: true });
  assert.deepEqual(resolve('fixed', true, 'judge', false), { choice: 'fixed', forceRoute: false });
  assert.deepEqual(resolve('judge', true, 'judge', false), { choice: 'judge', forceRoute: false });
  assert.deepEqual(resolve(undefined, true, 'fixed', false), { choice: 'fixed', forceRoute: false });
  assert.deepEqual(resolve(undefined, true, 'pstack', true), { choice: 'pstack', forceRoute: true });
  assert.deepEqual(resolve(undefined, false, 'pstack', true), { choice: 'off', forceRoute: true });
  assert.deepEqual(resolve(undefined, false, 'fixed', true), { choice: 'off', forceRoute: true });
  assert.equal(choice({ s: 'when-unspecified' }, true, 'judge', 's'), 'judge');
  assert.equal(choice({ s: true }, true, 'judge', 'other'), 'judge');
});

await test('isSubagent 只按 header.origin === subagent 判定，不误伤 side、rewind 或旧深度字段', () => {
  const agentWith = (header, options = {}) => ({
    id: header.id ?? 'a', options,
    session: { header, snapshotEvents: () => [] },
  });
  assert.equal(isSubagent(agentWith({ id: 'c1', origin: 'subagent' })), true);
  assert.equal(isSubagent(agentWith({ id: 'c2', origin: 'subagent', delegationDepth: 2, parentSession: 'p' })), true);
  assert.equal(isSubagent(agentWith({ id: 's1', origin: 'side', parentSession: 'p', delegationDepth: 2 }, { subagentDepth: 2 })), false);
  assert.equal(isSubagent(agentWith({ id: 'r1', origin: 'rewind', parentSession: 'p', delegationDepth: 1 }, { subagentDepth: 1 })), false);
  assert.equal(isSubagent(agentWith({ id: 'legacy', parentSession: 'p', delegationDepth: 1 }, { subagentDepth: 1 })), false);
  assert.equal(isSubagent(agentWith({ id: 'top' })), false);
});

console.log(`${passed}/${total} passed`);
