#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { availableParallelism, cpus } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { currentKernel, hasDependencies, listPackages, repoRoot } from '../../tools/lib/repo.mjs';
import { affectedPackages, existsCommit, githubCheck, selectPackages } from './check-scope.mjs';
import { checkComments, commentError, commentParserPackage } from './comments.mjs';
import { checkCommitMessage, checkStaged } from './hooks.mjs';

const root = repoRoot(import.meta.dirname);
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

  const explicitScope = base !== undefined || paths !== undefined || ledgerOnly === true;
  const github = explicitScope ? null : githubCheck(root, env);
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

function runAsync(command, cwd, env = process.env) {
  return new Promise((resolve) => {
    const child = spawn(command[0], command.slice(1), {
      cwd, env, stdio: ['ignore', 'pipe', 'pipe'],
    });
    const stdout = [];
    const stderr = [];
    child.stdout.on('data', (chunk) => stdout.push(chunk));
    child.stderr.on('data', (chunk) => stderr.push(chunk));
    child.on('error', (error) => {
      resolve({ status: 2, stdout: Buffer.concat(stdout).toString('utf8'), stderr: Buffer.concat(stderr).toString('utf8'), error: error.message });
    });
    child.on('close', (code, signal) => {
      resolve({
        status: code ?? 1,
        stdout: Buffer.concat(stdout).toString('utf8'),
        stderr: Buffer.concat(stderr).toString('utf8'),
      });
    });
  });
}

function parallelism() {
  return Math.max(1, availableParallelism?.() ?? cpus().length);
}

async function runPool(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  const width = Math.max(1, Math.min(limit, items.length));
  await Promise.all(Array.from({ length: width }, async () => {
    for (;;) {
      const index = next;
      next += 1;
      if (index >= items.length) return;
      results[index] = await worker(items[index], index);
    }
  }));
  return results;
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
  const workers = parallelism();
  const packageLimit = Math.min(Math.max(1, selected.length), workers);
  const taskConcurrency = Math.max(1, Math.floor(workers / Math.max(1, packageLimit * 2)));
  let binDir;
  let packageEnv;
  let parserInstall;

  const emit = (result) => {
    if (json) return;
    if (result.stdout) process.stdout.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
  };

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

  async function runPackage(entry, args, extraEnv = {}) {
    return runAsync(['pnpm', ...args], entry.dir, { ...(install ? pnpmEnvironment() : process.env), ...extraEnv });
  }

  function prepareParser() {
    if (!install) return;
    if (parserInstall === undefined) {
      const entry = packages.find(({ rel }) => rel === commentParserPackage);
      if (!entry) throw new Error(`找不到注释解析器所在的包：${commentParserPackage}`);
      parserInstall = run(['pnpm', ...installArgs], entry.dir, !json, pnpmEnvironment());
      results.push({ name: entry.rel, packageRel: entry.rel, command: 'pnpm install --frozen-lockfile', ...parserInstall });
    }
    if (parserInstall.status !== 0) throw new Error(`注释解析器安装失败：${parserInstall.error ?? parserInstall.status}`);
  }

  function directCheckArgs(entry) {
    const script = entry.pkg.scripts?.check;
    if (typeof script !== 'string') return undefined;
    const match = /^node\s+\.\.\/\.\.\/tools\/package-check\.mjs(?:\s+(.*))?$/u.exec(script.trim());
    if (!match) return undefined;
    return ['../../tools/package-check.mjs', ...(match[1] ? match[1].split(/\s+/u) : [])];
  }

  async function checkPackage(entry) {
    const name = entry.rel;
    const checks = [];
    if (typeof entry.pkg.scripts?.check !== 'string') {
      checks.push({ name, packageRel: name, command: '(没有 check 脚本)', status: 0, skipped: '包未声明 scripts.check' });
    } else if (hasDependencies(entry.pkg) && !existsSync(join(entry.dir, 'node_modules'))) {
      const worktreeHint = lstatSync(join(root, '.git'), { throwIfNoEntry: false })?.isFile()
        ? '（git 工作树请先运行 node tools/worktree-links.mjs）'
        : '';
      checks.push({ name, packageRel: name, command: 'pnpm check', status: 2, missingDependencies: true,
        error: `缺 node_modules：先在 ${name} 安装依赖${worktreeHint}` });
    } else {
      const direct = directCheckArgs(entry);
      const env = { ...(install ? pnpmEnvironment() : process.env), DSH_TASK_CONCURRENCY: String(taskConcurrency) };
      const result = direct
        ? await runAsync([process.execPath, ...direct], entry.dir, env)
        : await runPackage(entry, ['check'], { DSH_TASK_CONCURRENCY: String(taskConcurrency) });
      checks.push({ name, packageRel: name, command: 'pnpm check', ...result });
    }
    return checks;
  }

  async function executeRepoTask(task) {
    const args = task.tool
      ? [task.file, ...(task.args ?? [])]
      : [...(task.options ?? []), `scripts/check/${task.script}`, ...(task.args ?? [])];
    const result = await runAsync([process.execPath, ...args], root);
    return { name: task.name, command: ['node', ...args].join(' '), ...result };
  }

  try {
    if (!json && scoped) console.log(`check: 包级范围 ${selected.map(({ rel }) => rel).join('、') || '无'}`);
    if (!json) {
      const commentScope = comments?.workingTree ? '工作区相对 HEAD'
        : comments?.base ? `HEAD 相对 ${comments.base}` : '当前检查范围跳过';
      console.log(`check: 代码注释检查 · ${commentScope}`);
    }
    let installOutcomes = [];
    if (install) {
      const parserEntry = packages.find(({ rel }) => rel === commentParserPackage);
      if (!parserEntry) throw new Error(`找不到注释解析器所在的包：${commentParserPackage}`);
      const targets = [];
      const seen = new Set();
      for (const entry of [...selected.filter(entry => hasDependencies(entry.pkg)), parserEntry]) {
        if (seen.has(entry.rel)) continue;
        seen.add(entry.rel);
        targets.push(entry);
      }
      installOutcomes = await runPool(targets, Math.min(workers, 8), async (entry) => {
        const result = await runPackage(entry, installArgs);
        return {
          entry,
          result: { name: entry.rel, packageRel: entry.rel, command: 'pnpm install --frozen-lockfile', ...result },
        };
      });
      parserInstall = installOutcomes.find(({ entry }) => entry.rel === commentParserPackage)?.result;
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

    const installFailed = new Set();
    for (const { entry, result } of installOutcomes) {
      results.push(result);
      if (!json) console.log(`\n=== ${entry.rel} → pnpm install --frozen-lockfile`);
      emit(result);
      if (result.status !== 0) installFailed.add(entry.rel);
    }

    let kernelInfo;
    try {
      kernelInfo = kernelResolver();
    } catch {
      kernelInfo = undefined;
    }
    const gate = kernelGateResults(kernelInfo, requireKernel);
    if (gate.some(item => item.status !== 0)) {
      results.push(...gate);
      return summarize(results, json);
    }
    if (gate.length > 0) {
      results.push(...gate);
      if (!json) console.log('check: 本机没有已安装的 DSH 内核，跳过内核基线检查（见末尾跳过汇总）');
    }

    prepareParser();

    const repoTasks = [
      { name: '（仓库台账不变量回归）', script: 'test-ledger-invariants.mjs' },
      { name: '（详情配图门禁回归）', script: 'test-plugin-details.mjs' },
      { name: '（工具帮助契约）', script: 'test-tool-help.mjs' },
      { name: '（宿主契约快照回归）', script: 'test-host-snapshot.mjs' },
      { name: '（发布包验收回归）', script: 'test-verify-release.mjs' },
      { name: '（工作树依赖软链）', script: 'test-worktree-links.mjs' },
      { name: '（变异文件还原）', script: 'test-mutate.mjs' },
      { name: '（工具面台账回归）', script: 'test-ledger-tools.mjs' },
      { name: '（git 钩子跳过口径回归）', script: 'test-hooks.mjs' },
      { name: '（缓存取证校验）', script: 'test-cache-check.mjs' },
      { name: '（插件配置控件与共享组件）', script: 'config-controls.test.mjs' },
      { name: '（环境诊断脱敏）', script: 'test-dsh-env.mjs' },
      { name: '（会话改动回顾）', script: 'test-session-changes.mjs' },
      { name: '（内核基线政策回归）', script: 'test-dsh-baseline.mjs' },
      { name: '（DSH 源码发现）', script: 'test-dsh-source.mjs' },
      { name: '（内核差异比对回归）', script: 'test-kernel-diff.mjs' },
      { name: '（新插件脚手架回归）', script: 'test-new-plugin.mjs' },
      { name: '（检查范围）', script: 'test-check-scope.mjs' },
      { name: '（Cordis 运行时契约）', script: 'cordis-contract.mjs' },
      { name: '（Cordis 契约回归）', script: 'test-cordis-contract.mjs' },
      { name: '（宿主包面与清单契约）', script: 'host-package-contract.mjs' },
      { name: '（宿主包面契约回归）', script: 'test-host-package-contract.mjs' },
      { name: '（退役 API 与参数契约）', script: 'retired-api-contract.mjs' },
      { name: '（退役 API 契约回归）', script: 'test-retired-api-contract.mjs' },
      { name: '（Patch YAML 契约）', script: 'patch-contract.mjs' },
      { name: '（Patch YAML 契约回归）', script: 'test-patch-contract.mjs' },
      { name: '（Slot 与导航契约）', script: 'slot-contract.mjs' },
      { name: '（Slot 契约回归）', script: 'test-slot-contract.mjs' },
      { name: '（代理文档回归）', script: 'test-agent-docs.mjs' },
      { name: '（退役文档引用回归）', script: 'test-retired-doc-refs.mjs' },
      { name: '（开发软链写入范围）', script: 'test-dev-link.mjs' },
      { name: '（检查编排器回归）', script: 'test-check-runner.mjs' },
      { name: '（客户端清单解析）', script: 'test-client-bundles.mjs' },
      { name: '（取证与代理工具）', script: 'test-agent-tools.mjs' },
      { name: '（内核发现与解析回归）', script: 'test-repo-kernels.mjs' },
      { name: '（dsh-theme 配置页宽版布局）', script: 'config-layout.test.mjs' },
      { name: '（敏感信息与临时产物）', script: 'leaks.mjs' },
      { name: '（泄漏检查回归）', script: 'test-leaks.mjs' },
      { name: '（详情文档与配图）', script: 'assert-detail.mjs' },
      { name: '（代理文档）', script: 'agent-docs.mjs' },
      { name: '（文档退役包引用）', script: 'retired-doc-refs.mjs' },
    ];
    if (gate.length === 0 && selected.length > 0) {
      const scope = scoped ? ['--only', selected.map(({ rel }) => rel).join(',')] : [];
      repoTasks.push({
        name: '（DSH 内核基线）',
        tool: true,
        file: 'tools/dsh-baseline.mjs',
        args: ['--check', ...(requireKernel ? ['--require-kernel'] : []), ...scope],
      });
    }
    if (selected.some(({ rel }) => rel === commentParserPackage)
        && existsSync(join(root, commentParserPackage, 'node_modules'))) {
      repoTasks.unshift(
        { name: '（组合与市场索引 YAML）', script: 'test-preset-yaml.mjs' },
        { name: '（注释规则自检）', script: 'comments.test.mjs' },
      );
    }

    const [repoResults, packageChecks] = await Promise.all([
      runPool(repoTasks, Math.max(1, Math.min(repoTasks.length, workers - packageLimit)), executeRepoTask),
      runPool(selected, packageLimit, async (entry) => {
        if (installFailed.has(entry.rel)) return [];
        return checkPackage(entry);
      }),
    ]);
    for (const result of repoResults) {
      results.push(result);
      emit(result);
    }
    for (const checks of packageChecks) {
      for (const check of checks) {
        results.push(check);
        if (!json && (check.command === 'pnpm check' || install || check.skipped)) {
          console.log(`\n=== ${check.name} → ${check.command}`);
        }
        emit(check);
      }
    }

    const packagePaths = selected.map(({ rel }) => rel).join(',');
    const postEntries = [];
    postEntries.push({
      task: {
        name: '（仓库台账）',
        script: 'assert-ledger.mjs',
        args: [
          ...(scoped ? ['--tool-packages', packagePaths] : []),
          ...(requireKernel ? ['--require-kernel'] : []),
        ],
      },
    });
    if (!scoped || selected.length > 0) {
      postEntries.push({
        task: {
          name: '（产物新鲜度）',
          script: 'assert-artifacts.mjs',
          args: scoped ? ['--packages', packagePaths] : [],
        },
      });
      if (selected.length > 0) {
        const { packable } = selectArchiveTargets(selected, results);
        if (packable.length > 0) {
          postEntries.push({
            task: { name: '（生产归档检查）', script: 'leaks.mjs', args: ['--pack', packable.join(',')] },
          });
        } else {
          postEntries.push({
            result: {
              name: '（生产归档检查）',
              command: 'leaks.mjs --pack',
              status: 0,
              skipped: '选中包全部未通过包级检查，无可打包对象',
            },
          });
        }
      }
    }
    const postTasks = postEntries.filter(entry => entry.task).map(entry => entry.task);
    const postResults = await runPool(postTasks, Math.max(1, postTasks.length), executeRepoTask);
    const postByTask = new Map(postTasks.map((task, index) => [task, postResults[index]]));
    for (const entry of postEntries) {
      const result = entry.result ?? postByTask.get(entry.task);
      results.push(result);
      emit(result);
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
