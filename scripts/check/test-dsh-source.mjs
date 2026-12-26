import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';

import { dshSourceDir, git as dshGit } from '../../tools/lib/dsh-source.mjs';

const repo = resolve(import.meta.dirname, '../..');

function git(cwd, ...args) {
  const result = spawnSync('git', ['-c', 'user.name=doc-check', '-c', 'user.email=doc-check@example.invalid', ...args], {
    cwd, encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return result.stdout.trim();
}

test('关联工作树从主 checkout 的兄弟目录发现 DSH 源码', (t) => {
  const tmp = join(repo, 'tmp');
  mkdirSync(tmp, { recursive: true });
  const root = mkdtempSync(join(tmp, 'dsh-source-'));
  const main = join(root, 'repo with space');
  const worktree = join(main, '.agents', 'worktrees', 'linked tree');
  const source = join(root, 'github', 'deepseek-harness');
  t.after(() => rmSync(root, { recursive: true, force: true }));

  mkdirSync(join(source, '.git'), { recursive: true });
  mkdirSync(join(main, '.githooks'), { recursive: true });
  mkdirSync(join(main, 'plugins'), { recursive: true });
  writeFileSync(join(main, 'AGENTS.md'), 'fixture\n');
  git(main, 'init', '-q');
  git(main, 'add', '-A');
  git(main, 'commit', '-qm', 'fixture');
  mkdirSync(dirname(worktree), { recursive: true });
  git(main, 'worktree', 'add', '-q', '--detach', worktree, 'HEAD');

  assert.equal(dshSourceDir(worktree), source, '工作树的 ../github 不是主 checkout 的兄弟目录');
  assert.equal(dshSourceDir(main), source);

  const override = join(root, 'override');
  mkdirSync(join(override, '.git'), { recursive: true });
  const previous = process.env.DSH_SOURCE;
  process.env.DSH_SOURCE = override;
  try {
    assert.equal(dshSourceDir(worktree), override, 'DSH_SOURCE 优先');
  } finally {
    if (previous === undefined) delete process.env.DSH_SOURCE;
    else process.env.DSH_SOURCE = previous;
  }
});

test('dsh-source 的 git 与 checkout 发现不受外部 GIT_DIR 干扰', (t) => {
  const tmp = join(repo, 'tmp');
  mkdirSync(tmp, { recursive: true });
  const root = mkdtempSync(join(tmp, 'dsh-source-gitdir-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repoA = join(root, 'repo-a');
  const repoB = join(root, 'repo-b');
  for (const dir of [repoA, repoB]) {
    mkdirSync(dir, { recursive: true });
    git(dir, 'init', '-q');
  }
  writeFileSync(join(repoA, 'a.txt'), 'a');
  git(repoA, 'add', 'a.txt');
  git(repoA, 'commit', '-qm', 'a');
  writeFileSync(join(repoB, 'b.txt'), 'b');
  git(repoB, 'add', 'b.txt');
  git(repoB, 'commit', '-qm', 'b');

  const previousGitDir = process.env.GIT_DIR;
  process.env.GIT_DIR = join(repoA, '.git');
  try {
    const top = dshGit(repoB, ['rev-parse', '--show-toplevel']);
    assert.equal(top.status, 0);
    assert.equal(realpathSync(top.stdout.trim()), realpathSync(repoB));
  } finally {
    if (previousGitDir === undefined) delete process.env.GIT_DIR;
    else process.env.GIT_DIR = previousGitDir;
  }
});

test('没有源码 checkout 时返回 undefined', (t) => {
  const tmp = join(repo, 'tmp');
  mkdirSync(tmp, { recursive: true });
  const root = mkdtempSync(join(tmp, 'dsh-source-empty-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'repo'), { recursive: true });
  const previous = process.env.GIT_CEILING_DIRECTORIES;
  process.env.GIT_CEILING_DIRECTORIES = root;
  try {
    assert.equal(dshSourceDir(join(root, 'repo')), undefined);
  } finally {
    if (previous === undefined) delete process.env.GIT_CEILING_DIRECTORIES;
    else process.env.GIT_CEILING_DIRECTORIES = previous;
  }
});
