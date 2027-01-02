import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { ledgerFailureText, runLedger } from './assert-ledger.mjs';

const repo = resolve(import.meta.dirname, '../..');
const demoManifestPath = 'plugins/dsh-demo/package.json';
const demoClientPath = 'plugins/dsh-demo/lib/client.js';
const demoPresetPath = 'presets/demo-preset/demo-preset.patch.yml';

function fixture(t) {
  const tmp = join(repo, 'tmp');
  mkdirSync(tmp, { recursive: true });
  const root = mkdtempSync(join(tmp, 'ledger-invariants-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const put = (path, contents) => {
    const destination = join(root, path);
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, contents);
  };
  for (const path of [
    'scripts/check/assert-ledger.mjs',
    'scripts/check/dsh-range.mjs',
    'tools/lib/plugin-details.mjs',
    'tools/lib/preset-copies.mjs',
    'tools/lib/repo.mjs',
  ]) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    copyFileSync(join(repo, path), join(root, path));
  }
  mkdirSync(join(root, '.githooks'));
  mkdirSync(join(root, 'launcher'));
  put('AGENTS.md', '# AGENTS\n');
  put('.gitignore', 'node_modules\ntmp/\n');
  put('package.json', JSON.stringify({ name: 'fixture', private: true, scripts: {} }, null, 2));
  put('README.md', [
    '# fixture',
    '<table>',
    '  <tbody>',
    '    <tr>',
    '      <td><b>域</b></td>',
    '      <td><a href="./plugins/dsh-demo"><code>@lynn123411/dsh-demo</code></a></td>',
    '      <td>示例</td>',
    '      <td><code>dsh plugin --profile web add @lynn123411/dsh-demo</code></td>',
    '    </tr>',
    '  </tbody>',
    '</table>',
    '| [demo-preset](./presets/demo-preset) | 示例 | `dsh plugin --profile web add @lynn123411/dsh-preset-demo-preset` |',
  ].join('\n'));
  put('tools/lib/preset-copies.json', JSON.stringify({
    version: 1,
    copies: [{ id: 'demo-preset', order: 6, official: null }],
  }, null, 2));
  put('plugins/dsh-demo/.gitignore', 'node_modules\n/lib/\n');
  put('plugins/dsh-demo/cordis.patch.yml', "- insert:\n    - id: dsh-demo\n      name: '@lynn123411/dsh-demo'\n");
  put('plugins/dsh-demo/src/index.ts', 'export const name = "dsh-demo";\n');
  put('plugins/dsh-demo/lib/index.js', 'export const name = "dsh-demo";\n');
  put(demoClientPath, 'window.__ModuleLoader__.load({ id: "@lynn123411/dsh-demo", factory: () => ({}) });\n');
  put('plugins/dsh-demo/locale/en.json', JSON.stringify({ meta: { title: 'Demo', detail: 'docs/DETAIL.md' } }));
  put('plugins/dsh-demo/docs/DETAIL.md', '![Demo](preview.svg)\n');
  put('plugins/dsh-demo/docs/preview.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>\n');
  const demoManifest = {
    name: '@lynn123411/dsh-demo',
    version: '0.1.0',
    type: 'module',
    main: 'lib/index.js',
    exports: { '.': './lib/index.js', './client': './lib/client.js' },
    files: ['lib', 'cordis.patch.yml', 'README.md', 'locale', 'docs'],
    license: 'MIT',
    scripts: { build: 'node build.mjs', typecheck: 'tsc --noEmit', check: 'pnpm typecheck && pnpm test' },
    dsh: { bundle: { patch: './cordis.patch.yml' }, client: { platform: 'web' } },
    engines: { dsh: '^1.0.0' },
    packageManager: 'pnpm@11.7.0',
    publishConfig: { access: 'public' },
  };
  const putDemoManifest = (overrides = {}) => put(demoManifestPath, JSON.stringify({ ...demoManifest, ...overrides }, null, 2));
  putDemoManifest();
  put('plugins/dsh-demo/README.md', [
    '# @lynn123411/dsh-demo',
    '## 概述',
    '## 安装与开关',
    'dsh plugin --profile web add @lynn123411/dsh-demo',
    '## 配置',
    '## 实现',
    '## 模型体验',
    '## 限制',
    '## 验证',
  ].join('\n'));
  put(demoPresetPath, '- insert:\n    - id: preset-demo-preset\n      config:\n        id: demo-preset\n        order: 6\n');
  put('presets/demo-preset/DETAILS.md', '# Details\n');
  put('presets/demo-preset/README.md', [
    '# demo-preset — Demo',
    'See [DETAILS.md](./DETAILS.md).',
    '## 功能',
    '## 特性',
    '## 安装',
    'dsh plugin --profile web add @lynn123411/dsh-preset-demo-preset',
  ].join('\n'));
  put('presets/demo-preset/package.json', JSON.stringify({
    name: '@lynn123411/dsh-preset-demo-preset',
    version: '0.1.0',
    files: ['demo-preset.patch.yml', 'README.md', 'DETAILS.md'],
    license: 'MIT',
    scripts: { check: 'node --version' },
    dsh: { bundle: { patch: './demo-preset.patch.yml' } },
    engines: { dsh: '^1.0.0' },
    packageManager: 'pnpm@11.7.0',
    publishConfig: { access: 'public' },
  }, null, 2));

  const run = async (...args) => {
    const keys = ['DSH_HOME', 'DSH_LAUNCHER_DIR', 'DSH_INSTALL_DIR'];
    const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
    process.env.DSH_HOME = root;
    process.env.DSH_LAUNCHER_DIR = join(root, 'launcher');
    delete process.env.DSH_INSTALL_DIR;
    try {
      const result = await runLedger({ root, argv: ['--quiet', '--dsh', '1.0.0', ...args] });
      return {
        status: result.status,
        stdout: '',
        stderr: result.findings.length === 0 ? '' : ledgerFailureText(result.findings),
      };
    } finally {
      for (const key of keys) {
        if (saved[key] === undefined) delete process.env[key];
        else process.env[key] = saved[key];
      }
    }
  };
  return { root, put, putDemoManifest, run };
}

test('baseline fixture passes all ledger invariants', async (t) => {
  const { run } = fixture(t);
  const res = await run();
  assert.equal(res.status, 0, res.stderr);
});

test('reports both the directory name and npm name of a compressed archive', async (t) => {
  const { root, put, run } = fixture(t);
  const slug = 'retired-example';
  const name = '@fixture/former-package';
  const archive = join(root, 'archive', 'presets', slug + '.tar.gz');
  put(join('tmp', slug, 'package.json'), JSON.stringify({ name }));
  mkdirSync(dirname(archive), { recursive: true });
  execFileSync('tar', ['-czf', archive, '-C', join(root, 'tmp'), slug]);
  put('docs/history.md', [slug, name].join('\n'));
  const res = await run('--source-only');
  assert.equal(res.status, 1, res.stderr);
  for (const alias of [slug, name]) {
    assert.ok(res.stderr.includes(`提到已归档的 ${alias}（现在在 archive/presets/${slug}.tar.gz）`), res.stderr);
  }
});

test('engines.dsh 接受 ^ 与带 <下一大版本-0 上界的 range，拒绝无上限或跨 minor range', async (t) => {
  const { root, putDemoManifest, run } = fixture(t);
  const setPresetEngine = (range) => {
    const p = join(root, 'presets/demo-preset/package.json');
    const pkg = JSON.parse(readFileSync(p, 'utf8'));
    pkg.engines = { dsh: range };
    writeFileSync(p, JSON.stringify(pkg));
  };
  for (const dsh of ['>=1.0.0', '>=1.0.0 <1.5.0-0', '>=1bad', '^0.9.0', '^1.0', '>=1.0.0\n']) {
    putDemoManifest({ engines: { dsh } });
    const res = await run();
    assert.equal(res.status, 1, `${dsh}\n${res.stderr}`);
    assert.match(res.stderr, /engines\.dsh 须指向目标内核/u);
  }
  for (const dsh of ['^1.0.0', '>=1.0.0 <2.0.0-0']) {
    putDemoManifest({ engines: { dsh } });
    const res = await run();
    assert.equal(res.status, 0, `${dsh}\n${res.stderr}`);
  }
  putDemoManifest({ engines: { dsh: '^1.0.0-rc.1' } });
  setPresetEngine('^1.0.0-rc.1');
  const prereleaseRes = await run('--dsh', '1.0.0-rc.1');
  assert.equal(prereleaseRes.status, 0, prereleaseRes.stderr);
});

test('依赖字段角色、版本对齐与 --require-kernel 政策', async (t) => {
  const { put, putDemoManifest, run } = fixture(t);
  put('plugins/dsh-demo/pnpm-workspace.yaml', 'minimumReleaseAgeExclude:\n  - "@deepseek-ai/*"\n');
  const base = {
    '@deepseek-ai/cordis': '^4.3.1-alpha.3',
  };
  putDemoManifest({
    peerDependencies: { ...base },
    devDependencies: { ...base },
  });
  const goodSource = await run('--source-only');
  assert.equal(goodSource.status, 0, goodSource.stderr);
  putDemoManifest({ devDependencies: { ...base } });
  assert.match((await run('--source-only')).stderr, /@deepseek-ai\/cordis 若声明须在 peerDependencies \+ devDependencies/u);
  putDemoManifest({ peerDependencies: { '@deepseek-ai/dsh-client-ui-primitives': '^1.0.0' } });
  assert.match((await run('--source-only')).stderr, /只能放在 devDependencies/u);
  putDemoManifest({ dependencies: { react: '^19.3.1' } });
  assert.match((await run('--source-only')).stderr, /dependencies\.react.*只能放在 devDependencies/u);
  putDemoManifest({ devDependencies: { '@deepseek-ai/cordis-plugin-include': '1.2.1' } });
  assert.match((await run('--source-only')).stderr, /cordis-plugin-include.*主\/次版本/u);
  putDemoManifest({ optionalDependencies: { '@deepseek-ai/dsh-foo': '^1.0.0' } });
  assert.match((await run('--source-only')).stderr, /optionalDependencies\.@deepseek-ai\/dsh-foo 禁止声明/u);
  putDemoManifest({ devDependencies: { '@deepseek-ai/schemastery': '^3.20.1' } });
  assert.match((await run('--source-only')).stderr, /@deepseek-ai\/schemastery.*\^3\.21\.1-alpha\.3/u);
  putDemoManifest({
    devDependencies: { '@deepseek-ai/dsh-agent': '^1.0.0' },
  });
  put('plugins/dsh-demo/src/value.ts', "import { emitAgentEvent } from '@deepseek-ai/dsh-agent';\nconsole.log(emitAgentEvent);\n");
  assert.match((await run('--source-only')).stderr, /源码 value import 了 @deepseek-ai\/dsh-agent/u);
  putDemoManifest({
    peerDependencies: { '@deepseek-ai/dsh-agent': '^1.0.0' },
    devDependencies: { '@deepseek-ai/dsh-agent': '^1.0.0' },
  });
  const good = await run('--source-only');
  assert.equal(good.status, 0, good.stderr);
  const requireKernel = await run('--source-only', '--require-kernel');
  assert.equal(requireKernel.status, 1);
  assert.match(requireKernel.stderr, /要求内核可用（--require-kernel）/u);
});

test('root README kernel version must match a package engines.dsh', async (t) => {
  const { root, put, putDemoManifest, run } = fixture(t);
  const path = join(root, 'README.md');
  const original = readFileSync(path, 'utf8');
  put('README.md', original + '\n适用于 DSH 1.0.0。\n');
  let res = await run('--source-only');
  assert.equal(res.status, 0, res.stderr);
  put('README.md', original + '\n适用于 DSH 0.9.0。\n');
  res = await run('--source-only');
  assert.equal(res.status, 1, res.stderr);
  assert.match(res.stderr, /README\.md:\d+\n\s+写着内核版本 0\.9\.0/u);
  putDemoManifest({ engines: { dsh: '^0.4.0-rc.1' } });
  const presetPkgPath = join(root, 'presets/demo-preset/package.json');
  const presetPkg = JSON.parse(readFileSync(presetPkgPath, 'utf8'));
  presetPkg.engines = { dsh: '^0.4.0-rc.1' };
  writeFileSync(presetPkgPath, JSON.stringify(presetPkg));
  put('README.md', original + '\n适用于 DSH 0.4.0-rc.1。\n');
  const olderOk = await run('--source-only', '--dsh', '0.4.0-rc.1');
  assert.equal(olderOk.status, 0, olderOk.stderr);
  put('README.md', original + '\n适用于 DSH 0.4.0-rc.4。\n');
  assert.equal((await run('--source-only', '--dsh', '0.4.0-rc.1')).status, 1);
});

test('docs DSH version literals follow engines.dsh', async (t) => {
  const { put, run } = fixture(t);
  put('docs/subsystem/plugin-pages.md', 'DSH 1.0.0.\n');
  let res = await run('--source-only');
  assert.equal(res.status, 0, res.stderr);
  put('docs/subsystem/plugin-pages.md', 'DSH 0.9.0.\n');
  res = await run('--source-only');
  assert.equal(res.status, 1, res.stderr);
  assert.match(res.stderr, /docs\/subsystem\/plugin-pages\.md:1\n\s+写着内核版本 0\.9\.0/u);
});

test('only source-patched translator devDependencies may exact-pin the engine', async (t) => {
  const { put, putDemoManifest, run } = fixture(t);
  put('plugins/dsh-demo/pnpm-workspace.yaml', 'minimumReleaseAgeExclude:\n  - "@deepseek-ai/*"\n');
  putDemoManifest({ devDependencies: { '@deepseek-ai/dsh-experimental-translator': '1.0.0' } });
  let res = await run('--source-only');
  assert.equal(res.status, 0, res.stderr);
  putDemoManifest({ devDependencies: { '@deepseek-ai/dsh-experimental-translator': '1.0.5' } });
  res = await run('--source-only');
  assert.equal(res.status, 1, res.stderr);
  assert.match(res.stderr, /devDependencies\.@deepseek-ai\/dsh-experimental-translator = 1\.0\.5/u);
});

test('detects Web client declarations that the Host rejects or skips', async (t) => {
  const { putDemoManifest, run } = fixture(t);
  const cases = [
    [null, /dsh\.client 要写成对象/u],
    [{ platform: 'desktop' }, /dsh\.client\.platform 要写成 web/u],
    [{ platform: 'web', inject: '@deepseek-ai/example' }, /dsh\.client\.inject 要写成字符串数组/u],
    [{ platform: 'web', external: [false] }, /dsh\.client\.external 要写成字符串数组/u],
    [{ platform: 'web', immediately: 'true' }, /dsh\.client\.immediately 要写成布尔值/u],
  ];
  for (const [client, message] of cases) {
    putDemoManifest({ dsh: { bundle: { patch: './cordis.patch.yml' }, client } });
    const res = await run('--source-only');
    assert.equal(res.status, 1, res.stderr);
    assert.match(res.stderr, message);
  }
  putDemoManifest({
    dsh: { bundle: { patch: './cordis.patch.yml' }, client: { platform: 'web', inject: [], external: ['example'], immediately: true } },
    exports: { '.': './lib/index.js', './client': { default: './lib/client.js' } },
  });
  const res = await run();
  assert.equal(res.status, 0, res.stderr);
});

test('checks the Web client artifact for selected packages outside source-only mode', async (t) => {
  const { root, run } = fixture(t);
  rmSync(join(root, demoClientPath));
  const source = await run('--source-only');
  assert.equal(source.status, 0, source.stderr);
  const outOfScope = await run('--tool-packages', dirname(demoPresetPath));
  assert.equal(outOfScope.status, 0, outOfScope.stderr);
  const res = await run('--tool-packages', dirname(demoManifestPath));
  assert.equal(res.status, 1, res.stderr);
  assert.match(res.stderr, /exports\["\.\/client"\] 指向的浏览器入口文件不存在/u);
});

test('rejects root dependencies, trailing-slash node_modules, and package tmp/', async (t) => {
  const { root, put, run } = fixture(t);
  put('package.json', JSON.stringify({ name: 'fixture', private: true, devDependencies: { foo: '1.0.0' } }));
  put('.gitignore', 'node_modules/\n');
  mkdirSync(join(root, 'plugins/dsh-demo/tmp'), { recursive: true });
  const res = await run();
  assert.equal(res.status, 1);
  assert.match(res.stderr, /零依赖/u);
  assert.match(res.stderr, /不要带尾斜杠/u);
  assert.match(res.stderr, /不要建 tmp/u);
});

test('rejects broken HTML rowspan and missing plugin rows in root README', async (t) => {
  const { put, run } = fixture(t);
  put('README.md', [
    '# fixture',
    '<table><tbody>',
    '<tr><td rowspan="2"><b>域</b></td><td><a href="./plugins/dsh-demo"><code>@lynn123411/dsh-demo</code></a></td><td>示例</td><td><code>dsh plugin --profile web add @lynn123411/dsh-demo</code></td></tr>',
    '</tbody></table>',
    '| [demo-preset](./presets/demo-preset) | 示例 | `dsh plugin --profile web add @lynn123411/dsh-preset-demo-preset` |',
  ].join('\n'));
  const res = await run();
  assert.equal(res.status, 1);
  assert.match(res.stderr, /rowspan 总行数超出实际行数/u);
});

test('enforces README section order, preset DETAILS packaging, and zero-dep pnpm-workspace omission', async (t) => {
  const { put, run } = fixture(t);
  put('plugins/dsh-demo/README.md', [
    '# @lynn123411/dsh-demo',
    '## 概述',
    '## 配置',
    '## 安装与开关',
    'dsh plugin --profile web add @lynn123411/dsh-demo',
    '## 实现',
    '## 模型体验',
    '## 限制',
    '## 验证',
  ].join('\n'));
  put('presets/demo-preset/pnpm-workspace.yaml', 'minimumReleaseAgeExclude:\n  - "@deepseek-ai/*"\n');
  put('presets/demo-preset/package.json', JSON.stringify({
    name: '@lynn123411/dsh-preset-demo-preset',
    version: '0.1.0',
    files: ['demo-preset.patch.yml', 'README.md'],
    license: 'MIT',
    scripts: { check: 'node --version' },
    dsh: { bundle: { patch: './demo-preset.patch.yml' } },
    engines: { dsh: '^1.0.0' },
    packageManager: 'pnpm@11.7.0',
    publishConfig: { access: 'public' },
  }));
  const res = await run();
  assert.equal(res.status, 1);
  assert.match(res.stderr, /二级标题顺序或集合不符/u);
  assert.match(res.stderr, /零依赖包不要放 pnpm-workspace\.yaml/u);
  assert.match(res.stderr, /files 要包含 DETAILS\.md/u);
});

test('enforces typecheck in check, bare client root insert, detail packaging, and bundle purity', async (t) => {
  const { put, run } = fixture(t);
  put('plugins/dsh-demo/package.json', JSON.stringify({
    name: '@lynn123411/dsh-demo',
    version: '0.1.0',
    type: 'module',
    main: 'lib/index.js',
    exports: { '.': './lib/index.js' },
    files: ['lib', 'cordis.patch.yml', 'README.md', 'locale'],
    license: 'MIT',
    scripts: { build: 'node build.mjs', typecheck: 'tsc --noEmit', check: 'pnpm test' },
    dsh: { bundle: { patch: './cordis.patch.yml' }, client: { platform: 'web' } },
    engines: { dsh: '^1.0.0' },
    packageManager: 'pnpm@11.7.0',
    publishConfig: { access: 'public' },
  }));
  put('plugins/dsh-demo/cordis.patch.yml', "- insert:\n    - id: dsh-demo\n      name: '@lynn123411/dsh-demo/subpath'\n");
  put('plugins/dsh-demo/lib/index.js', 'class Context {} const tag = "@deepseek-ai/cordis";\n');
  put('plugins/dsh-demo/lib/client.js', 'export const bad = true;\n');
  const res = await run();
  assert.equal(res.status, 1);
  assert.match(res.stderr, /scripts\.check 要包含 typecheck/u);
  assert.match(res.stderr, /exports 要导出 \.\/client/u);
  assert.match(res.stderr, /裸包名/u);
  assert.match(res.stderr, /files 漏掉了声明的详情资源 docs\/DETAIL\.md/u);
  assert.match(res.stderr, /把 @deepseek-ai\/cordis 打进包内/u);
});

test('enforces preset order in JSON registry without duplicating markdown link checks', async (t) => {
  const { put, run } = fixture(t);
  put('tools/lib/preset-copies.json', JSON.stringify({
    version: 1,
    copies: [{ id: 'demo-preset', order: 9, official: null }],
  }));
  put('AGENTS.md', '# AGENTS\nSee [missing](./docs/nope.md).\n');
  const res = await run();
  assert.equal(res.status, 1);
  assert.match(res.stderr, /order 登记与 demo-preset\.patch\.yml 不一致/u);
  assert.doesNotMatch(res.stderr, /文档链接指向不存在的路径/u);
});

test('rejects tracked lib/ files in built packages', async (t) => {
  const { root, run } = fixture(t);
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '-f', 'plugins/dsh-demo/lib/index.js'], { cwd: root });
  const res = await run();
  assert.equal(res.status, 1);
  assert.match(res.stderr, /构建产物不应入 Git/u);
});

test('rejects plugin test() calls placed after passed summary or top-level teardown', async (t) => {
  const { put, run } = fixture(t);
  put('plugins/dsh-demo/scripts/test-order.mjs', [
    'test("ok", () => {});',
    'container.remove();',
    'console.log("1/1 passed");',
    'test("late", () => {});',
  ].join('\n'));
  const res = await run();
  assert.equal(res.status, 1);
  assert.match(res.stderr, /汇总打印.*之后/u);
  assert.match(res.stderr, /顶层清理.*之后/u);
});

test('基线取自当前目标内核：0.4.1-alpha.2 通过、0.4.0-rc.1 拒绝，--require-kernel 缺失时不回退旧快照', async (t) => {
  const { root, put, putDemoManifest } = fixture(t);
  put('plugins/dsh-demo/pnpm-workspace.yaml', 'minimumReleaseAgeExclude:\n  - "@deepseek-ai/*"\n');
  const kdir = 'fake-kernel';
  put(`${kdir}/package.json`, JSON.stringify({
    name: '@deepseek-ai/dsh', version: '0.4.1-alpha.2',
    dependencies: {
      '@deepseek-ai/cordis': '~4.3.1-alpha.3',
      '@deepseek-ai/schemastery': '3.21.1-alpha.3',
      '@deepseek-ai/cordis-plugin-include': '~1.3.1-alpha.3',
      '@deepseek-ai/cordis-plugin-loader': '~1.3.1-alpha.3',
      '@deepseek-ai/cordis-plugin-group': '~1.3.1-alpha.3',
      '@deepseek-ai/dsh-web-app': '0.4.1-alpha.2',
    },
  }));
  put(`${kdir}/node_modules/@deepseek-ai/dsh-web-app/package.json`, JSON.stringify({ name: '@deepseek-ai/dsh-web-app', version: '0.4.1-alpha.2' }));
  put(`${kdir}/node_modules/@deepseek-ai/dsh-web-app/presets/ptc.patch.yml`, '- id: preset-ptc\n  order: 5\n');
  const kernelDir = join(root, kdir);
  const presetPkgPath = join(root, 'presets/demo-preset/package.json');
  const setEnginesAndCordis = (dshRange, cordisRange) => {
    putDemoManifest({
      engines: { dsh: dshRange },
      peerDependencies: { '@deepseek-ai/cordis': cordisRange },
      devDependencies: { '@deepseek-ai/cordis': cordisRange, '@deepseek-ai/cordis-plugin-include': '~1.3.1-alpha.3' },
    });
    const preset = JSON.parse(readFileSync(presetPkgPath, 'utf8'));
    preset.engines = { dsh: dshRange };
    writeFileSync(presetPkgPath, JSON.stringify(preset));
  };
  put('tools/lib/host-baseline-snapshot.json', JSON.stringify({ dshVersion: '0.4.0-rc.1' }));
  setEnginesAndCordis('^0.4.1-alpha.2', '^4.3.1-alpha.3');
  const runK = async (extraEnv = {}, ...args) => {
    const keys = ['DSH_HOME', 'DSH_LAUNCHER_DIR', 'DSH_INSTALL_DIR', 'DSH_KERNEL_VERSION'];
    const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
    Object.assign(process.env, {
      DSH_HOME: root,
      DSH_LAUNCHER_DIR: join(root, 'launcher'),
      DSH_INSTALL_DIR: kernelDir,
      ...extraEnv,
    });
    delete process.env.DSH_KERNEL_VERSION;
    try {
      const result = await runLedger({ root, argv: ['--quiet', '--source-only', ...args] });
      return {
        status: result.status,
        stdout: '',
        stderr: result.findings.length === 0 ? '' : ledgerFailureText(result.findings),
      };
    } finally {
      for (const key of keys) {
        if (saved[key] === undefined) delete process.env[key];
        else process.env[key] = saved[key];
      }
    }
  };
  const good = await runK({}, '--require-kernel');
  assert.equal(good.status, 0, good.stderr);
  const goodDefault = await runK();
  assert.equal(goodDefault.status, 0, goodDefault.stderr);
  setEnginesAndCordis('^0.4.0-rc.1', '^4.3.0');
  const stale = await runK();
  assert.equal(stale.status, 1, stale.stderr);
  assert.match(stale.stderr, /目标内核 0\.4\.1-alpha\.2/u);
  assert.match(stale.stderr, /\^4\.3\.1-alpha\.3/u);
  const missingKernel = await runK({ DSH_INSTALL_DIR: join(root, 'no-such-kernel') }, '--require-kernel');
  assert.equal(missingKernel.status, 1, missingKernel.stderr);
  assert.match(missingKernel.stderr, /要求内核可用（--require-kernel）/u);
  assert.doesNotMatch(missingKernel.stderr, /engines\.dsh 须指向/u);
});
