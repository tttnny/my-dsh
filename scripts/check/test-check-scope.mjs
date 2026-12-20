import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { test } from 'node:test';
import { affectedPackages, githubCheck, selectPackages } from './check-scope.mjs';

test('CI checks the affected packages and falls back when scope is uncertain', (t) => {
  const tmp = join(import.meta.dirname, '../../tmp');
  mkdirSync(tmp, { recursive: true });
  const root = mkdtempSync(join(tmp, 'check-scope-'));
  t.after(() => rmSync(root, { recursive: true }));

  const alpha = { rel: posix.join('plugins', 'dsh-alpha'), kind: 'plugin' };
  const beta = { rel: posix.join('presets', 'beta'), kind: 'preset' };
  const packages = [alpha, beta];
  const manifest = (version, check = 'node test.mjs') => JSON.stringify({ version, scripts: { check } });
  const put = (path, content = 'fixture') => {
    const destination = join(root, path);
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, content);
  };
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const commit = () => {
    git('add', '-A');
    git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'core.hooksPath=.githooks',
      '-c', 'commit.gpgsign=false', 'commit', '-qm', 'test: scope fixture');
    return git('rev-parse', 'HEAD');
  };
  const alphaManifest = `${alpha.rel}/package.json`;
  put(alphaManifest, manifest('1.0.0'));
  put(`${beta.rel}/package.json`, manifest('1.0.0'));
  git('init', '-q');
  const initial = commit();

  put(alphaManifest, manifest('1.0.1'));
  put(`${alpha.rel}/docs/preview.zh.svg`);
  put('tools/preview-svg/examples/alpha.py');
  const detail = commit();
  assert.deepEqual(affectedPackages(root, packages, initial), []);

  put(alphaManifest, manifest('1.0.1', 'node other.mjs'));
  put(`${alpha.rel}/src/新 文件.mjs`);
  const source = commit();
  assert.deepEqual(affectedPackages(root, packages, detail), [alpha]);

  const eventFile = join(root, '.git/event.json');
  const githubEnv = { GITHUB_ACTIONS: 'true', GITHUB_EVENT_PATH: eventFile };
  writeFileSync(eventFile, JSON.stringify({ pull_request: { base: { sha: detail } }, before: initial }));
  assert.deepEqual(githubCheck(root, { ...githubEnv, GITHUB_EVENT_NAME: 'pull_request' }),
    { base: detail, scoped: true });
  assert.deepEqual(githubCheck(root, { ...githubEnv, GITHUB_EVENT_NAME: 'push' }),
    { base: initial, scoped: false });
  assert.equal(githubCheck(root, { CI: 'true' }), null);
  writeFileSync(eventFile, JSON.stringify({ before: '0'.repeat(40) }));
  assert.throws(() => githubCheck(root, { ...githubEnv, GITHUB_EVENT_NAME: 'push' }), /比较提交不可用/u);
  writeFileSync(eventFile, JSON.stringify({ before: '0'.repeat(40), forced: true }));
  assert.deepEqual(githubCheck(root, { ...githubEnv, GITHUB_EVENT_NAME: 'push' }), { scoped: false });

  put(`${beta.rel}/package.json`, manifest('1.0.1'));
  const preset = commit();
  assert.deepEqual(affectedPackages(root, packages, source), [beta]);

  put('tools/lib/dom-harness.mjs');
  const shared = commit();
  assert.deepEqual(affectedPackages(root, packages, preset), packages);
  assert.deepEqual(affectedPackages(root, packages, '0'.repeat(40)), packages);
  assert.deepEqual(affectedPackages(root, packages, ''), packages);

  git('mv', alphaManifest, 'archived-package.json');
  commit();
  assert.deepEqual(affectedPackages(root, [beta], shared), [beta]);
  assert.deepEqual(selectPackages(packages, [alpha.rel, alpha.rel]), [alpha]);
  assert.throws(() => selectPackages(packages, ['missing']), /找不到/u);
});
