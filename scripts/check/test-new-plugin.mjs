import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

import { loadClientBundle, primitivesStub } from '../../tools/lib/dom-harness.mjs';
import { pluginDetails } from '../../tools/lib/plugin-details.mjs';

const repo = resolve(import.meta.dirname, '../..');

test('脚手架生成符合 ^ 与字段角色政策的包，详情文档与 SVG 通过详情门禁', (t) => {
  const tmp = join(repo, 'tmp');
  mkdirSync(tmp, { recursive: true });
  const scratch = mkdtempSync(join(tmp, 'new-plugin-'));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));

  const kernelDir = join(scratch, 'kernel');
  mkdirSync(kernelDir, { recursive: true });
  writeFileSync(join(kernelDir, 'package.json'), JSON.stringify({
    name: '@deepseek-ai/dsh', version: '0.4.0-rc.1', dependencies: { '@deepseek-ai/cordis': '~4.3.0' },
  }));

  const outRoot = join(scratch, 'out');
  const env = { ...process.env, DSH_INSTALL_DIR: kernelDir, DSH_LAUNCHER_DIR: join(scratch, 'no-launcher') };
  delete env.DSH_KERNEL_VERSION;
  for (const [name, extra] of [['dsh-fixture-ui', ['--config-ui']], ['dsh-fixture-host', ['--host-only']]]) {
    const run = spawnSync(process.execPath, [join(repo, 'tools/new-plugin.mjs'), name, '--no-install', '--out', outRoot, ...extra], {
      cwd: repo,
      env,
      encoding: 'utf8',
    });
    assert.equal(run.status, 0, run.stdout + run.stderr);
    const dir = join(outRoot, name);
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    assert.equal(pkg.engines.dsh, '^0.4.0-rc.1');
    assert.equal(pkg.peerDependencies.react, undefined);
    assert.equal(pkg.dependencies?.react, undefined);
    for (const dep of Object.keys(pkg.peerDependencies)) assert.ok(!dep.startsWith('@deepseek-ai/dsh-client-'));
    for (const dep of Object.keys(pkg.dependencies ?? {})) assert.ok(!dep.startsWith('@deepseek-ai/dsh-client-'));
    assert.equal(pkg.peerDependencies['@deepseek-ai/cordis'], pkg.devDependencies['@deepseek-ai/cordis']);
    assert.equal(pkg.peerDependencies['@deepseek-ai/dsh-tools'], pkg.devDependencies['@deepseek-ai/dsh-tools']);
    assert.equal(pkg.devDependencies['@deepseek-ai/dsh-client-locale'] !== undefined, extra.includes('--config-ui') || !extra.includes('--host-only'));

    const details = [...pluginDetails(dir)];
    const enDetail = details.find((d) => d.locale === 'locale/en.json');
    assert.equal(enDetail.detail, 'docs/DETAIL.md');
    assert.equal(enDetail.image, 'docs/preview.svg');
    assert.ok(readFileSync(join(dir, 'docs/DETAIL.md'), 'utf8').trim().length > 0);

    const svgCheck = spawnSync(process.execPath, [join(repo, 'scripts/check/assert-detail.mjs'), '--stdin', 'preview'], {
      input: readFileSync(join(dir, 'docs/preview.svg'), 'utf8'), encoding: 'utf8',
    });
    assert.equal(svgCheck.status, 0, svgCheck.stdout + svgCheck.stderr);

    const buildText = readFileSync(join(dir, 'build.mjs'), 'utf8');
    assert.ok(buildText.includes('@tanstack/react-virtual') && buildText.includes('dsh-client-ui-dockkit'));
    for (const file of ['build.mjs', 'scripts/smoke-host.mjs', ...(pkg.dsh.client ? ['scripts/smoke-client.mjs'] : [])]) {
      const syntax = spawnSync(process.execPath, ['--check', join(dir, file)], { encoding: 'utf8' });
      assert.equal(syntax.status, 0, `${file}: ${syntax.stderr}`);
    }
  }
});

test('dom-harness 校验自注册 id 并记录 primitives 未命中导出', async (t) => {
  const tmp = join(repo, 'tmp');
  mkdirSync(tmp, { recursive: true });
  const scratch = mkdtempSync(join(tmp, 'dom-harness-'));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));

  const stub = primitivesStub({ Button: 'b' });
  assert.equal(stub.Button, 'b');
  assert.deepEqual(stub.__misses, []);
  stub.UnknownButton();
  assert.ok(stub.__misses.includes('UnknownButton'));

  const strictStub = primitivesStub({}, { strict: true });
  assert.throws(() => strictStub.MissingThing(), /未命中/);

  const pkgDir = join(scratch, 'client-pkg');
  mkdirSync(join(pkgDir, 'lib'), { recursive: true });
  writeFileSync(join(pkgDir, 'package.json'), JSON.stringify({ name: '@fixture/client', type: 'module' }));
  writeFileSync(join(pkgDir, 'lib/client.js'), "window.__ModuleLoader__.load({ id: '@wrong/id', factory: () => ({ bad: true }) });\n");
  await assert.rejects(loadClientBundle({ root: pkgDir, primitives: {} }), /不符/);

  writeFileSync(join(pkgDir, 'lib/client.js'), "window.__ModuleLoader__.load({ id: '@fixture/client', factory: () => ({ good: true }) });\n");
  assert.deepEqual(await loadClientBundle({ root: pkgDir, primitives: {} }), { good: true });
});
