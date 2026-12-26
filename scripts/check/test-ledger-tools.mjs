import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';

const repo = resolve(import.meta.dirname, '../..');
const packagePath = join('plugins', 'dsh-sample');
const packageName = '@lynn123411/dsh-sample';
const toolName = 'target_tool';

const target = {
  name: toolName,
  description: 'Runs the requested task.',
  parameters: {
    type: 'object',
    properties: {
      task: { type: 'object', description: 'The task.', default: { description: 'Unrelated value' } },
      batch: {
        type: 'array', description: 'Tasks to group.',
        items: { type: 'object', properties: { description: { type: 'string', description: 'The batch label.' } } },
      },
    },
  },
  output: { schema: { type: 'object', properties: { done: { type: 'boolean', description: 'Whether it ran.' } } } },
};

function bundle({ compact = false, registerTarget = true } = {}) {
  const format = compact ? '' : '  ';
  const statements = [
    'const defineTool = (definition) => definition;',
    'export function apply(ctx) {',
    `ctx.tools.register(defineTool({name:"distractor",description:"Other tool",parameters:${compact ? '' : ' '}{type:"object",properties:{x:{type:"string"}}}}));`,
    ...(registerTarget ? [`ctx.tools.register(defineTool(${JSON.stringify(target, null, format)}));`] : []),
    '}',
    'export const unrelated = {description:"Unrelated export"};',
  ];
  return statements.join(compact ? '' : '\n');
}

function fixture(t) {
  const tmp = join(repo, 'tmp');
  mkdirSync(tmp, { recursive: true });
  const root = mkdtempSync(join(tmp, 'ledger-tools-'));
  t.after(() => rmSync(root, { recursive: true }));
  const put = (path, contents) => {
    const destination = join(root, path);
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, contents);
  };
  for (const path of ['scripts/check/assert-ledger.mjs', 'scripts/check/dsh-range.mjs', 'tools/lib/plugin-details.mjs', 'tools/lib/preset-copies.mjs', 'tools/lib/repo.mjs']) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    copyFileSync(join(repo, path), join(root, path));
  }
  mkdirSync(join(root, '.githooks'));
  mkdirSync(join(root, 'launcher'));
  put('AGENTS.md', 'fixture');
  put('README.md', `[fixture](./${packagePath})`);
  put('tools/lib/preset-copies.json', '{"copies":[]}');
  put(join(packagePath, 'cordis.patch.yml'), `- insert:\n    - id: dsh-sample\n      name: '${packageName}'\n`);
  put(join(packagePath, 'package.json'), JSON.stringify({
    name: packageName, type: 'module', main: 'lib/index.js', license: 'MIT',
    scripts: { check: 'node --version' },
    dsh: { bundle: { patch: './cordis.patch.yml' } },
    engines: { dsh: '^1.0.0' }, packageManager: 'pnpm@11.7.0', publishConfig: { access: 'public' },
  }));
  const document = (claim) => put(join(packagePath, 'README.md'), [
    `# ${packageName}`, '## 概述', '## 安装与开关', `dsh plugin --profile web add ${packageName}`,
    '## 配置', '## 实现', '## 模型体验', claim, '## 限制', '## 验证',
  ].join('\n'));
  const run = (...args) => {
    const env = { ...process.env, DSH_HOME: root, DSH_LAUNCHER_DIR: join(root, 'launcher') };
    delete env.DSH_INSTALL_DIR;
    return spawnSync(process.execPath, ['scripts/check/assert-ledger.mjs', '--quiet', '--dsh', '1.0.0', ...args], {
      cwd: root, encoding: 'utf8', env,
    });
  };
  return { document, putBundle: (contents) => put(join(packagePath, 'lib/index.js'), contents), run };
}

for (const compact of [false, true]) {
  test(`counts the named registration in a ${compact ? 'compact' : 'formatted'} bundle`, (t) => {
    const { document, putBundle, run } = fixture(t);
    putBundle(bundle({ compact }));
    document('`target_tool` 的工具面是三个字段、五条描述。');
    const good = run();
    assert.equal(good.status, 0, good.stderr);

    document('`target_tool` 的工具面是四个字段、五条描述。');
    const bad = run();
    assert.equal(bad.status, 1, bad.stderr);
    assert.match(bad.stderr, /README\.md:8/u);
    assert.match(bad.stderr, /target_tool.*3 个字段、5 条描述/u);
  });
}

test('points to claims whose tool cannot be loaded and skips loading at the source gate', (t) => {
  const { document, putBundle, run } = fixture(t);
  document('`target_tool` 的工具面是三个字段、五条描述。');
  const missing = run();
  assert.equal(missing.status, 1, missing.stderr);
  assert.match(missing.stderr, /README\.md:8/u);
  assert.match(missing.stderr, /target_tool.*lib\/index\.js/u);

  putBundle(bundle({ registerTarget: false }));
  const unregistered = run();
  assert.equal(unregistered.status, 1, unregistered.stderr);
  assert.match(unregistered.stderr, /target_tool.*未注册/u);

  putBundle('throw new Error("bundle was loaded");');
  const selected = run('--tool-packages', packagePath);
  assert.equal(selected.status, 1, selected.stderr);
  assert.match(selected.stderr, /target_tool.*bundle was loaded/us);
  const source = run('--source-only');
  assert.equal(source.status, 0, source.stderr);
  const unselected = run('--tool-packages', '');
  assert.equal(unselected.status, 0, unselected.stderr);
});

test('reports a numeric claim that omits the tool name', (t) => {
  const { document, putBundle, run } = fixture(t);
  document('工具面是三个字段、五条描述。');
  putBundle(bundle());
  const result = run();
  assert.equal(result.status, 1, result.stderr);
  assert.match(result.stderr, /README\.md:8/u);
  assert.match(result.stderr, /缺工具名/u);
});
