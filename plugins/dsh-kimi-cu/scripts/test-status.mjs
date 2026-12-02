/**
 * 检测核心自检：平台解析、安装计划、`doctor` 解析与状态缓存。
 *
 * 路径与权限输入使用替身，另用 Node 子进程覆盖 doctor 的退出状态。
 * 期望值来自官方 `INSTALL.md` 与实测输出，不是照抄实现。
 *
 * 跑法：node scripts/test-status.mjs
 */
import assert from 'node:assert/strict';

import {
  DOCS_URL,
  DOCS_URL_EN,
  MACOS_BINARY,
  MACOS_MCP_LAUNCHER,
  MACOS_INSTALL_COMMAND,
  WINDOWS_INSTALL_COMMAND,
} from '../src/shared/status.ts';
import { installPlan, resolveInstall } from '../src/server/resolve.ts';
import { parseDoctor, runDoctor } from '../src/server/doctor.ts';
import { createStatusDetector, parseMacosVersion } from '../src/server/status.ts';

let passed = 0;
let total = 0;
async function test(label, fn) {
  total += 1;
  try {
    await fn();
    passed += 1;
    console.log(`  ok   ${label}`);
  } catch (error) {
    console.error(`  FAIL ${label}: ${error.message}`);
    throw error;
  }
}

const MAC_DOCTOR_OK = [
  'kimi-cu doctor',
  '✅ Accessibility (AX)',
  '✅ Screen Recording',
  '✅ SkyLight post-to-pid',
  '✅ bg-input (window-location SPI)',
  '✅ signed keyboard',
  '',
].join('\n');

const MAC_DOCTOR_BAD = MAC_DOCTOR_OK.replace('✅ Screen Recording', '❌ Screen Recording');

const WIN_DOCTOR_OK = ['version=0.3.13', 'mcp=true', 'helper=embedded', ''].join('\n');
const WIN_DOCTOR_BAD = WIN_DOCTOR_OK.replace('mcp=true', 'mcp=false');

const LOCAL = 'C:\\Users\\t\\AppData\\Local';
const WIN_PRIMARY = `${LOCAL}\\Kimi Computer Use\\kimi-cu.exe`;
const WIN_LEGACY = `${LOCAL}\\KimiCU\\kimi-cu.exe`;

await test('macOS 安装计划：官方命令、权限步骤、文档地址', () => {
  const plan = installPlan('darwin');
  assert.equal(plan.command, MACOS_INSTALL_COMMAND);
  assert.match(plan.command, /setup_macos\.sh/);
  assert.deepEqual(plan.steps, ['install', 'grant-permissions', 'recheck']);
  assert.equal(plan.docsUrl, DOCS_URL);
  assert.equal(plan.docsUrlEn, DOCS_URL_EN);
});

await test('Windows 安装计划：官方 PowerShell 命令、无权限步骤', () => {
  const plan = installPlan('win32');
  assert.equal(plan.command, WINDOWS_INSTALL_COMMAND);
  assert.match(plan.command, /setup_windows\.ps1/);
  assert.deepEqual(plan.steps, ['install', 'recheck']);
});

await test('不支持的平台没有安装计划', () => {
  assert.equal(installPlan('other'), null);
});

await test('macOS：找到二进制和官方启动脚本时使用 CodeAct', () => {
  const resolved = resolveInstall({ platform: 'darwin', env: {}, exists: (path) => [MACOS_BINARY, MACOS_MCP_LAUNCHER].includes(path) });
  assert.equal(resolved.supported, true);
  assert.equal(resolved.installed, true);
  assert.equal(resolved.path, MACOS_BINARY);
  assert.deepEqual(resolved.mcp, { command: MACOS_MCP_LAUNCHER, args: ['mcp', '-s', 'user', '--surface', 'codeact'] });
  assert.deepEqual(resolved.notes, []);
});

await test('macOS：没找到二进制时未安装，也没有可启动的 MCP 命令', () => {
  const resolved = resolveInstall({ platform: 'darwin', env: {}, exists: () => false });
  assert.equal(resolved.installed, false);
  assert.equal(resolved.path, null);
  assert.equal(resolved.mcp, null);
});

await test('macOS：启动脚本缺失时报告未就绪，不回退旧入口', () => {
  const resolved = resolveInstall({ platform: 'darwin', env: {}, exists: (path) => path === MACOS_BINARY });
  assert.equal(resolved.installed, true);
  assert.deepEqual(resolved.notes, ['mcp-command-missing']);
  assert.equal(resolved.mcp, null);
});

await test('Windows：新安装目录用同一个文件做诊断和启动 MCP', () => {
  const resolved = resolveInstall({
    platform: 'win32',
    env: { LOCALAPPDATA: LOCAL },
    exists: (path) => path === WIN_PRIMARY,
  });
  assert.equal(resolved.installed, true);
  assert.equal(resolved.path, WIN_PRIMARY);
  assert.deepEqual(resolved.mcp, { command: WIN_PRIMARY, args: ['mcp'] });
  assert.deepEqual(resolved.notes, []);
});

await test('Windows：KIMI_CU_WINDOWS_EXE 覆盖默认路径', () => {
  const custom = 'D:\\tools\\kimi-cu.exe';
  const resolved = resolveInstall({
    platform: 'win32',
    env: { LOCALAPPDATA: LOCAL, KIMI_CU_WINDOWS_EXE: custom },
    exists: (path) => path === custom,
  });
  assert.equal(resolved.path, custom);
  assert.equal(resolved.mcp.command, custom);
});

await test('Windows：只有旧目录时标记 legacy-install 与 mcp-command-missing，并给出升级步骤', () => {
  const resolved = resolveInstall({
    platform: 'win32',
    env: { LOCALAPPDATA: LOCAL },
    exists: (path) => path === WIN_LEGACY,
  });
  assert.equal(resolved.installed, true);
  assert.equal(resolved.path, WIN_LEGACY);
  assert.deepEqual(resolved.notes, ['legacy-install', 'mcp-command-missing']);
  assert.equal(resolved.mcp, null);
  assert.deepEqual(resolved.install.steps, ['upgrade', 'recheck']);
});

await test('Windows：两个目录都没有时 installed 为假', () => {
  const resolved = resolveInstall({ platform: 'win32', env: { LOCALAPPDATA: LOCAL }, exists: () => false });
  assert.equal(resolved.installed, false);
  assert.equal(resolved.path, null);
  assert.deepEqual(resolved.notes, []);
});

await test('Windows：覆盖路径无效仍能发现默认安装，但阻止 MCP 启动', () => {
  const missing = 'D:\\missing.exe';
  const resolved = resolveInstall({
    platform: 'win32',
    env: { LOCALAPPDATA: LOCAL, KIMI_CU_WINDOWS_EXE: missing },
    exists: (path) => path === WIN_PRIMARY,
  });
  assert.equal(resolved.installed, true);
  assert.equal(resolved.path, WIN_PRIMARY);
  assert.deepEqual(resolved.notes, ['override-missing']);
  assert.equal(resolved.mcp, null);
});

await test('Windows：LOCALAPPDATA 缺失时不尝试当前盘根目录', () => {
  const probed = [];
  const resolved = resolveInstall({ platform: 'win32', env: {}, exists: (path) => { probed.push(path); return true; } });
  assert.equal(resolved.installed, false);
  assert.equal(resolved.mcp, null);
  assert.deepEqual(resolved.notes, ['localappdata-missing']);
  assert.deepEqual(probed, []);
  const custom = 'D:\\tools\\kimi-cu.exe';
  assert.equal(resolveInstall({ platform: 'win32', env: { KIMI_CU_WINDOWS_EXE: custom }, exists: () => true }).mcp.command, custom);
});

await test('不支持的平台：supported 为假，没有 MCP 命令与安装计划', () => {
  const resolved = resolveInstall({ platform: 'linux', env: {}, exists: () => true });
  assert.equal(resolved.supported, false);
  assert.equal(resolved.installed, false);
  assert.equal(resolved.mcp, null);
  assert.equal(resolved.install, null);
});

await test('macOS doctor：五项全绿时 ok 为真，id 映射对得上', () => {
  const parsed = parseDoctor('darwin', MAC_DOCTOR_OK);
  assert.equal(parsed.ok, true);
  assert.deepEqual(parsed.checks.map((check) => check.id), [
    'accessibility',
    'screen-recording',
    'skylight',
    'bg-input',
    'signed-keyboard',
  ]);
  assert.equal(parsed.version, null);
});

await test('macOS doctor：以服务权限为准，忽略调用进程的权限', () => {
  const raw = [
    'Service (authoritative — the launchd Service performs the actions):',
    '✅ Accessibility (AX)', '✅ Screen Recording', '✅ Runtime control channel: listening',
    'This process (diagnostic only — a terminal’s TCC grants differ from the Service’s):',
    '❌ Screen Recording',
  ].join('\n');
  const report = parseDoctor('darwin', raw);
  assert.equal(report.ok, true);
  assert.deepEqual(report.checks.map(({ id }) => id), ['accessibility', 'screen-recording', 'runtime-control']);
  assert.deepEqual(report.diagnosticChecks.map(({ id, ok }) => ({ id, ok })), [{ id: 'screen-recording', ok: false }]);
  const failed = parseDoctor('darwin', raw.replace('✅ Accessibility (AX)', '❌ Accessibility (AX)'));
  assert.equal(failed.ok, false);
});

await test('macOS doctor：服务段缺关键项时结论未知，调用进程权限不补位', () => {
  const raw = [
    'Service (authoritative):', '✅ Runtime control channel: listening',
    'This process (diagnostic only):', '✅ Accessibility (AX)', '✅ Screen Recording',
  ].join('\n');
  const report = parseDoctor('darwin', raw);
  assert.equal(report.outcome, 'unknown');
  assert.equal(report.ok, false);
  assert.deepEqual(report.checks.filter(({ ok }) => ok === null).map(({ id }) => id), ['accessibility', 'screen-recording']);
  assert.equal(report.diagnosticChecks.length, 2);
});

await test('macOS doctor：有一项失败时 ok 为假', () => {
  const parsed = parseDoctor('darwin', MAC_DOCTOR_BAD);
  assert.equal(parsed.ok, false);
  assert.equal(parsed.checks.find((check) => check.id === 'screen-recording').ok, false);
});

await test('Windows doctor：mcp=true 时 ok 为真，版本从输出里读', () => {
  const parsed = parseDoctor('win32', WIN_DOCTOR_OK);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.version, '0.3.13');
  assert.deepEqual(parsed.checks, [{ id: 'mcp', label: 'MCP', ok: true }]);
});

await test('Windows doctor：mcp=false 时 ok 为假', () => {
  const parsed = parseDoctor('win32', WIN_DOCTOR_BAD);
  assert.equal(parsed.outcome, 'failed');
  assert.equal(parsed.ok, false);
  assert.equal(parsed.version, '0.3.13');
});

await test('Windows doctor：MCP 字段缺失或冲突时结论未知', () => {
  for (const raw of ['version=0.3.13', 'mcp=true\nmcp=false']) {
    const report = parseDoctor('win32', raw);
    assert.equal(report.outcome, 'unknown');
    assert.equal(report.checks[0].ok, null);
  }
});

await test('doctor：进程非零退出时，全绿输出不能通过，明确失败仍可报告', async () => {
  const previousOptions = process.env.NODE_OPTIONS;
  try {
    for (const [value, expected] of [['true', 'unknown'], ['false', 'failed']]) {
      const child = `console.log(${JSON.stringify('mcp=' + value)}); process.exit(1);`;
      process.env.NODE_OPTIONS = '--import=data:text/javascript,' + encodeURIComponent(child);
      const report = await runDoctor('win32', process.execPath);
      assert.equal(report.outcome, expected);
      assert.equal(report.ok, false);
      assert.equal(report.ran, true);
      assert.match(report.error, /Command failed/);
    }
  } finally {
    if (previousOptions === undefined) delete process.env.NODE_OPTIONS;
    else process.env.NODE_OPTIONS = previousOptions;
  }
});

await test('Info.plist 里能读出 CFBundleShortVersionString', () => {
  const plist = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<plist version="1.0"><dict>',
    '  <key>CFBundleShortVersionString</key>',
    '  <string>0.6.8</string>',
    '</dict></plist>',
  ].join('\n');
  assert.equal(parseMacosVersion(plist), '0.6.8');
  assert.equal(parseMacosVersion('not a plist'), null);
});

/** 一个可推进的时钟与可计数的 doctor。 */
function detectorHarness(overrides = {}) {
  let clock = 1_000;
  let doctorCalls = 0;
  const deps = {
    platform: 'darwin',
    env: {},
    exists: () => true,
    readVersion: () => '0.6.8',
    runDoctor: async () => {
      doctorCalls += 1;
      return { ran: true, ok: true, outcome: 'passed', checks: [], diagnosticChecks: [], version: null, raw: '' };
    },
    now: () => clock,
    ttlMs: 10_000,
    ...overrides,
  };
  const detect = createStatusDetector(deps);
  return {
    detect,
    advance: (ms) => { clock += ms; },
    calls: () => doctorCalls,
  };
}

await test('检测结果在 TTL 内复用，过期后重跑', async () => {
  const harness = detectorHarness();
  const first = await harness.detect();
  assert.equal(first.version, '0.6.8');
  assert.equal(harness.calls(), 1);
  await harness.detect();
  assert.equal(harness.calls(), 1, 'TTL 内不该重跑');
  harness.advance(20_000);
  await harness.detect();
  assert.equal(harness.calls(), 2, '过期后应当重跑');
});

await test('refresh 绕过缓存', async () => {
  const harness = detectorHarness();
  await harness.detect();
  await harness.detect(true);
  assert.equal(harness.calls(), 2);
});

await test('并发调用共用一次探测', async () => {
  const harness = detectorHarness();
  await Promise.all([harness.detect(true), harness.detect(true), harness.detect(true)]);
  assert.equal(harness.calls(), 1);
});

await test('升级后验收等待并跳过升级前开始的探测', async () => {
  const oldDoctor = Promise.withResolvers();
  const freshDoctor = { ran: true, ok: true, outcome: 'passed', checks: [], diagnosticChecks: [], version: null, raw: '' };
  let version = '0.7.5';
  let calls = 0;
  const { detect } = detectorHarness({
    readVersion: () => version,
    runDoctor: async () => ++calls === 1 ? oldDoctor.promise : freshDoctor,
  });
  const before = detect(true);
  version = '0.7.6';
  const after = detect('after-upgrade');
  assert.equal(calls, 1, '避免同时运行两个 doctor');
  oldDoctor.resolve(freshDoctor);
  assert.equal((await before).version, '0.7.5');
  assert.equal((await after).version, '0.7.6');
  assert.equal((await detect()).version, '0.7.6');
  assert.equal(calls, 2);
});

await test('doctor 失败时状态仍保留 installed，错误写进 doctor.error', async () => {
  const harness = detectorHarness({
    runDoctor: async () => ({ ran: true, ok: false, outcome: 'unknown', checks: [], diagnosticChecks: [], version: null, raw: '', error: 'timeout' }),
  });
  const status = await harness.detect();
  assert.equal(status.installed, true);
  assert.equal(status.doctor.ok, false);
  assert.equal(status.doctor.outcome, 'unknown');
  assert.equal(status.doctor.error, 'timeout');
});

await test('版本读不出来时回退到 doctor 输出里的版本', async () => {
  const harness = detectorHarness({
    readVersion: () => null,
    runDoctor: async () => ({ ran: true, ok: true, outcome: 'passed', checks: [], diagnosticChecks: [], version: '0.3.13', raw: '' }),
  });
  const status = await harness.detect();
  assert.equal(status.version, '0.3.13');
});

await test('不支持的平台不跑 doctor', async () => {
  const harness = detectorHarness({ platform: 'linux', exists: () => true });
  const status = await harness.detect();
  assert.equal(status.supported, false);
  assert.equal(harness.calls(), 0);
});

await test('exists 抛错时探测器不 reject，返回 detection-failed 状态', async () => {
  const detect = createStatusDetector({
    platform: 'darwin',
    env: {},
    exists: () => { throw new Error('boom'); },
    readVersion: () => null,
    runDoctor: async () => { throw new Error('should not run'); },
    now: () => 1,
  });
  const status = await detect();
  assert.equal(status.installed, false);
  assert.deepEqual(status.notes, ['detection-failed']);
  assert.equal(status.doctor.outcome, 'unknown');
  assert.match(status.doctor.error, /boom/);
});

console.log(`\ntest-status: ${passed}/${total} 条断言通过`);
