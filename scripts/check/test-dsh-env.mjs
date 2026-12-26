import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { resolveStartedAt } from '../../tools/lib/repo.mjs';

const root = join(import.meta.dirname, '../..');

function git(cwd, ...args) {
  const result = spawnSync('git', ['-c', 'user.name=env-test', '-c', 'user.email=env-test@example.invalid', ...args], {
    cwd, encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return result.stdout.trim();
}

test('环境诊断只显示 HTTP origin，错误输出不带启动凭据', () => {
  const temp = join(root, 'tmp');
  mkdirSync(temp, { recursive: true });
  const fixture = mkdtempSync(join(temp, 'dsh-env-test-'));
  try {
    const launcher = join(fixture, 'launcher');
    const kernel = join(launcher, 'versions/1.2.3/node_modules/@deepseek-ai/dsh');
    mkdirSync(kernel, { recursive: true });
    writeFileSync(join(kernel, 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh', version: '1.2.3' }));
    const source = join(fixture, 'source');
    mkdirSync(source, { recursive: true });
    git(source, 'init', '-q');
    const origin = 'https://127.0.0.1:3088';
    const secrets = ['fixture-user', 'fixture-password', 'fixture-query', 'fixture-fragment', 'fixture-malformed', 'fixture-non-http', 'fixture-path'];
    writeFileSync(join(launcher, 'running.json'), JSON.stringify({
      valid: { profile: 'web', url: 'https://fixture-user:fixture-password@127.0.0.1:3088/fixture-path?token=fixture-query#fixture-fragment' },
      malformed: { profile: 'web', url: 'not a URL?token=fixture-malformed' },
      nonHttp: { profile: 'web', url: 'file:///fixture-non-http' },
    }));

    function run(...args) {
      const env = { ...process.env, DSH_LAUNCHER_DIR: launcher, DSH_HOME: join(fixture, 'home'), DSH_PROFILE: 'web', DSH_KERNEL_VERSION: '1.2.3', DSH_SOURCE: source };
      delete env.DSH_INSTALL_DIR;
      const result = spawnSync(process.execPath, [join(root, 'tools/dsh-env.mjs'), ...args], {
        cwd: root, env, encoding: 'utf8',
      });
      assert.ifError(result.error);
      for (const channel of ['stdout', 'stderr']) {
        assert.ok(secrets.every((secret) => !result[channel].includes(secret)), `诊断凭据出现在 ${channel}`);
      }
      return result;
    }

    const text = run();
    assert.equal(text.status, 0, text.stderr);
    assert.ok(text.stdout.includes(origin), '普通输出包含 origin');
    assert.equal(text.stdout.match(/没有 HTTP 地址/g)?.length, 2);

    const json = run('--json');
    assert.equal(json.status, 0, json.stderr);
    const report = JSON.parse(json.stdout);
    assert.deepEqual(report.running.map((instance) => instance.url), [origin, null, null]);
    assert.ok(existsSync(report.kernelPkg), 'kernelPkg 在 launcher 布局下真实存在');
    assert.ok(report.running.every((instance) => instance.stale.length === 0), '无可靠启动时间不判 stale');

    const error = run('--dsh', '9.9.9');
    assert.equal(error.status, 1);
    assert.match(error.stderr, /内核 9.9.9 没有安装/);
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
});

test('源码 checkout 区分落后/分叉并检出文件级新增指南', (t) => {
  const tmp = join(root, 'tmp');
  mkdirSync(tmp, { recursive: true });
  const fixture = mkdtempSync(join(tmp, 'dsh-env-git-'));
  t.after(() => rmSync(fixture, { recursive: true, force: true }));

  const source = join(fixture, 'source');
  mkdirSync(source, { recursive: true });
  git(source, 'init', '-q');
  writeFileSync(join(source, 'a.txt'), '1');
  git(source, 'add', '-A');
  git(source, 'commit', '-qm', 'c1');
  writeFileSync(join(source, 'a.txt'), '2');
  git(source, 'add', '-A');
  git(source, 'commit', '-qm', 'c2');
  writeFileSync(join(source, 'a.txt'), '3');
  git(source, 'add', '-A');
  git(source, 'commit', '-qm', 'c3');
  git(source, 'tag', 'dsh-v1.2.3');
  git(source, 'checkout', '-q', '-B', 'behind-tag', 'dsh-v1.2.3~2');

  const kernelDir = join(fixture, 'kernel');
  mkdirSync(kernelDir, { recursive: true });
  writeFileSync(join(kernelDir, 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh', version: '1.2.3' }));
  const emptyLauncher = join(fixture, 'empty-launcher');
  mkdirSync(emptyLauncher, { recursive: true });

  function run(...args) {
    const env = {
      ...process.env,
      DSH_INSTALL_DIR: kernelDir,
      DSH_SOURCE: source,
      DSH_LAUNCHER_DIR: emptyLauncher,
      DSH_HOME: join(fixture, 'home'),
    };
    delete env.DSH_KERNEL_VERSION;
    return spawnSync(process.execPath, [join(root, 'tools/dsh-env.mjs'), ...args], {
      cwd: root, env, encoding: 'utf8',
    });
  }

  const behindJson = run('--json');
  assert.equal(behindJson.status, 0, behindJson.stderr);
  const behind = JSON.parse(behindJson.stdout);
  assert.equal(behind.sourceAhead, 0);
  assert.equal(behind.sourceBehind, 2);
  assert.equal(behind.sourceDiverged, false);
  assert.ok(existsSync(behind.kernelPkg));

  const behindText = run();
  assert.equal(behindText.status, 0, behindText.stderr);
  assert.match(behindText.stdout, /落后于 dsh-v1\.2\.3 共 2 个提交/);
  assert.doesNotMatch(behindText.stdout, /与 dsh-v.* 对齐/);

  git(source, 'checkout', '-q', '-B', 'work', 'dsh-v1.2.3');
  mkdirSync(join(source, 'docs/upgrade-guide/v0.3.0-rc.2/new-break'), { recursive: true });
  writeFileSync(join(source, 'docs/upgrade-guide/v0.3.0-rc.2/new-break/guide.md'), 'guide\n');
  git(source, 'add', '-A');
  git(source, 'commit', '-qm', 'add late guide');

  const guideJson = JSON.parse(run('--json').stdout);
  assert.equal(guideJson.sourceAhead, 1);
  assert.equal(guideJson.sourceBehind, 0);
  assert.ok(guideJson.sourceGuideAddedFiles.includes('docs/upgrade-guide/v0.3.0-rc.2/new-break/guide.md'));

  const guideText = run();
  assert.match(guideText.stdout, /upgrading\.md rule 5/);
  assert.match(guideText.stdout, /对照目标代码核实是否已生效/);
});

test('实例启动时间只取 pid 的 ps lstart 或显式 startedAt，绝不回退日志 birthtime', () => {
  assert.equal(resolveStartedAt({}), undefined);
  assert.equal(resolveStartedAt({ pid: 1234 }, { isAlive: () => false }), undefined);
  const expected = Date.parse('Fri Dec 26 12:00:00 2026');
  const got = resolveStartedAt({ pid: '1234' }, {
    isAlive: () => true,
    runCommand: () => ({ status: 0, stdout: 'Fri Dec 26 12:00:00 2026\n' }),
  });
  assert.equal(got, expected);
  assert.equal(resolveStartedAt({ startedAt: '2026-12-26T00:00:00Z' }), Date.parse('2026-12-26T00:00:00Z'));
});
