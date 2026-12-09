import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { test } from 'node:test';

const repo = resolve(import.meta.dirname, '../..');
const tool = join(repo, 'tools/worktree-links.mjs');
const probe = ['plugins', 'probe-fixture'].join('/');
const missing = ['plugins', 'missing-fixture'].join('/');

function git(cwd, args) {
  const result = spawnSync('git', ['-c', 'user.name=worktree-links', '-c', 'user.email=worktree-links@example.invalid', ...args], {
    cwd,
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return result.stdout.trim();
}

function run(cwd, ...args) {
  return spawnSync(process.execPath, [tool, ...args], { cwd, encoding: 'utf8' });
}

function packages(result) {
  assert.equal(result.status === 0 || result.status === 1, true, result.stdout + result.stderr);
  return JSON.parse(result.stdout).packages;
}

test('links main checkout dependencies into a git worktree', (t) => {
  const tmp = join(repo, 'tmp');
  mkdirSync(tmp, { recursive: true });
  const root = realpathSync(mkdtempSync(join(tmp, 'worktree-links-')));
  assert(root.startsWith(`${realpathSync(tmp)}${sep}worktree-links-`));
  t.after(() => rmSync(root, { recursive: true, force: true }));

  const main = join(root, 'main');
  const wt = join(root, 'wt');
  const put = (path, content) => {
    const destination = join(main, path);
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, content);
  };
  put('.gitignore', 'node_modules/\n');
  put('.githooks/pre-commit', '#!/bin/sh\n');
  put('AGENTS.md', 'fixture');
  put(`${probe}/package.json`, JSON.stringify({ name: '@lynn123411/probe-fixture', dependencies: { probe: '1.0.0' } }));
  put(`${missing}/package.json`, JSON.stringify({ name: '@lynn123411/missing-fixture', dependencies: { missing: '1.0.0' } }));
  put(`${probe}/node_modules/probe/index.js`, 'export {};\n');

  git(main, ['init', '-q']);
  git(main, ['add', '-A']);
  git(main, ['commit', '-q', '-m', 'fixture']);
  git(main, ['worktree', 'add', '-q', '--detach', wt, 'HEAD']);

  const probeLink = join(wt, probe, 'node_modules');
  const missingLink = join(wt, missing, 'node_modules');
  const mainProbe = join(main, probe, 'node_modules');

  const first = run(wt, '--json');
  assert.equal(first.status, 1, first.stdout + first.stderr);
  const firstPackages = packages(first);
  assert.equal(firstPackages.find((entry) => entry.package === probe).state, 'linked');
  assert.equal(firstPackages.find((entry) => entry.package === missing).state, 'missing');
  assert(realpathSync(probeLink) === realpathSync(mainProbe));
  assert.equal(existsSync(missingLink), false);

  mkdirSync(join(main, missing, 'node_modules'), { recursive: true });
  const second = run(wt, '--json');
  assert.equal(second.status, 0, second.stdout + second.stderr);
  assert.equal(packages(second).every((entry) => entry.state === 'linked' || entry.state === 'already' || entry.state === 'installed'), true);
  assert.equal(packages(second).find((entry) => entry.package === missing).state, 'linked');

  const third = run(wt, '--json');
  assert.equal(third.status, 0, third.stdout + third.stderr);
  assert.equal(packages(third).find((entry) => entry.package === probe).state, 'already');

  const alternate = join(wt, 'alternate-node-modules');
  mkdirSync(alternate, { recursive: true });
  unlinkSync(probeLink);
  symlinkSync(alternate, probeLink, 'junction');
  const wouldRelink = run(wt, '--json', '--dry-run');
  assert.equal(wouldRelink.status, 0, wouldRelink.stdout + wouldRelink.stderr);
  assert.equal(packages(wouldRelink).find((entry) => entry.package === probe).state, 'would-relink');
  assert.equal(realpathSync(probeLink), realpathSync(alternate));
  const relinked = run(wt, '--json');
  assert.equal(relinked.status, 0, relinked.stdout + relinked.stderr);
  assert.equal(packages(relinked).find((entry) => entry.package === probe).state, 'relinked');
  assert.equal(realpathSync(probeLink), realpathSync(mainProbe));
  unlinkSync(probeLink);
  const dry = run(wt, '--json', '--dry-run');
  assert.equal(dry.status, 0, dry.stdout + dry.stderr);
  assert.equal(packages(dry).find((entry) => entry.package === probe).state, 'would-link');
  assert.equal(existsSync(probeLink), false);

  mkdirSync(join(probeLink, 'local'), { recursive: true });
  const installed = run(wt, '--json');
  assert.equal(installed.status, 0, installed.stdout + installed.stderr);
  assert.equal(packages(installed).find((entry) => entry.package === probe).state, 'installed');
  assert.equal(lstatSync(probeLink).isSymbolicLink(), false);

  const inMain = run(main);
  assert.equal(inMain.status, 2, inMain.stdout + inMain.stderr);
  assert.match(inMain.stderr, /工作树/);
});
