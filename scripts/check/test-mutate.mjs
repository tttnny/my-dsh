import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';

const repo = resolve(import.meta.dirname, '../..');
const file = 'probe.txt';

function fixture(t) {
  const tmp = join(repo, 'tmp');
  mkdirSync(tmp, { recursive: true });
  const root = mkdtempSync(join(tmp, 'mutate-'));
  t.after(() => rmSync(root, { recursive: true }));
  mkdirSync(join(root, '.githooks'));
  writeFileSync(join(root, 'AGENTS.md'), 'fixture');
  for (const path of ['tools/mutate.mjs', 'tools/lib/repo.mjs']) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    copyFileSync(join(repo, path), join(root, path));
  }
  const target = join(root, file);
  writeFileSync(target, 'old\n');
  const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'pipe' });
  git('init', '-q');
  git('add', '--', file);
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'core.hooksPath=.githooks',
    '-c', 'commit.gpgsign=false', 'commit', '-qm', 'test: tracked mutation fixture');
  return { root, target };
}

for (const dirty of [false, true]) {
  const context = dirty ? 'with prior uncommitted edits' : 'from a clean file';
  test(`preserves later edits ${context}`, (t) => {
    const { root, target } = fixture(t);
    if (dirty) writeFileSync(target, 'old\nprior edit\n');
    const later = 'saved during validation\n';
    const result = spawnSync(process.execPath, [
      'tools/mutate.mjs', '--file', file, '--from', 'old', '--to', 'new', '--',
      process.execPath, '-e', 'require("node:fs").writeFileSync(process.argv[1], process.argv[2])', file, later,
    ], { cwd: root, encoding: 'utf8' });
    assert.equal(readFileSync(target, 'utf8'), later);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /冲突.*probe\.txt|probe\.txt.*冲突/u);
  });

  test(`restores the original ${context} and preserves the validation exit code`, (t) => {
    const { root, target } = fixture(t);
    const original = dirty ? 'old\nprior edit\n' : 'old\n';
    if (dirty) writeFileSync(target, original);
    const result = spawnSync(process.execPath, [
      'tools/mutate.mjs', '--file', file, '--from', 'old', '--to', 'new', '--', process.execPath, '-e',
      'process.exit(require("node:fs").readFileSync(process.argv[1], "utf8").startsWith("new\\n") ? 7 : 9)', file,
    ], { cwd: root, encoding: 'utf8' });
    assert.equal(result.status, 7, result.stderr);
    assert.equal(readFileSync(target, 'utf8'), original);
  });
}
