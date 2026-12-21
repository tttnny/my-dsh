import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

const repo = resolve(import.meta.dirname, '../..');
const tool = join(repo, 'tools/cache-evidence.mjs');
const header = 'time,request_type,duration_ms,input_tokens,cache_read_tokens,cache_write_tokens,total_input,session_id,branch,response_id,task';
const row = (time, input, read, write, total, session, id, task = 'x') =>
  [time, '主任务', 100, input, read, write, total, session, '', id, task].join(',');

function fixture(t) {
  const tmp = join(repo, 'tmp');
  mkdirSync(tmp, { recursive: true });
  const root = mkdtempSync(join(tmp, 'cache-check-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const put = (name, lines) => {
    const file = join(root, name);
    writeFileSync(file, [header, ...lines].join('\n') + '\n');
    return file;
  };
  return { root, put };
}

function run(...args) {
  return spawnSync(process.execPath, [tool, ...args], { cwd: repo, encoding: 'utf8' });
}

test('--check 合法 CSV 静默退出 0，JSON 模式仍输出结果', (t) => {
  const { put } = fixture(t);
  const file = put('valid.csv', [row('2026-01-01T00:00:00Z', 10, 80, 10, 100, 's1', 'r1')]);
  const check = run('--check', file);
  assert.equal(check.status, 0, check.stderr);
  assert.equal(check.stdout, '');
  const json = run(file);
  assert.equal(json.status, 0, json.stderr);
  assert.equal(JSON.parse(json.stdout).overall.hitPercent, 80);
});

test('--check 单会话可缺分组，但仍校验每行', (t) => {
  const { put } = fixture(t);
  const single = put('single.csv', [row('2026-01-01T00:00:00Z', 1, 2, 3, 6, '', 'r2')]);
  assert.equal(run('--check', single).status, 1, '缺分组默认失败');
  assert.equal(run('--check', '--single-session', single).status, 0);
});

test('--check 缺文件给出 file:line 诊断且不抛栈', (t) => {
  const { root } = fixture(t);
  const file = join(root, 'missing.csv');
  const result = run('--check', file);
  assert.equal(result.status, 1);
  assert.match(result.stderr, new RegExp(escape(file) + ':1:'));
  assert.doesNotMatch(result.stderr, /\n\s+at /u);
});

test('--check 重复标识、缺时区、总量不符都退 1 且不泄露数值', (t) => {
  const { put } = fixture(t);
  const duplicate = put('duplicate.csv', [
    row('2026-01-01T00:00:00Z', 1, 2, 3, 6, 's1', 'same'),
    row('2026-01-01T00:00:01Z', 1, 2, 3, 6, 's1', 'same'),
  ]);
  const timezone = put('timezone.csv', [row('2026-01-01 00:00:00', 1, 2, 3, 6, 's1', 'tz')]);
  const total = put('total.csv', [row('2026-01-01T00:00:00Z', 1, 2, 3, 999, 's1', 'total')]);
  for (const [file, line] of [[duplicate, 3], [timezone, 2], [total, 2]]) {
    const result = run('--check', file);
    assert.equal(result.status, 1, file);
    assert.match(result.stderr, new RegExp(':' + line + ':'), result.stderr);
    assert.doesNotMatch(result.stderr, /999|1,2,3/u);
  }
});

test('--check 同时检查 response_id 与前缀列的重复', (t) => {
  const { root } = fixture(t);
  const file = join(root, 'ids.csv');
  const head = header.replace('response_id', 'response_id,response_prefix');
  const first = row('2026-01-01T00:00:00Z', 1, 2, 3, 6, 's1', 'r1') + ',p1';
  const second = row('2026-01-01T00:00:01Z', 1, 2, 3, 6, 's1', 'r2') + ',p1';
  writeFileSync(file, [head, first, second].join('\n') + '\n');
  const result = run('--check', file);
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /:3:/u);
});

test('--check 对带引号换行的记录使用物理行号', (t) => {
  const { put } = fixture(t);
  const duplicate = put('quoted.csv', [
    row('2026-01-01T00:00:00Z', 1, 2, 3, 6, 's1', 'same', '"a\nb"'),
    row('2026-01-01T00:00:01Z', 1, 2, 3, 6, 's1', 'same'),
  ]);
  const result = run('--check', duplicate);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /:4:/u, result.stderr);
});

test('--check 接受 BOM 与 CRLF', (t) => {
  const { root } = fixture(t);
  const file = join(root, 'bom.csv');
  writeFileSync(file, '\uFEFF' + [header, row('2026-01-01T00:00:00Z', 1, 2, 3, 6, 's1', 'bom')].join('\r\n') + '\r\n');
  assert.equal(run('--check', file).status, 0);
});

function escape(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
