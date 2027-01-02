import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const root = join(import.meta.dirname, '../..');
const parserPackage = join(root, 'plugins/dsh-model-submenu');
const requireFromParserPackage = createRequire(join(parserPackage, 'package.json'));
const include = dirname(requireFromParserPackage.resolve('@deepseek-ai/cordis-plugin-include/package.json'));
const presetName = '@fixture/dsh-preset-demo';

const patch = `
- insert:
    - id: preset-neighbor
      name: '@deepseek-ai/dsh-agent-preset'
      config:
        id: neighbor
        order: 99
        name: Neighbor
        description: Wrong description
    - id: preset-demo
      name: "@deepseek-ai/dsh-agent-preset"
      config:
        id: demo
        order: 6
        plugins:
          - id: child
            name: Child
            config:
              description: Wrong nested description
              expression: !!js (() => { throw new Error('must not run') })()
        name: 'Example''s # title' # Comment outside the string
        description: >-
          Folded description on
          two source lines.
    - id: preset-trailing
      name: '@deepseek-ai/dsh-agent-preset'
      config:
        id: trailing
        order: 100
        name: Trailing
`;

const dump = `
- id: preset-neighbor
  name: '@deepseek-ai/dsh-agent-preset'
  config: { id: neighbor, order: 99, plugins: [{ id: neighbor-child }] }
- id: preset-demo
  name: '@deepseek-ai/dsh-agent-preset'
  config:
    id: demo
    order: 6
    plugins:
      - id: child
        expression: !!js (() => { throw new Error('must not run') })()
- id: preset-trailing
  name: '@deepseek-ai/dsh-agent-preset'
  config: { id: trailing, order: 100, plugins: [{ id: trailing-child }] }
`;

const formattedDump = `
  - id: preset-neighbor
    name: '@deepseek-ai/dsh-agent-preset'
    config: { id: neighbor, order: 99, plugins: [{ id: neighbor-child }] }
  - id: "preset-demo"
    name: "@deepseek-ai/dsh-agent-preset"
    config:
        id: 'demo'
        order: 0x6
        plugins:
        - id: "child"
          expression: !!js (() => { throw new Error('must not run') })()
  - id: preset-trailing
    name: '@deepseek-ai/dsh-agent-preset'
    config: { id: trailing, order: 100, plugins: [{ id: trailing-child }] }
`;

function fixture(t) {
  const tmp = join(root, 'tmp');
  mkdirSync(tmp, { recursive: true });
  const dir = mkdtempSync(join(tmp, 'preset-yaml-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const put = (path, content, mode) => {
    const target = join(dir, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content, { mode });
    return target;
  };
  put('AGENTS.md', '');
  mkdirSync(join(dir, '.githooks'));
  mkdirSync(join(dir, 'tools/lib'), { recursive: true });
  for (const path of ['preset-compose.mjs', 'market-index.mjs', 'lib/repo.mjs', 'lib/preset-yaml.mjs', 'lib/npm-registry.mjs', 'lib/release-timing.mjs']) {
    copyFileSync(join(root, 'tools', path), join(dir, 'tools', path));
  }
  put('presets/demo/demo.patch.yml', patch);
  put('presets/demo/package.json', JSON.stringify({
    name: presetName, dsh: { bundle: { patch: 'demo.patch.yml' } },
  }));
  put('plugins/dsh-model-submenu/package.json', '{}');
  symlinkSync(join(parserPackage, 'node_modules'), join(dir, 'plugins/dsh-model-submenu/node_modules'), 'junction');

  const fakeKernel = 'launcher/versions/0.0.1/node_modules';
  put(`${fakeKernel}/@deepseek-ai/dsh/package.json`, '{"name":"@deepseek-ai/dsh","version":"0.0.1"}');
  symlinkSync(include, join(dir, fakeKernel, '@deepseek-ai/cordis-plugin-include'), 'junction');
  put(`${fakeKernel}/.bin/dsh`, `#!/usr/bin/env node
const { readFileSync } = require('node:fs');
process.stdout.write(readFileSync(process.env.PRESET_YAML_TEST_DUMP, 'utf8'));
`, 0o755);

  const run = (tool, args, env) => exec(process.execPath, [join(dir, 'tools', tool), ...args], {
    cwd: dir, timeout: 10_000, env: {
      ...process.env, DSH_HOME: join(dir, 'dsh-home'), DSH_LAUNCHER_DIR: join(dir, 'launcher'), ...env,
    },
  });
  const compose = (yaml) => run('preset-compose.mjs', ['demo', '--dsh', '0.0.1', '--json'], {
    PRESET_YAML_TEST_DUMP: put('dump.yml', yaml),
  });
  return { dir, put, run, compose };
}

describe('test-preset-yaml', { concurrency: true }, () => {
test('preset composition accepts equivalent YAML layout and reads order from the target patch config', async (t) => {
  const { compose } = fixture(t);
  for (const yaml of [dump, formattedDump]) {
    const { stdout } = await compose(yaml);
    const [result] = JSON.parse(stdout);
    assert.equal(result.ok, true);
    assert.deepEqual(result.rows, ['child']);
    assert.equal(result.order, '6');
  }
});

test('preset composition rejects a missing root entry even if a neighbor contains the target id', async (t) => {
  const { compose } = fixture(t);
  const yaml = '- id: neighbor\n  config:\n    - id: preset-demo\n';
  await assert.rejects(compose(yaml), (error) => {
    assert.equal(error.code, 1);
    assert.match(JSON.parse(error.stdout)[0].reason, /没有 preset-demo 行/u);
    return true;
  });
});

test('preset composition still checks package, config id, order and direct plugins', async (t) => {
  const { compose } = fixture(t);
  const yaml = dump.replace(/- id: preset-demo\n[\s\S]*?(?=- id: preset-trailing)/u, `- id: preset-demo
  name: '@fixture/wrong-package'
  config:
    id: other
    order: 99
    plugins: []
    extras: [{ id: not-a-plugin }]
`);
  await assert.rejects(compose(yaml), (error) => {
    assert.equal(error.code, 1);
    const [result] = JSON.parse(error.stdout);
    assert.match(result.reason, /这一行不是 @deepseek-ai\/dsh-agent-preset/u);
    assert.match(result.reason, /config\.id 是 "other"/u);
    assert.match(result.reason, /order 是 99，patch 里写的是 6/u);
    assert.match(result.reason, /config\.plugins 里一行都没有/u);
    return true;
  });
});

test('market displays direct strings after processing tags, folds, quotes and comments', async (t) => {
  const { dir, put, run } = fixture(t);
  put('presets/demo/extra.patch.yml', '- id: unrelated\n  config: { name: Wrong, description: Wrong }\n');
  const registry = createServer((request, response) => {
    if (decodeURIComponent(request.url) !== `/${presetName}`) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({
      versions: { '1.0.0': { engines: { dsh: '>=1.0.0' }, dsh: { bundle: {} } } },
      time: { '1.0.0': '2025-01-01T00:00:00Z' },
    }));
  });
  await new Promise((resolve, reject) => registry.once('error', reject).listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve, reject) => registry.close((error) => error ? reject(error) : resolve())));
  for (const [index, bundlePatch] of ['demo.patch.yml', ['extra.patch.yml', 'demo.patch.yml']].entries()) {
    put('presets/demo/package.json', JSON.stringify({ name: presetName, dsh: { bundle: { patch: bundlePatch } } }));
    const out = `tmp/market-${index}`;
    await run('market-index.mjs', [
      '--registry', `http://127.0.0.1:${registry.address().port}`, '--url', 'https://example.com/index.json', '--out', out,
    ]);
    const [preset] = JSON.parse(readFileSync(join(dir, out, 'index.json'), 'utf8')).plugins;
    assert.equal(preset.name, presetName);
    assert.equal(preset.title, "Example's # title");
    assert.equal(preset.description, 'Folded description on two source lines.');
  }
});

function copyFixture(t) {
  const { dir, put, run } = fixture(t);
  const id = 'demo-cordis';
  put('tools/lib/preset-copies.json', JSON.stringify({
    copies: [{
      id, official: 'cordis', order: 6,
      renames: [{ pattern: id, replacement: 'cordis' }],
      dropLines: ['^        (?:name|description): .*'],
    }],
  }));
  for (const path of ['preset-copy.mjs', 'lib/dsh-source.mjs', 'lib/preset-copies.mjs']) {
    copyFileSync(join(root, 'tools', path), join(dir, 'tools', path));
  }
  const source = join(dir, 'source');
  mkdirSync(source);
  const git = (...args) => execFileSync('git', ['-C', source, ...args], { encoding: 'utf8' });
  git('init', '-q');
  const tag = (version, presets) => {
    for (const [name, text] of Object.entries(presets)) {
      put(`source/packages/bundle/web-app/presets/${name}.patch.yml`, text);
    }
    git('add', '--all');
    git('-c', 'user.name=Preset Test', '-c', 'user.email=preset@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-qm', version);
    git('tag', `dsh-v${version}`);
  };
  const row = (name, order, option = 'base') => `- insert:
    - id: preset-${name}
      name: '@deepseek-ai/dsh-agent-preset'
      config:
        id: ${name}
        order: ${order}
        plugins:
          - id: child
            name: '@fixture/child'
            config:
              unrelated: ${option}
`;
  const local = (option = 'base', order = 6) => `# from dsh 0.0.1
${row(id, order, option).replace('        plugins:', '        name: Local Cordis\n        plugins:')}`;
  const putLocal = (text) => put(`presets/${id}/${id}.patch.yml`, text);
  const recopy = () => run('preset-copy.mjs', [id, '--recopy', '--to', '0.0.2'], { DSH_SOURCE: source });
  const diff = (official) => {
    const installed = 'launcher/versions/0.0.1/node_modules/.pnpm/@deepseek-ai+dsh-web-app@0.0.1';
    put(`${installed}/node_modules/@deepseek-ai/dsh-web-app/presets/cordis.patch.yml`, official);
    return run('preset-copy.mjs', [id, '--diff', '--dsh', '0.0.1']);
  };
  tag('0.0.1', { cordis: row('cordis', 4) });
  return { dir, tag, row, local, putLocal, recopy, diff };
}

test('preset recopy preserves registered order 6 when official Cordis moves from 4 to 5', async (t) => {
  const { tag, row, local, putLocal, recopy } = copyFixture(t);
  tag('0.0.2', { cordis: row('cordis', 5, 'upstream'), chat: row('chat', 4) });
  const path = putLocal(local());
  await recopy();
  assert.equal(readFileSync(path, 'utf8'), local('upstream').replace('dsh 0.0.1', 'dsh 0.0.2'));
});

test('preset recopy refuses when another official preset reaches the registered order', async (t) => {
  const { tag, row, local, putLocal, recopy } = copyFixture(t);
  tag('0.0.2', { cordis: row('cordis', 5), chat: row('chat', 6) });
  const original = local();
  const path = putLocal(original);
  await assert.rejects(recopy(), /order=6.*官方.*6/u);
  assert.equal(readFileSync(path, 'utf8'), original);
});

test('preset recopy reports unrelated edits through the usual three-way conflict', async (t) => {
  const { dir, tag, row, local, putLocal, recopy } = copyFixture(t);
  tag('0.0.2', { cordis: row('cordis', 5, 'upstream') });
  const original = local('custom');
  const path = putLocal(original);
  await assert.rejects(recopy(), (error) => {
    assert.equal(error.code, 1);
    assert.match(error.stderr, /三方合并有冲突/u);
    return true;
  });
  assert.equal(readFileSync(path, 'utf8'), original);
  const conflict = readFileSync(join(dir, 'tmp/preset-copy/conflict.yml'), 'utf8');
  assert.equal(conflict.match(/^<<<<<<</gm)?.length, 1);
  assert.match(conflict, /<<<<<<<[^\n]*\n +unrelated: custom\n(?:\|{7}[^\n]*\n +unrelated: base\n)?=======\n +unrelated: upstream\n>>>>>>>/u);
  assert.match(conflict, /^        order: 6$/mu);
});

test('preset diff accepts earlier official orders and reports unrelated nested order changes', async (t) => {
  const { row, local, putLocal, diff } = copyFixture(t);
  const nestedOrder = (text, order) => text.replace('              unrelated:', `              order: ${order}\n              unrelated:`);
  putLocal(nestedOrder(local(), 17));
  for (const order of [4, 5]) {
    const { stdout } = await diff(nestedOrder(row('cordis', order), 17));
    assert.match(stdout, /preset-copy: ok/u);
  }
  await assert.rejects(diff(nestedOrder(row('cordis', 5), 18)), /官方： +order: 18/u);
});
});
