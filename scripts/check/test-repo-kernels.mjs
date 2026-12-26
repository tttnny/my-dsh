import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';

import {
  currentKernel,
  installedKernels,
  kernelPresetsDir,
  resolveKernel,
  resolveKernelPackageDir,
} from '../../tools/lib/repo.mjs';

const repo = resolve(import.meta.dirname, '../..');

function putPkg(dir, pkg, extraFiles = {}) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'package.json'), JSON.stringify(pkg, null, 2));
  for (const [rel, content] of Object.entries(extraFiles)) {
    const path = join(dir, rel);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, content);
  }
  return dir;
}

function withEnv(patch, fn) {
  const saved = {};
  for (const key of Object.keys(patch)) saved[key] = process.env[key];
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try {
    return fn();
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test('DSH_INSTALL_DIR 支持包目录与外层前缀，kernelPresetsDir 用包解析', (t) => {
  const tmp = join(repo, 'tmp');
  mkdirSync(tmp, { recursive: true });
  const scratch = mkdtempSync(join(tmp, 'repo-kernels-npm-'));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));

  const prefix = join(scratch, 'npm-prefix');
  const dshDir = putPkg(join(prefix, 'node_modules/@deepseek-ai/dsh'), {
    name: '@deepseek-ai/dsh', version: '9.9.9', bin: { dsh: './lib/bin.js' },
  }, { 'lib/bin.js': '// bin\n' });
  const webDir = putPkg(join(prefix, 'node_modules/@deepseek-ai/dsh-web-app'), {
    name: '@deepseek-ai/dsh-web-app', version: '9.9.9', exports: { '.': './lib/index.js' },
  }, { 'lib/index.js': 'export default 1;\n', 'presets/standard.patch.yml': '- insert: []\n' });

  withEnv({ DSH_INSTALL_DIR: dshDir, DSH_LAUNCHER_DIR: join(scratch, 'empty-launcher'), DSH_KERNEL_VERSION: undefined }, () => {
    const k = currentKernel();
    assert.equal(k.version, '9.9.9');
    assert.equal(k.pkgDir, dshDir);
    assert.ok(existsSync(k.bin));
    assert.equal(resolveKernel().version, '9.9.9');
    assert.equal(installedKernels()[0].version, '9.9.9');
    const presets = kernelPresetsDir(k);
    assert.ok(presets && existsSync(join(presets, 'standard.patch.yml')), `presets 应存在：${presets}`);
    assert.equal(resolveKernelPackageDir(k, '@deepseek-ai/dsh-web-app'), webDir);
  });

  withEnv({ DSH_INSTALL_DIR: prefix, DSH_KERNEL_VERSION: undefined }, () => {
    assert.equal(currentKernel().version, '9.9.9');
  });

  const badDir = putPkg(join(scratch, 'bad-dir'), { name: 'not-dsh', version: '1.0.0' });
  withEnv({ DSH_INSTALL_DIR: badDir, DSH_KERNEL_VERSION: undefined }, () => {
    assert.throws(() => currentKernel(), /name 不是 @deepseek-ai\/dsh/);
  });
});

test('DSH_INSTALL_DIR 兼容 launcher version 根目录并优先于 launcher 列表', (t) => {
  const tmp = join(repo, 'tmp');
  mkdirSync(tmp, { recursive: true });
  const scratch = mkdtempSync(join(tmp, 'repo-kernels-launcher-'));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));

  const launcher = join(scratch, 'launcher');
  const versionDir = join(launcher, 'versions/0.4.0-rc.1');
  const dshDir = putPkg(join(versionDir, 'node_modules/@deepseek-ai/dsh'), {
    name: '@deepseek-ai/dsh', version: '0.4.0-rc.1',
  });
  putPkg(join(launcher, 'versions/0.3.0-rc.4/node_modules/@deepseek-ai/dsh'), {
    name: '@deepseek-ai/dsh', version: '0.3.0-rc.4',
  });

  withEnv({ DSH_INSTALL_DIR: versionDir, DSH_LAUNCHER_DIR: launcher, DSH_KERNEL_VERSION: undefined }, () => {
    const k = currentKernel();
    assert.equal(k.version, '0.4.0-rc.1');
    assert.equal(k.dir, versionDir);
    assert.equal(k.pkgDir, dshDir);
    const versions = installedKernels().map((entry) => entry.version);
    assert.equal(versions[0], '0.4.0-rc.1');
    assert.ok(versions.includes('0.3.0-rc.4'));
  });
});

test('pnpm 多副本下 resolveKernelPackageDir 选主链接的 cordis 4.3.0 而非旁支 4.2.1', (t) => {
  const tmp = join(repo, 'tmp');
  mkdirSync(tmp, { recursive: true });
  const scratch = mkdtempSync(join(tmp, 'repo-kernels-pnpm-'));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));

  const nm = join(scratch, 'node_modules');
  const store = join(nm, '.pnpm');
  const dshDir = putPkg(join(store, '@deepseek-ai+dsh@0.4.0-rc.1_x/node_modules/@deepseek-ai/dsh'), {
    name: '@deepseek-ai/dsh', version: '0.4.0-rc.1', dependencies: { '@deepseek-ai/cordis': '~4.3.0' },
  });
  putPkg(join(store, '@deepseek-ai+dsh@0.4.0-rc.1_x/node_modules/@deepseek-ai/cordis'), {
    name: '@deepseek-ai/cordis', version: '4.3.0', main: 'index.js', exports: { '.': './index.js' },
  }, { 'index.js': 'module.exports = {};\n' });
  putPkg(join(store, '@deepseek-ai+cordis@4.2.1_y/node_modules/@deepseek-ai/cordis'), {
    name: '@deepseek-ai/cordis', version: '4.2.1',
  });
  assert.ok(existsSync(join(dshDir, 'package.json')));

  const k = { version: '0.4.0-rc.1', dir: scratch, pkgDir: dshDir };
  const resolved = resolveKernelPackageDir(k, '@deepseek-ai/cordis');
  assert.ok(resolved, '应解析到 cordis 目录');
  assert.equal(JSON.parse(readFileSync(join(resolved, 'package.json'), 'utf8')).version, '4.3.0');
});
