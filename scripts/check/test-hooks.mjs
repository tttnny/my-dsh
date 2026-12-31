import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';

const repo = resolve(import.meta.dirname, '../..');

function fixture(t, { withKernel = true, baselineExit = 0 } = {}) {
  const tmp = join(repo, 'tmp');
  mkdirSync(tmp, { recursive: true });
  const root = mkdtempSync(join(tmp, 'hooks-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const put = (path, text) => {
    const dest = join(root, path);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, text);
  };
  for (const path of ['scripts/check/hooks.mjs', 'tools/lib/repo.mjs']) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    copyFileSync(join(repo, path), join(root, path));
  }
  put('scripts/check/comments.mjs', 'export const checkComments = () => 0, commentError = String;\n');
  put('scripts/check/leaks.mjs', 'process.exit(0);\n');
  put('scripts/check/assert-ledger.mjs', 'process.exit(0);\n');
  put('tools/dsh-baseline.mjs', `process.exit(${baselineExit});\n`);
  put('AGENTS.md', '# hooks fixture\n');
  put('plugins/dsh-demo/package.json', JSON.stringify({ name: '@lynn123411/dsh-demo' }));
  const home = join(root, 'home');
  const launcher = join(home, 'launcher');
  if (withKernel) {
    mkdirSync(join(launcher, 'versions/0.4.0-rc.1/node_modules/@deepseek-ai/dsh'), { recursive: true });
    writeFileSync(join(launcher, 'versions/0.4.0-rc.1/node_modules/@deepseek-ai/dsh/package.json'),
      JSON.stringify({ name: '@deepseek-ai/dsh', version: '0.4.0-rc.1' }));
  }
  mkdirSync(join(home, '.dsh'), { recursive: true });
  const git = (...args) => spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  git('init', '-q');
  put('plugins/dsh-demo/src/index.ts', 'export const a = 1;\n');
  git('add', 'plugins/dsh-demo/src/index.ts');
  const run = (env = {}) => {
    const clean = { ...process.env, HOME: home, DSH_HOME: join(home, '.dsh'), DSH_LAUNCHER_DIR: launcher };
    delete clean.DSH_INSTALL_DIR;
    delete clean.DSH_KERNEL_VERSION;
    return spawnSync(process.execPath, ['--input-type=module', '-e',
      "import { checkStaged } from './scripts/check/hooks.mjs'; process.exitCode = checkStaged(process.cwd());"],
    { cwd: root, encoding: 'utf8', env: { ...clean, ...env } });
  };
  return { root, run };
}

test('有内核时 dsh-baseline 退出码 2（参数错误等）不被当作缺内核吞掉', (t) => {
  const { run } = fixture(t, { withKernel: true, baselineExit: 2 });
  const result = run();
  assert.equal(result.status, 1, result.stdout + result.stderr);
});

test('本机确实无内核时跳过基线检查并返回 0', (t) => {
  const { run } = fixture(t, { withKernel: false, baselineExit: 2 });
  const result = run();
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /无已安装内核/u);
});

test('SKIP_CHECK=1 显式跳过全部钩子检查', (t) => {
  const { run } = fixture(t, { withKernel: true, baselineExit: 2 });
  assert.equal(run({ SKIP_CHECK: '1' }).status, 0);
});
