import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';

const repo = resolve(import.meta.dirname, '../..');

function git(cwd, ...args) {
  const result = spawnSync('git', ['-c', 'user.name=kd-test', '-c', 'user.email=kd@example.invalid', ...args], { cwd, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return result.stdout.trim();
}

test('--from-source 输出升级指南区间外新增与真实包名，不被内层 meta.name 污染', (t) => {
  const tmp = join(repo, 'tmp');
  mkdirSync(tmp, { recursive: true });
  const scratch = mkdtempSync(join(tmp, 'kernel-diff-src-'));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));

  const source = join(scratch, 'source');
  const put = (rel, text) => {
    const path = join(source, rel);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  };
  put('packages/core/a/package.json', JSON.stringify({ name: '@deepseek-ai/right-a', version: '0.1.0', meta: { name: '@deepseek-ai/wrong-name' } }));
  put('packages/core/a/src/index.ts', 'export const v = 1;\n');
  put('packages/bundle/web-app/presets/one.patch.yml', '- insert: []\n');
  git(source, 'init', '-q');
  git(source, 'add', '-A');
  git(source, 'commit', '-qm', 'v1');
  git(source, 'tag', 'dsh-v0.3.0-rc.4');

  put('packages/core/a/src/index.ts', 'export const v = 2;\n');
  put('docs/upgrade-guide/v0.3.0-rc.3/late-item/guide.md', 'late guide\n');
  put('docs/upgrade-guide/v0.3.0-rc.4/in-range/guide.md', 'in range\n');
  git(source, 'add', '-A');
  git(source, 'commit', '-qm', 'v2');
  git(source, 'tag', 'dsh-v0.4.0-rc.1');

  const env = { ...process.env, DSH_SOURCE: source, DSH_LAUNCHER_DIR: join(scratch, 'no-launcher') };
  delete env.DSH_INSTALL_DIR;
  const run = spawnSync(process.execPath, [join(repo, 'tools/kernel-diff.mjs'), '0.3.0-rc.4', '0.4.0-rc.1', '--from-source', '--presets'], {
    cwd: repo, env, encoding: 'utf8',
  });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.ok(run.stdout.includes('docs/upgrade-guide/v0.3.0-rc.3/late-item/guide.md'), run.stdout);
  assert.match(run.stdout, /极易漏读/);
  assert.ok(run.stdout.includes('@deepseek-ai/right-a'));
  assert.ok(!run.stdout.includes('@deepseek-ai/wrong-name'));
  assert.ok(!run.stdout.includes('四份官方 preset'));
  assert.match(run.stdout, /1 份官方 preset 一字未动/);
});

test('已装产物模式在 npm 扁平布局按依赖清单解析包并在空解析时拒绝假绿', (t) => {
  const tmp = join(repo, 'tmp');
  mkdirSync(tmp, { recursive: true });
  const scratch = mkdtempSync(join(tmp, 'kernel-diff-npm-'));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const launcher = join(scratch, 'launcher');

  const makeKernel = (version, pkgVersion, body) => {
    const rootDir = join(launcher, 'versions', version);
    const dshDir = join(rootDir, 'node_modules/@deepseek-ai/dsh');
    mkdirSync(dshDir, { recursive: true });
    writeFileSync(join(dshDir, 'package.json'), JSON.stringify({
      name: '@deepseek-ai/dsh', version, dependencies: { '@deepseek-ai/dsh-a': pkgVersion },
    }));
    const depDir = join(rootDir, 'node_modules/@deepseek-ai/dsh-a');
    mkdirSync(depDir, { recursive: true });
    writeFileSync(join(depDir, 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh-a', version: pkgVersion }));
    writeFileSync(join(depDir, 'lib.js'), body);
    return rootDir;
  };
  makeKernel('0.1.0', '0.1.0', 'export const a = 1;\n');
  makeKernel('0.2.0', '0.2.0', 'export const a = 2;\n');

  const env = { ...process.env, DSH_LAUNCHER_DIR: launcher };
  delete env.DSH_INSTALL_DIR;
  const run = spawnSync(process.execPath, [join(repo, 'tools/kernel-diff.mjs'), '0.1.0', '0.2.0'], { cwd: repo, env, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.ok(!run.stdout.includes('包数 0 → 0'));
  assert.match(run.stdout, /@deepseek-ai\/dsh-a/);

  rmSync(join(launcher, 'versions/0.1.0/node_modules/@deepseek-ai/dsh-a'), { recursive: true, force: true });
  rmSync(join(launcher, 'versions/0.2.0/node_modules/@deepseek-ai/dsh-a'), { recursive: true, force: true });
  writeFileSync(join(launcher, 'versions/0.1.0/node_modules/@deepseek-ai/dsh/package.json'), JSON.stringify({ name: '@deepseek-ai/dsh', version: '0.1.0' }));
  writeFileSync(join(launcher, 'versions/0.2.0/node_modules/@deepseek-ai/dsh/package.json'), JSON.stringify({ name: '@deepseek-ai/dsh', version: '0.2.0' }));
  const empty = spawnSync(process.execPath, [join(repo, 'tools/kernel-diff.mjs'), '0.1.0', '0.2.0'], { cwd: repo, env, encoding: 'utf8' });
  assert.notEqual(empty.status, 0, '无任何包可解析时不允许打印没有差异并退出 0');
});
