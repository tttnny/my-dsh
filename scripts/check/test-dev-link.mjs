import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, lstatSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { test } from 'node:test';

const repo = resolve(import.meta.dirname, '../..');
const tool = 'tools/dev-link.mjs';

test('scoped repairs preserve other packages and only web can be modified', (t) => {
  const tmp = join(repo, 'tmp');
  mkdirSync(tmp, { recursive: true });
  const root = realpathSync(mkdtempSync(join(tmp, 'dev-link-scope-')));
  assert(root.startsWith(`${realpathSync(tmp)}${sep}dev-link-scope-`));
  t.after(() => rmSync(root, { recursive: true }));

  const put = (path, content) => {
    const dest = join(root, path);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, content);
  };
  for (const path of [tool, 'tools/lib/repo.mjs']) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    copyFileSync(join(repo, path), join(root, path));
  }
  mkdirSync(join(root, '.githooks'));
  put('AGENTS.md', 'fixture');
  put(join('plugins', 'dsh-probe', 'package.json'), JSON.stringify({ name: '@lynn123411/dsh-probe' }));
  const archive = join(root, 'archive', 'plugins', 'dsh-retired');
  mkdirSync(archive, { recursive: true });

  const orphans = {};
  for (const profile of ['web', 'desktop']) {
    put(`profiles/${profile}/package.json`, '{}');
    const link = join(root, 'profiles', profile, 'node_modules', '@lynn123411', 'dsh-retired');
    mkdirSync(dirname(link), { recursive: true });
    symlinkSync(archive, link, 'junction');
    orphans[profile] = link;
  }

  function run(expected, ...flags) {
    const result = spawnSync(process.execPath, [tool, '--home', root, ...flags], { cwd: root, encoding: 'utf8' });
    assert.equal(result.status, expected, result.stdout + result.stderr);
  }

  run(2, '--write', '--profile', 'desktop');
  run(2, '--write', '--all-profiles');
  run(0, '--write', '--package', '@lynn123411/dsh-probe');
  assert(lstatSync(orphans.web).isSymbolicLink());
  assert(lstatSync(orphans.desktop).isSymbolicLink());

  run(0, '--write');
  assert.equal(lstatSync(orphans.web, { throwIfNoEntry: false }), undefined);
  assert(lstatSync(orphans.desktop).isSymbolicLink());
});
