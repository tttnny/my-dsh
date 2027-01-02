import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { kernelGateResults, readOptions, selectArchiveTargets, summarize } from './check.mjs';

const repo = resolve(import.meta.dirname, '../..');

test('requireKernel 时无内核记 status 2 失败且汇总非零与 ok:false', () => {
  const gate = kernelGateResults(undefined, true);
  assert.equal(gate.length, 1);
  assert.equal(gate[0].status, 2);
  const lines = [];
  const code = summarize(gate, true, { log: l => lines.push(l), error: () => {} });
  assert.notEqual(code, 0);
  const parsed = JSON.parse(lines.join('\n'));
  assert.equal(parsed.ok, false);
  assert.equal(parsed.skippedCount, 0);
});

test('本地无内核跳过时带 skipped 原因并在文本与 JSON 汇总跳过 N 项', () => {
  const gate = kernelGateResults(undefined, false);
  const lines = [];
  const results = [...gate, { name: '包A', command: 'pnpm check', status: 0, packageRel: 'plugins/dsh-theme' }];
  const code = summarize(results, false, { log: l => lines.push(String(l)), error: () => {} });
  assert.equal(code, 0);
  assert.ok(lines.some(l => /跳过 1 项/u.test(l)), lines.join('\n'));
  assert.ok(lines.some(l => /本机无已安装 DSH 内核/u.test(l)), lines.join('\n'));
  const jsonLines = [];
  summarize(results, true, { log: l => jsonLines.push(l), error: () => {} });
  const parsed = JSON.parse(jsonLines.join('\n'));
  assert.equal(parsed.skippedCount, 1);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.results[1].packageRel, 'plugins/dsh-theme');
});

test('leaks --pack 只跳过自身包级检查失败的包，不受仓库级失败牵连', () => {
  const selected = [
    { rel: 'plugins/dsh-theme' },
    { rel: 'plugins/dsh-notify-user' },
    { rel: 'plugins/dsh-model-submenu' },
  ];
  const results = [
    { name: '（代理文档）', command: 'agent-docs.mjs', status: 1 },
    { name: 'plugins/dsh-theme', command: 'pnpm check', status: 0, packageRel: 'plugins/dsh-theme' },
    { name: 'plugins/dsh-notify-user', command: 'pnpm check', status: 1, packageRel: 'plugins/dsh-notify-user' },
    { name: 'plugins/dsh-model-submenu', command: 'pnpm check', status: 0, packageRel: 'plugins/dsh-model-submenu' },
  ];
  assert.deepEqual(selectArchiveTargets(selected, results), { packable: ['plugins/dsh-theme', 'plugins/dsh-model-submenu'], skipped: false });
  assert.deepEqual(selectArchiveTargets(selected, [...results, { name: 'plugins/dsh-model-submenu', command: 'x', status: 2, packageRel: 'plugins/dsh-model-submenu' }]).packable, ['plugins/dsh-theme']);
  assert.deepEqual(selectArchiveTargets([], results), { packable: [], skipped: true });
});

test('readOptions 解析 --require-kernel / --no-require-kernel 与 CI 默认', () => {
  assert.equal(readOptions(['--ledger-only'], { CI: 'true' }).requireKernel, true);
  assert.equal(readOptions(['--ledger-only', '--no-require-kernel'], { CI: 'true' }).requireKernel, false);
  assert.equal(readOptions(['--ledger-only'], { GITHUB_ACTIONS: 'true' }).requireKernel, true);
  assert.equal(readOptions(['--ledger-only', '--require-kernel'], {}).requireKernel, true);
  assert.equal(readOptions(['--ledger-only'], {}).requireKernel, false);
});

test('readOptions 在 GitHub Actions 中带常规选项仍应用 PR 范围，显式范围选项优先', (t) => {
  const tmp = join(repo, 'tmp');
  mkdirSync(tmp, { recursive: true });
  const dir = mkdtempSync(join(tmp, 'check-runner-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const sha = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim();
  const event = join(dir, 'event.json');
  writeFileSync(event, JSON.stringify({ pull_request: { base: { sha } }, before: sha }));
  const env = { ...process.env, GITHUB_ACTIONS: 'true', GITHUB_EVENT_NAME: 'pull_request', GITHUB_EVENT_PATH: event };
  const scoped = readOptions(['--install', '--require-kernel'], env);
  assert.equal(scoped.scoped, true);
  assert.equal(scoped.install, true);
  assert.deepEqual(scoped.selected, []);
  assert.deepEqual(scoped.comments, { base: sha });
  const explicit = readOptions(['--packages', 'plugins/dsh-theme'], env);
  assert.equal(explicit.scoped, true);
  assert.deepEqual(explicit.selected.map(({ rel }) => rel), ['plugins/dsh-theme']);
  assert.equal(explicit.comments, undefined);
});
