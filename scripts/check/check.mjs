#!/usr/bin/env node
import { execFile, spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { delimiter, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { currentKernel, hasDependencies, listPackages, repoRoot } from '../../tools/lib/repo.mjs';
import { affectedPackages, existsCommit, githubCheck, selectPackages } from './check-scope.mjs';
import { checkComments, commentError, commentParserPackage } from './comments.mjs';
import { checkCommitMessage, checkStaged } from './hooks.mjs';

const root = repoRoot(import.meta.dirname);
const exec = promisify(execFile);
const maxBuffer = 64 * 1024 * 1024;

const USAGE = `用法：node scripts/check/check.mjs [选项]

选项：
  --install             先在各包执行 pnpm install --frozen-lockfile
  --require-kernel      要求可定位已安装 DSH 内核，缺失记失败（CI 默认开启）
  --no-require-kernel   覆盖 CI 默认，允许无内核跳过内核基线检查
  --ledger-only         只跑仓库级检查与台账，不跑包级 pnpm check
  --packages <列表>     只检查指定包（逗号分隔）
  --base <commit>       按相对该提交的变更包确定范围
  --json                输出 JSON 汇总（含 skippedCount）
  --pre-commit          运行 pre-commit 钩子检查
  --commit-msg <file>   运行 commit-msg 钩子检查`;

export function readOptions(argv, env = process.env) {
  const { values } = parseArgs({ args: argv, options: {
    json: { type: 'boolean' },
    'ledger-only': { type: 'boolean' },
    install: { type: 'boolean' },
    base: { type: 'string' },
    packages: { type: 'string' },
    'require-kernel': { type: 'boolean' },
    'no-require-kernel': { type: 'boolean' },
    help: { type: 'boolean', short: 'h' },
  } });
  const { base, packages: paths, 'ledger-only': ledgerOnly } = values;
  if (Number(base !== undefined) + Number(paths !== undefined) + Number(ledgerOnly === true) > 1) {
    throw new Error('--base、--packages 和 --ledger-only 只能选一个');
  }
  if (ledgerOnly && values.install) throw new Error('--ledger-only 无需 --install');
  if (values['require-kernel'] && values['no-require-kernel']) throw new Error('--require-kernel 与 --no-require-kernel 互斥');

  const github = argv.length === 0 ? githubCheck(root, env) : null;
  const packages = listPackages(root);
  const scopeBase = github?.scoped ? github.base : base;
  const selected = ledgerOnly ? []
    : paths !== undefined ? selectPackages(packages, paths.split(','))
    : scopeBase !== undefined ? affectedPackages(root, packages, scopeBase)
    : packages;
  const commentBase = github?.base ?? (base !== undefined && existsCommit(root, base) ? base : undefined);
  const comments = commentBase ? { base: commentBase }
    : base === undefined && paths === undefined && !ledgerOnly ? { workingTree: true }
    : undefined;
  const requireKernel = values['no-require-kernel'] === true ? false
    : values['require-kernel'] === true ? true
    : env.DSH_REQUIRE_KERNEL === '1' || env.GITHUB_ACTIONS === 'true' || env.CI === 'true';
  return {
    json: values.json ?? false,
    help: values.help ?? false,
    install: Boolean(github || values.install),
    requireKernel,
    comments,
    scoped: paths !== undefined || scopeBase !== undefined,
    packages,
    selected,
  };
}

function run(command, cwd, passthrough, env = process.env) {
  const result = spawnSync(command[0], command.slice(1), {
    cwd, env, encoding: 'utf8', maxBuffer,
    stdio: passthrough ? ['ignore', 'inherit', 'inherit'] : ['ignore', 'pipe', 'pipe'],
  });
  return {
    status: result.status ?? (result.error === undefined ? 1 : 2),
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    error: result.error?.message,
  };
}

export function resolveKernelAvailable(env = process.env) {
  const installDir = env.DSH_INSTALL_DIR;
  if (typeof installDir === 'string' && installDir.trim() !== '') {
    const pkgPath = join(installDir, 'package.json');
    if (existsSync(pkgPath)) {
      try {
        const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
        if (pkg.name === '@deepseek-ai/dsh') return { dir: installDir, version: pkg.version, pkg };
      } catch {
      }
    }
  }
  try {
    return currentKernel();
  } catch {
    return undefined;
  }
}

export function kernelGateResults(kernelInfo, requireKernel) {
  if (kernelInfo) return [];
  if (requireKernel) {
    return [{
      name: '（DSH 内核可用性）',
      command: 'resolveKernel()',
      status: 2,
      error: '当前模式要求目标 DSH 内核可用（设置 DSH_INSTALL_DIR 指向 @deepseek-ai/dsh 包目录），但未找到内核',
    }];
  }
  return [{
    name: '（DSH 内核基线）',
    command: 'tools/dsh-baseline.mjs --check',
    status: 0,
    skipped: '本机无已安装 DSH 内核（本地开发跳过；CI 请用 --require-kernel）',
  }];
}

export function selectArchiveTargets(packages, results) {
  const failedPkgRels = new Set(
    results.filter(r => r.status !== 0 && r.packageRel).map(r => r.packageRel),
  );
  const packable = packages.filter(entry => !failedPkgRels.has(entry.rel)).map(entry => entry.rel);
  return { packable, skipped: packable.length === 0 };
}

export function summarize(results, json, io = {}) {
  const log = io.log ?? console.log;
  const errorLog = io.error ?? console.error;
  const failed = results.filter(({ status }) => status !== 0);
  const skipped = results.filter(({ skipped: skip }) => Boolean(skip));
  const skippedCount = skipped.length;
  const blocked = failed.some(({ missingDependencies }) => missingDependencies);
  if (json) {
    log(JSON.stringify({
      ok: failed.length === 0,
      blocked,
      skippedCount,
      results: results.map(({ name, command, status, skipped: skip, error, packageRel }) => ({
        name,
        command,
        status,
        ...(skip === undefined ? {} : { skipped: skip }),
        ...(error === undefined ? {} : { error }),
        ...(packageRel === undefined ? {} : { packageRel }),
      })),
    }, null, 2));
  } else {
    log(`\ncheck: ${results.length - failed.length}/${results.length} 通过${blocked ? '；有包因为缺依赖没跑' : ''}；跳过 ${skippedCount} 项`);
    for (const item of skipped) {
      const reason = typeof item.skipped === 'string' ? item.skipped : '该项未提供跳过原因';
      log(`  跳过 ${item.name}：${reason}`);
    }
    for (const result of failed) errorLog(`  ${result.name}：${result.command} 退出码 ${result.status}${result.error === undefined ? '' : `（${result.error}）`}`);
  }
  return blocked ? 2 : failed.length === 0 ? 0 : 1;
}

export async function checkRepository({ json, install, comments, scoped, packages, selected, requireKernel = false, kernelResolver = resolveKernelAvailable }) {
  const results = [];
  const installArgs = ['install', '--frozen-lockfile'];
  let binDir;
  let packageEnv;
  let parserInstall;

  function pnpmEnvironment() {
    if (packageEnv) return packageEnv;
    const tmp = join(root, 'tmp');
    mkdirSync(tmp, { recursive: true });
    binDir ??= mkdtempSync(join(tmp, 'check-bin-'));
    const setup = run(['corepack', 'enable', '--install-directory', binDir], root, false);
    if (setup.status !== 0) throw new Error(`corepack enable 失败：${setup.error ?? setup.stderr.trim()}`);
    packageEnv = {
      ...process.env,
      PATH: [binDir, process.env.PATH].filter(Boolean).join(delimiter),
      COREPACK_ENABLE_DOWNLOAD_PROMPT: '0',
    };
    return packageEnv;
  }

  async function runPackage(entry, args) {
    if (!install) return run(['pnpm', ...args], entry.dir, !json);
    try {
      const output = await exec('pnpm', args, { cwd: entry.dir, env: pnpmEnvironment(), encoding: 'utf8', maxBuffer });
      return { status: 0, ...output };
    } catch ({ code, stdout, stderr, message }) {
      if (Number.isInteger(code)) return { status: code, stdout, stderr };
      return { status: 2, stdout, stderr, error: message };
    }
  }

  function prepareParser() {
    if (!install || parserInstall) return;
    const entry = packages.find(({ rel }) => rel === commentParserPackage);
    if (!entry) throw new Error(`找不到注释解析器所在的包：${commentParserPackage}`);
    parserInstall = run(['pnpm', ...installArgs], entry.dir, !json, pnpmEnvironment());
    results.push({ name: entry.rel, packageRel: entry.rel, command: 'pnpm install --frozen-lockfile', ...parserInstall });
    if (parserInstall.status !== 0) throw new Error(`注释解析器安装失败：${parserInstall.error ?? parserInstall.status}`);
  }

  async function checkPackage(entry) {
    const name = entry.rel;
    const checks = [];
    if (install && hasDependencies(entry.pkg)) {
      const alreadyInstalled = name === commentParserPackage && parserInstall;
      const result = alreadyInstalled || await runPackage(entry, installArgs);
      if (!alreadyInstalled) checks.push({ name, packageRel: name, command: 'pnpm install --frozen-lockfile', ...result });
      if (result.status !== 0) return checks;
    }
    if (typeof entry.pkg.scripts?.check !== 'string') {
      checks.push({ name, packageRel: name, command: '(没有 check 脚本)', status: 0, skipped: '包未声明 scripts.check' });
    } else if (hasDependencies(entry.pkg) && !existsSync(join(entry.dir, 'node_modules'))) {
      const worktreeHint = lstatSync(join(root, '.git'), { throwIfNoEntry: false })?.isFile()
        ? '（git 工作树请先运行 node tools/worktree-links.mjs）'
        : '';
      checks.push({ name, packageRel: name, command: 'pnpm check', status: 2, missingDependencies: true,
        error: `缺 node_modules：先在 ${name} 安装依赖${worktreeHint}` });
    } else {
      if (!json && !install) console.log(`\n=== ${name} → pnpm check`);
      checks.push({ name, packageRel: name, command: 'pnpm check', ...await runPackage(entry, ['check']) });
    }
    return checks;
  }

  function runCheck(name, script, options = [], args = []) {
    const path = `scripts/check/${script}`;
    const result = run([process.execPath, ...options, path, ...args], root, !json);
    results.push({ name, command: ['node', ...options, path, ...args].join(' '), ...result });
  }

  function runTool(name, file, args = []) {
    const result = run([process.execPath, file, ...args], root, !json);
    results.push({ name, command: ['node', file, ...args].join(' '), ...result });
  }

  try {
    if (!json && scoped) console.log(`check: 包级范围 ${selected.map(({ rel }) => rel).join('、') || '无'}`);
    if (!json) {
      const commentScope = comments?.workingTree ? '工作区相对 HEAD'
        : comments?.base ? `HEAD 相对 ${comments.base}` : '当前检查范围跳过';
      console.log(`check: 代码注释检查 · ${commentScope}`);
    }
    if (comments) {
      let check;
      try {
        check = { status: checkComments({ ...comments, prepareParser }) };
      } catch (error) {
        check = { status: 2, error: commentError(error) };
      }
      results.push({ name: '（代码注释）', command: 'comment ratchet', ...check });
      if (check.status !== 0) return summarize(results, json);
    }

    prepareParser();
    runCheck('（敏感信息与临时产物）', 'leaks.mjs');
    runCheck('（泄漏检查回归）', 'test-leaks.mjs', ['--test']);
    runCheck('（插件配置控件与共享组件）', 'config-controls.test.mjs', ['--test']);
    runCheck('（dsh-theme 配置页宽版布局）', 'config-layout.test.mjs', ['--test']);
    runCheck('（详情文档与配图）', 'assert-detail.mjs');
    runCheck('（详情配图门禁回归）', 'test-plugin-details.mjs', ['--test']);
    runCheck('（开发软链写入范围）', 'test-dev-link.mjs', ['--test']);
    runCheck('（工作树依赖软链）', 'test-worktree-links.mjs', ['--test']);
    runCheck('（工具帮助契约）', 'test-tool-help.mjs', ['--test']);
    runCheck('（代理文档）', 'agent-docs.mjs');
    runCheck('（代理文档回归）', 'test-agent-docs.mjs', ['--test']);
    runCheck('（Cordis 0.4.0 契约）', 'cordis-contract.mjs');
    runCheck('（Cordis 契约回归）', 'test-cordis-contract.mjs', ['--test']);
    runCheck('（宿主包面与清单契约）', 'host-package-contract.mjs');
    runCheck('（宿主包面契约回归）', 'test-host-package-contract.mjs', ['--test']);
    runCheck('（退役 API 与参数契约）', 'retired-api-contract.mjs');
    runCheck('（退役 API 契约回归）', 'test-retired-api-contract.mjs', ['--test']);
    runCheck('（Patch YAML 契约）', 'patch-contract.mjs');
    runCheck('（Patch YAML 契约回归）', 'test-patch-contract.mjs', ['--test']);
    runCheck('（Slot 与导航契约）', 'slot-contract.mjs');
    runCheck('（Slot 契约回归）', 'test-slot-contract.mjs', ['--test']);
    runCheck('（文档退役包引用）', 'retired-doc-refs.mjs');
    runCheck('（退役文档引用回归）', 'test-retired-doc-refs.mjs', ['--test']);
    runCheck('（git 钩子跳过口径回归）', 'test-hooks.mjs', ['--test']);
    runCheck('（检查编排器回归）', 'test-check-runner.mjs', ['--test']);
    runCheck('（DSH 源码发现）', 'test-dsh-source.mjs', ['--test']);
    runCheck('（环境诊断脱敏）', 'test-dsh-env.mjs', ['--test']);
    runCheck('（客户端清单解析）', 'test-client-bundles.mjs', ['--test']);
    runCheck('（检查范围）', 'test-check-scope.mjs', ['--test']);
    runCheck('（发布包验收回归）', 'test-verify-release.mjs', ['--test']);
    runCheck('（工具面台账回归）', 'test-ledger-tools.mjs', ['--test']);
    runCheck('（仓库台账不变量回归）', 'test-ledger-invariants.mjs', ['--test']);
    runCheck('（变异文件还原）', 'test-mutate.mjs', ['--test']);
    runCheck('（会话改动回顾）', 'test-session-changes.mjs', ['--test']);
    runCheck('（取证与代理工具）', 'test-agent-tools.mjs', ['--test']);
    runCheck('（缓存取证校验）', 'test-cache-check.mjs', ['--test']);
    runCheck('（内核发现与解析回归）', 'test-repo-kernels.mjs', ['--test']);
    runCheck('（内核基线政策回归）', 'test-dsh-baseline.mjs', ['--test']);
    runCheck('（内核差异比对回归）', 'test-kernel-diff.mjs', ['--test']);
    runCheck('（宿主契约快照回归）', 'test-host-snapshot.mjs', ['--test']);
    runCheck('（新插件脚手架回归）', 'test-new-plugin.mjs', ['--test']);

    let kernelInfo;
    try {
      kernelInfo = kernelResolver();
    } catch {
      kernelInfo = undefined;
    }
    const gate = kernelGateResults(kernelInfo, requireKernel);
    if (gate.length > 0) {
      results.push(...gate);
      if (gate.some(item => item.status !== 0)) return summarize(results, json);
      if (!json) console.log('check: 本机没有已安装的 DSH 内核，跳过内核基线检查（见末尾跳过汇总）');
    } else if (selected.length > 0) {
      const scope = scoped ? ['--only', selected.map(({ rel }) => rel).join(',')] : [];
      runTool('（DSH 内核基线）', 'tools/dsh-baseline.mjs', ['--check', ...(requireKernel ? ['--require-kernel'] : []), ...scope]);
    }

    const queue = selected.entries();
    const checked = new Array(selected.length);
    async function worker() {
      for (const [index, entry] of queue) {
        const checks = await checkPackage(entry);
        checked[index] = checks;
        if (json) continue;
        for (const { name, command, stdout, stderr, skipped } of checks) {
          if (install || skipped) console.log(`\n=== ${name} → ${command}`);
          if (stdout) process.stdout.write(stdout);
          if (stderr) process.stderr.write(stderr);
        }
      }
    }
    await Promise.all(Array.from({ length: install ? 2 : 1 }, worker));
    results.push(...checked.flat());

    if (selected.some(({ rel }) => rel === commentParserPackage)
        && existsSync(join(root, commentParserPackage, 'node_modules'))) {
      runCheck('（注释规则自检）', 'comments.test.mjs', ['--test']);
      runCheck('（组合与市场索引 YAML）', 'test-preset-yaml.mjs', ['--test']);
    }
    const packagePaths = selected.map(({ rel }) => rel).join(',');
    runCheck('（仓库台账）', 'assert-ledger.mjs', [], [
      ...(scoped ? ['--tool-packages', packagePaths] : []),
      ...(requireKernel ? ['--require-kernel'] : []),
    ]);
    if (!scoped || selected.length > 0) {
      const args = scoped ? ['--packages', packagePaths] : [];
      runCheck('（产物新鲜度）', 'assert-artifacts.mjs', [], args);
      if (selected.length > 0) {
        const { packable } = selectArchiveTargets(selected, results);
        if (packable.length > 0) {
          runCheck('（生产归档检查）', 'leaks.mjs', [], ['--pack', packable.join(',')]);
        } else {
          results.push({
            name: '（生产归档检查）',
            command: 'leaks.mjs --pack',
            status: 0,
            skipped: '选中包全部未通过包级检查，无可打包对象',
          });
        }
      }
    }
    return summarize(results, json);
  } finally {
    if (binDir) rmSync(binDir, { recursive: true, force: true });
  }
}

function isMain() {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMain()) {
  try {
    const args = process.argv.slice(2);
    if (args[0] === '--pre-commit' && args.length === 1) {
      process.exitCode = checkStaged(root);
    } else if (args[0] === '--commit-msg' && args.length === 2) {
      process.exitCode = checkCommitMessage(args[1]);
    } else {
      const options = readOptions(args);
      if (options.help) {
        console.log(USAGE);
      } else {
        process.exitCode = await checkRepository(options);
      }
    }
  } catch (error) {
    console.error(`check: ${error.message}`);
    process.exitCode = 2;
  }
}
