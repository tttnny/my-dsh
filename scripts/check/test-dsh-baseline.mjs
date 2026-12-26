import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';

import {
  applyBaselineChanges,
  loadSafeHostExports,
  loadTypescript,
  planPackageBaseline,
  scanHostImports,
} from '../../tools/lib/dependency-policy.mjs';

const repo = resolve(import.meta.dirname, '../..');
const ts = loadTypescript();
const safeMap = loadSafeHostExports();
const target = {
  dsh: '0.4.0-rc.1', cordis: '^4.3.0', schemastery: '^3.21.0',
  cordisInclude: '~1.3.0', cordisLoader: '~1.3.0', cordisGroup: '~1.3.0',
};

function fixtureEntry(scratch, name, pkg, sources = {}) {
  const dir = join(scratch, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: `@fixture/${name}`, ...pkg }, null, 2));
  for (const [rel, text] of Object.entries(sources)) {
    const path = join(dir, rel);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  }
  return { rel: name, dir, pkg, usage: scanHostImports(dir, ts) };
}

function replan(item, mutatedPkg) {
  const entry = { ...item, pkg: mutatedPkg };
  return planPackageBaseline(entry, target, scanHostImports(item.dir, ts), safeMap);
}

test('字段角色矩阵：peer+dev、type-only、浏览器迁移、optionalDependencies、cordis-plugin 与源码 pin', (t) => {
  const tmp = join(repo, 'tmp');
  mkdirSync(tmp, { recursive: true });
  const scratch = mkdtempSync(join(tmp, 'dsh-baseline-unit-'));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));

  const aligned = fixtureEntry(scratch, 'aligned', {
    engines: { dsh: '^0.4.0-rc.1' },
    peerDependencies: { '@deepseek-ai/dsh-llm': '^0.4.0-rc.1', '@deepseek-ai/cordis': '^4.3.0' },
    devDependencies: { '@deepseek-ai/dsh-llm': '^0.4.0-rc.1', '@deepseek-ai/cordis': '^4.3.0' },
  }, { 'src/index.ts': "import { createUserMessage } from '@deepseek-ai/dsh-llm';\nimport type { LlmClient } from '@deepseek-ai/dsh-llm';\n" });
  assert.deepEqual(planPackageBaseline(aligned, target, aligned.usage, safeMap).changes, []);

  const unsafeDep = fixtureEntry(scratch, 'unsafe-dep', {
    engines: { dsh: '>=0.3.0-rc.4' },
    dependencies: { '@deepseek-ai/dsh-session': '>=0.3.0-rc.4' },
    optionalDependencies: { '@deepseek-ai/dsh-tools': '0.3.0-rc.4' },
  }, {
    'src/index.ts': "import { Session } from '@deepseek-ai/dsh-session';\nimport type { Tools } from '@deepseek-ai/dsh-tools';\nexport const x: number = 1;\n",
  });
  const plan1 = planPackageBaseline(unsafeDep, target, unsafeDep.usage, safeMap);
  assert.ok(plan1.changes.some((c) => c.path === 'engines.dsh' && c.to === '^0.4.0-rc.1'));
  assert.ok(plan1.changes.some((c) => c.path === 'dependencies.@deepseek-ai/dsh-session' && c.remove));
  const pkg1 = applyBaselineChanges(structuredClone(unsafeDep.pkg), plan1.changes);
  assert.equal(pkg1.peerDependencies['@deepseek-ai/dsh-session'], '^0.4.0-rc.1');
  assert.equal(pkg1.devDependencies['@deepseek-ai/dsh-session'], '^0.4.0-rc.1');
  assert.equal(pkg1.devDependencies['@deepseek-ai/dsh-tools'], '^0.4.0-rc.1');
  assert.equal(pkg1.dependencies?.['@deepseek-ai/dsh-session'], undefined);
  assert.deepEqual(replan(unsafeDep, pkg1).changes, [], 'apply 后再次 plan 应幂等收敛为 0 变更');

  const browserPeer = fixtureEntry(scratch, 'browser-peer', {
    engines: { dsh: '^0.4.0-rc.1' },
    dependencies: { '@deepseek-ai/dsh-client-locale': '>=0.3.0-rc.4' },
    peerDependencies: { react: '^19.3.1', '@deepseek-ai/dsh-client-ui-primitives': '^0.4.0-rc.1' },
    devDependencies: { 'cordis-plugin-loader': '1.2.1', 'cordis-plugin-group': '1.3.0' },
  });
  const pkg2 = applyBaselineChanges(structuredClone(browserPeer.pkg), planPackageBaseline(browserPeer, target, browserPeer.usage, safeMap).changes);
  assert.equal(pkg2.peerDependencies, undefined);
  assert.equal(pkg2.dependencies, undefined);
  assert.equal(pkg2.devDependencies.react, '^19.3.1');
  assert.equal(pkg2.devDependencies['@deepseek-ai/dsh-client-locale'], '^0.4.0-rc.1');
  assert.equal(pkg2.devDependencies['@deepseek-ai/dsh-client-ui-primitives'], '^0.4.0-rc.1');
  assert.equal(pkg2.devDependencies['cordis-plugin-loader'], '~1.3.0');
  assert.equal(pkg2.devDependencies['cordis-plugin-group'], '1.3.0');
  assert.deepEqual(replan(browserPeer, pkg2).changes, []);

  const scriptOnly = fixtureEntry(scratch, 'script-only', {
    engines: { dsh: '^0.4.0-rc.1' },
    devDependencies: { '@deepseek-ai/dsh-system-prompt': '^0.4.0-rc.1', '@deepseek-ai/dsh-experimental-translator': '0.4.0-rc.1' },
  }, { 'scripts/smoke.mjs': "import SystemPrompt from '@deepseek-ai/dsh-system-prompt';\nconsole.log(SystemPrompt);\n" });
  assert.deepEqual(planPackageBaseline(scriptOnly, target, scriptOnly.usage, safeMap).changes, []);

  const runtimeNonSafeDevOnly = fixtureEntry(scratch, 'dev-only-runtime', {
    engines: { dsh: '^0.4.0-rc.1' },
    devDependencies: { '@deepseek-ai/dsh-session-persistence': '^0.4.0-rc.1' },
  }, { 'src/index.ts': "import { SessionPersistence } from '@deepseek-ai/dsh-session-persistence';\nexport const p = SessionPersistence;\n" });
  assert.ok(planPackageBaseline(runtimeNonSafeDevOnly, target, runtimeNonSafeDevOnly.usage, safeMap).changes.some((c) => c.path === 'peerDependencies.@deepseek-ai/dsh-session-persistence'));
});

test('CLI --check/--strict-all/--only/--write 与 corepack pnpm --prefer-offline', (t) => {
  const tmp = join(repo, 'tmp');
  mkdirSync(tmp, { recursive: true });
  const scratch = mkdtempSync(join(tmp, 'dsh-baseline-cli-'));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));

  const repoRootDir = join(scratch, 'repo');
  mkdirSync(join(repoRootDir, '.githooks'), { recursive: true });
  writeFileSync(join(repoRootDir, 'AGENTS.md'), 'fixture\n');
  const putRepoPkg = (rel, pkg) => {
    const dir = join(repoRootDir, rel);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'package.json'), JSON.stringify(pkg, null, 2));
    return dir;
  };
  const relA = ['plugins', 'pkg-a'].join('/');
  const relB = ['plugins', 'pkg-b'].join('/');
  const alignedDir = putRepoPkg(relA, {
    name: '@fixture/pkg-a', version: '0.1.0', engines: { dsh: '^0.4.0-rc.1' },
  });
  putRepoPkg(relB, {
    name: '@fixture/pkg-b', version: '0.1.0', engines: { dsh: '>=0.3.0-rc.4' },
  });
  const kernelDir = putKernel(scratch);

  function runBaseline(...args) {
    return spawnSync(process.execPath, [join(repo, 'tools/dsh-baseline.mjs'), '--root', repoRootDir, ...args], {
      cwd: repoRootDir,
      env: { ...process.env, DSH_INSTALL_DIR: kernelDir, DSH_LAUNCHER_DIR: join(scratch, 'no-launcher'), DSH_KERNEL_VERSION: '0.4.0-rc.1' },
      encoding: 'utf8',
    });
  }

  const partialOk = runBaseline('--check', '--only', relA);
  assert.equal(partialOk.status, 0, partialOk.stdout + partialOk.stderr);
  const strictFail = runBaseline('--check', '--only', relA, '--strict-all');
  assert.equal(strictFail.status, 1, strictFail.stdout + strictFail.stderr);
  assert.match(strictFail.stderr, /--strict-all/);

  writeFileSync(join(alignedDir, 'package.json'), JSON.stringify({
    name: '@fixture/pkg-a', version: '0.1.0', engines: { dsh: '>=0.3.0-rc.4' },
    peerDependencies: { react: '^19.3.1' },
  }));
  const pkgDirWithDeps = alignedDir;
  mkdirSync(join(scratch, 'bin'), { recursive: true });
  const logFile = join(scratch, 'corepack.log');
  writeFileSync(join(scratch, 'bin/corepack'), '#!/bin/sh\necho "$@" >> "$COREPACK_LOG"\nexit 0\n', { mode: 0o755 });

  const writeRun = spawnSync(process.execPath, [
    join(repo, 'tools/dsh-baseline.mjs'), '--root', repoRootDir, '--write', '--only', relA,
  ], {
    cwd: repoRootDir,
    env: {
      ...process.env,
      PATH: `${join(scratch, 'bin')}:${process.env.PATH}`,
      COREPACK_LOG: logFile,
      DSH_INSTALL_DIR: kernelDir,
      DSH_LAUNCHER_DIR: join(scratch, 'no-launcher'),
      DSH_KERNEL_VERSION: '0.4.0-rc.1',
    },
    encoding: 'utf8',
  });
  assert.equal(writeRun.status, 0, writeRun.stdout + writeRun.stderr);
  assert.match(readFileSync(logFile, 'utf8'), /pnpm install --prefer-offline/);
  assert.match(writeRun.stdout, /devDependencies/);
  const rewritten = JSON.parse(readFileSync(join(pkgDirWithDeps, 'package.json'), 'utf8'));
  assert.equal(rewritten.engines.dsh, '^0.4.0-rc.1');
  assert.equal(rewritten.peerDependencies?.react, undefined);
  assert.equal(rewritten.devDependencies.react, '^19.3.1');

  assert.ok(pkgDirWithDeps.length > 0);
});

function putKernel(scratch) {
  const kernelDir = join(scratch, 'fake-kernel');
  mkdirSync(kernelDir, { recursive: true });
  writeFileSync(join(kernelDir, 'package.json'), JSON.stringify({
    name: '@deepseek-ai/dsh', version: '0.4.0-rc.1',
    dependencies: { '@deepseek-ai/cordis': '~4.3.0', '@deepseek-ai/cordis-plugin-loader': '~1.3.0' },
  }));
  return kernelDir;
}
