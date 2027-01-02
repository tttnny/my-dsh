import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { describe, test } from 'node:test';

const repo = resolve(import.meta.dirname, '../..');

const tools = [
  { file: 'tools/new-plugin.mjs', flags: ['--title', '--tool', '--host-only', '--config-ui', '--out', '--link'] },
  { file: 'tools/worktree-links.mjs', flags: ['--dry-run', '--json'] },
  { file: 'tools/session-changes.mjs', flags: ['--json', '--stats', '--since'] },
  { file: 'tools/cache-evidence.mjs', flags: ['--single-session', '--check'] },
  { file: 'tools/publish-plan.mjs', flags: ['--packages', '--dry-run', '--json'] },
  { file: 'tools/market-index.mjs', flags: ['--out', '--url', '--registry', '--expected', '--json'] },
  { file: 'tools/release-packages.mjs', flags: ['pack', 'publish'] },
  { file: 'tools/verify-release.mjs', flags: ['--dsh', '--dsh-bin', '--registry'] },
  { file: 'tools/kernel-diff.mjs', flags: ['--from-source', '--declared', '--presets', '--only'] },
  { file: 'tools/dsh-env.mjs', flags: ['--dsh', '--json'] },
  { file: 'tools/dev-link.mjs', flags: ['--write', '--package', '--profile', '--all-profiles', '--home'] },
  { file: 'tools/dsh-baseline.mjs', flags: ['--check', '--write', '--bump', '--only', '--strict-all'] },
  { file: 'tools/export-host-snapshot.mjs', flags: ['--from-source', '--tag', '--from-tag', '--dsh', '--write', '--check'] },
  { file: 'scripts/check/leaks.mjs', flags: ['--staged', '--archive', '--pack'] },
];

function sandbox(t) {
  const tmp = join(repo, 'tmp');
  mkdirSync(tmp, { recursive: true });
  const dir = mkdtempSync(join(tmp, 'tool-help-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return {
    dir,
    env: {
      ...process.env,
      HOME: join(dir, 'home'),
      DSH_HOME: join(dir, 'dsh'),
      DSH_LAUNCHER_DIR: join(dir, 'launcher'),
      DSH_PROFILE: 'web',
      DSH_SOURCE: join(dir, 'source'),
    },
  };
}

function run(env, file, args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [file, ...args], { cwd: repo, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (error) => resolve({ status: 2, stdout, stderr: stderr + error.message }));
    child.on('close', (code) => resolve({ status: code ?? 1, stdout, stderr }));
  });
}

describe('test-tool-help', { concurrency: true }, () => {
  test('每个工具都能用 --help 或 -h 打印用法并以 0 退出', async (t) => {
    const { dir, env } = sandbox(t);
    const results = await Promise.all(tools.flatMap(({ file, flags }) => ['--help', '-h'].map(async (arg) => ({
      file, flags, arg, result: await run(env, file, [arg]),
    }))));
    for (const { file, flags, arg, result } of results) {
      assert.equal(result.status, 0, `${file} ${arg} 退出码 ${result.status}\n${result.stdout}${result.stderr}`);
      assert.ok(result.stdout.includes(basename(file)), `${file} 的用法里没有命令名：\n${result.stdout}`);
      assert.ok(result.stdout.includes('--help'), `${file} 的用法里没有 --help`);
      for (const flag of flags) {
        assert.ok(result.stdout.includes(flag), `${file} 的用法里没有 ${flag}：\n${result.stdout}`);
      }
    }
    assert.deepEqual(readdirSync(dir), [], '拿用法不该产生文件；有工具在打印帮助前做了别的事');
  });

  test('未知参数以非零退出，错误里指出那个参数', async (t) => {
    const { env } = sandbox(t);
    const results = await Promise.all(tools.map(async ({ file }) => ({
      file, result: await run(env, file, ['--not-a-real-option']),
    })));
    for (const { file, result } of results) {
      assert.notEqual(result.status, 0, `${file} 对未知参数返回了 ${result.status}\n${result.stdout}`);
      assert.match(result.stderr, /--not-a-real-option/, `${file} 的错误没提未知参数：\n${result.stderr}`);
    }
  });
});
