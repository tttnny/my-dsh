import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';

import { SNAPSHOT_KEYS, buildInstalledSnapshot, buildSourceSnapshot } from '../../tools/export-host-snapshot.mjs';

const repo = resolve(import.meta.dirname, '../..');

function git(cwd, ...args) {
  const result = spawnSync('git', ['-c', 'user.name=snap-test', '-c', 'user.email=snap@example.invalid', ...args], { cwd, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return result.stdout.trim();
}

test('源码 tag 生成与 --check 比对、schema 键与现有入库快照完全一致', (t) => {
  const tmp = join(repo, 'tmp');
  mkdirSync(tmp, { recursive: true });
  const scratch = mkdtempSync(join(tmp, 'host-snapshot-'));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));

  const source = join(scratch, 'src-repo');
  const put = (rel, text) => {
    const path = join(source, rel);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  };
  put('package.json', JSON.stringify({ name: 'root' }));
  put('packages/a/package.json', JSON.stringify({ name: '@deepseek-ai/pkg-a', version: '9.9.8' }));
  put('packages/plain/package.json', JSON.stringify({ name: 'not-scoped', version: '9.9.8' }));
  put('packages/client/web/src/platform.ts', "export const PLATFORM_MODULES = ['react', 'zod'] as const;\n");
  put('apps/cli/package.json', JSON.stringify({
    name: '@deepseek-ai/dsh', version: '9.9.8',
    dependencies: {
      '@deepseek-ai/cordis': '~4.3.1-alpha.3',
      '@deepseek-ai/schemastery': '~3.21.1-alpha.3',
      '@deepseek-ai/cordis-plugin-include': '~1.3.1-alpha.3',
      '@deepseek-ai/cordis-plugin-loader': '~1.3.1-alpha.3',
      '@deepseek-ai/cordis-plugin-group': '~1.3.1-alpha.3',
    },
  }));
  put('scripts/package-dependency-policy.ts', [
    "export const SAFE_HOST_DEPENDENCY_EXPORTS = { '@deepseek-ai/pkg-a': ['foo'] } as const;",
    "export const PEER_REQUIRED_HOST_EXPORTS = { '@deepseek-ai/pkg-b': ['Bar', 'Baz'] } satisfies Record<string, readonly string[]>;",
  ].join('\n'));
  put('packages/x/src/slots.ts', "export interface SlotMap { 'foo.bar': unknown; baz: string }\n");
  git(source, 'init', '-q');
  git(source, 'add', '-A');
  git(source, 'commit', '-qm', 'base');
  git(source, 'tag', 'dsh-v9.9.8');

  put('packages/a/package.json', JSON.stringify({ name: '@deepseek-ai/pkg-a', version: '9.9.9' }));
  put('packages/b/package.json', JSON.stringify({ name: '@deepseek-ai/pkg-b', version: '9.9.9' }));
  put('docs/upgrade-guide/v9.9.8/normal/guide.md', 'in range\n');
  put('docs/upgrade-guide/v0.0.0-stale/late/guide.md', 'late\n');
  git(source, 'add', '-A');
  git(source, 'commit', '-qm', 'next');
  git(source, 'tag', 'dsh-v9.9.9');

  const committed = JSON.parse(readFileSync(join(repo, 'tools/lib/host-baseline-snapshot.json'), 'utf8'));
  assert.deepEqual(Object.keys(committed), SNAPSHOT_KEYS);

  const snap = buildSourceSnapshot({ sourceDir: source, tag: 'dsh-v9.9.9', fromTag: 'dsh-v9.9.8' });
  assert.deepEqual(Object.keys(snap), SNAPSHOT_KEYS);
  assert.equal(snap.dshVersion, '9.9.9');
  assert.equal(snap.sourceTag, 'dsh-v9.9.9');
  assert.deepEqual(snap.packageNames, ['@deepseek-ai/dsh', '@deepseek-ai/pkg-a', '@deepseek-ai/pkg-b']);
  assert.ok(snap.slotMapKeys.includes('foo.bar') && snap.slotMapKeys.includes('baz'));
  assert.deepEqual(snap.platformModules, ['react', 'zod']);
  assert.deepEqual(snap.safeHostDependencyExports, { '@deepseek-ai/pkg-a': ['foo'] });
  assert.deepEqual(snap.peerRequiredHostExports, { '@deepseek-ai/pkg-b': ['Bar', 'Baz'] });
  assert.deepEqual(snap.baselines, {
    dsh: '9.9.9',
    cordis: '^4.3.1-alpha.3',
    schemastery: '^3.21.1-alpha.3',
    cordisInclude: '~1.3.1-alpha.3',
    cordisLoader: '~1.3.1-alpha.3',
    cordisGroup: '~1.3.1-alpha.3',
  });
  assert.equal(snap.guideAddedCountBetweenTags, 2);
  assert.equal(snap.lateGuidesOutsideRange.length, 1);
  const late = snap.lateGuidesOutsideRange[0];
  assert.equal(late.path, 'docs/upgrade-guide/v0.0.0-stale/late/guide.md');
  assert.equal(late.vdir, 'v0.0.0-stale');
  assert.equal(late.item, 'late');
  assert.equal(late.add_commit_in_rc4_ancestry, false);
  assert.equal(late.in_rc4_tree, false);

  const out = join(scratch, 'snapshot.json');
  const script = join(repo, 'tools/export-host-snapshot.mjs');
  const writeRun = spawnSync(process.execPath, [script, '--from-source', source, '--tag', 'dsh-v9.9.9', '--from-tag', 'dsh-v9.9.8', '--write', '--out', out], { encoding: 'utf8' });
  assert.equal(writeRun.status, 0, writeRun.stderr);
  assert.deepEqual(JSON.parse(readFileSync(out, 'utf8')), snap);

  const checkOk = spawnSync(process.execPath, [script, '--from-source', source, '--tag', 'dsh-v9.9.9', '--from-tag', 'dsh-v9.9.8', '--check', '--out', out], { encoding: 'utf8' });
  assert.equal(checkOk.status, 0, checkOk.stderr);

  writeFileSync(out, JSON.stringify({ ...snap, dshVersion: '9.9.8' }));
  const checkBad = spawnSync(process.execPath, [script, '--from-source', source, '--tag', 'dsh-v9.9.9', '--from-tag', 'dsh-v9.9.8', '--check', '--out', out], { encoding: 'utf8' });
  assert.equal(checkBad.status, 1);
  assert.match(checkBad.stderr, /dshVersion/);

  const self = buildSourceSnapshot({ sourceDir: source, tag: 'dsh-v9.9.9' });
  assert.equal(self.guideAddedCountBetweenTags, 0);
  assert.deepEqual(self.lateGuidesOutsideRange, []);
});

test('--dsh 已装内核来源生成相同 schema 并收集 @deepseek-ai/* 包', (t) => {
  const tmp = join(repo, 'tmp');
  mkdirSync(tmp, { recursive: true });
  const scratch = mkdtempSync(join(tmp, 'host-snapshot-installed-'));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));

  const nm = join(scratch, 'prefix/node_modules');
  const dshDir = join(nm, '@deepseek-ai/dsh');
  mkdirSync(dshDir, { recursive: true });
  writeFileSync(join(dshDir, 'package.json'), JSON.stringify({
    name: '@deepseek-ai/dsh', version: '9.9.9', dependencies: { '@deepseek-ai/dsh-extra': '^9.9.9' },
  }));
  const extraDir = join(nm, '@deepseek-ai/dsh-extra');
  mkdirSync(extraDir, { recursive: true });
  writeFileSync(join(extraDir, 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh-extra', version: '9.9.9' }));

  const snap = buildInstalledSnapshot({ installDir: dshDir });
  assert.deepEqual(Object.keys(snap), SNAPSHOT_KEYS);
  assert.equal(snap.dshVersion, '9.9.9');
  assert.ok(snap.packageNames.includes('@deepseek-ai/dsh-extra'));
});
