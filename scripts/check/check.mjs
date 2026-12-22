#!/usr/bin/env node
import { execFile, spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { parseArgs, promisify } from 'node:util';
import { hasDependencies, installedKernels, listPackages, repoRoot } from '../../tools/lib/repo.mjs';
import { affectedPackages, existsCommit, githubCheck, selectPackages } from './check-scope.mjs';
import { checkComments, commentError, commentParserPackage } from './comments.mjs';
import { checkCommitMessage, checkStaged } from './hooks.mjs';

const root = repoRoot(import.meta.dirname);
const exec = promisify(execFile);
const maxBuffer = 64 * 1024 * 1024;

function readOptions(argv) {
  const { values } = parseArgs({ args: argv, options: {
    json: { type: 'boolean' },
    'ledger-only': { type: 'boolean' },
    install: { type: 'boolean' },
    base: { type: 'string' },
    packages: { type: 'string' },
  } });
  const { base, packages: paths, 'ledger-only': ledgerOnly } = values;
  if (Number(base !== undefined) + Number(paths !== undefined) + Number(ledgerOnly === true) > 1) {
    throw new Error('--base、--packages 和 --ledger-only 只能选一个');
  }
  if (ledgerOnly && values.install) throw new Error('--ledger-only 无需 --install');

  const github = argv.length === 0 ? githubCheck(root, process.env) : null;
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
  return {
    json: values.json ?? false,
    install: Boolean(github || values.install),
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

function summarize(results, json) {
  const failed = results.filter(({ status }) => status !== 0);
  const blocked = failed.some(({ missingDependencies }) => missingDependencies);
  if (json) {
    console.log(JSON.stringify({
      ok: failed.length === 0,
      blocked,
      results: results.map(({ name, command, status, skipped, error }) => ({
        name, command, status, ...(skipped === undefined ? {} : { skipped }), ...(error === undefined ? {} : { error }),
      })),
    }, null, 2));
  } else {
    console.log(`\ncheck: ${results.length - failed.length}/${results.length} 通过${blocked ? '；有包因为缺依赖没跑' : ''}`);
    for (const result of failed) console.error(`  ${result.name}：${result.command} 退出码 ${result.status}${result.error === undefined ? '' : `（${result.error}）`}`);
  }
  return blocked ? 2 : failed.length === 0 ? 0 : 1;
}

async function checkRepository({ json, install, comments, scoped, packages, selected }) {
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
    results.push({ name: entry.rel, command: 'pnpm install --frozen-lockfile', ...parserInstall });
    if (parserInstall.status !== 0) throw new Error(`注释解析器安装失败：${parserInstall.error ?? parserInstall.status}`);
  }

  async function checkPackage(entry) {
    const name = entry.rel;
    const checks = [];
    if (install && hasDependencies(entry.pkg)) {
      const alreadyInstalled = name === commentParserPackage && parserInstall;
      const result = alreadyInstalled || await runPackage(entry, installArgs);
      if (!alreadyInstalled) checks.push({ name, command: 'pnpm install --frozen-lockfile', ...result });
      if (result.status !== 0) return checks;
    }
    if (typeof entry.pkg.scripts?.check !== 'string') {
      checks.push({ name, command: '(没有 check 脚本)', status: 0, skipped: true });
    } else if (hasDependencies(entry.pkg) && !existsSync(join(entry.dir, 'node_modules'))) {
      const worktreeHint = lstatSync(join(root, '.git'), { throwIfNoEntry: false })?.isFile()
        ? '（git 工作树请先运行 node tools/worktree-links.mjs）'
        : '';
      checks.push({ name, command: 'pnpm check', status: 2, missingDependencies: true,
        error: `缺 node_modules：先在 ${name} 安装依赖${worktreeHint}` });
    } else {
      if (!json && !install) console.log(`\n=== ${name} → pnpm check`);
      checks.push({ name, command: 'pnpm check', ...await runPackage(entry, ['check']) });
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
    runCheck('（插件配置控件）', 'config-controls.test.mjs', ['--test']);
    runCheck('（插件配置页布局）', 'config-layout.test.mjs', ['--test']);
    runCheck('（详情文档与配图）', 'assert-detail.mjs');
    runCheck('（详情配图门禁回归）', 'test-plugin-details.mjs', ['--test']);
    runCheck('（开发软链写入范围）', 'test-dev-link.mjs', ['--test']);
    runCheck('（工作树依赖软链）', 'test-worktree-links.mjs', ['--test']);
    runCheck('（工具帮助契约）', 'test-tool-help.mjs', ['--test']);
    runCheck('（代理文档）', 'agent-docs.mjs');
    runCheck('（代理文档回归）', 'test-agent-docs.mjs', ['--test']);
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
    if (installedKernels().length === 0) {
      if (!json) console.log('check: 本机没有已安装的 DSH 内核，跳过内核基线检查');
    } else if (selected.length > 0) {
      const scope = scoped ? ['--only', selected.map(({ rel }) => rel).join(',')] : [];
      runTool('（DSH 内核基线）', 'tools/dsh-baseline.mjs', ['--check', ...scope]);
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
    runCheck('（仓库台账）', 'assert-ledger.mjs', [], scoped ? ['--tool-packages', packagePaths] : []);
    if (!scoped || selected.length > 0) {
      const args = scoped ? ['--packages', packagePaths] : [];
      runCheck('（产物新鲜度）', 'assert-artifacts.mjs', [], args);
      if (results.every(result => result.status === 0)) {
        runCheck('（生产归档检查）', 'leaks.mjs', [], scoped ? ['--pack', packagePaths] : ['--pack']);
      }
    }
    return summarize(results, json);
  } finally {
    if (binDir) rmSync(binDir, { recursive: true, force: true });
  }
}

try {
  const args = process.argv.slice(2);
  if (args[0] === '--pre-commit' && args.length === 1) {
    process.exitCode = checkStaged(root);
  } else if (args[0] === '--commit-msg' && args.length === 2) {
    process.exitCode = checkCommitMessage(args[1]);
  } else {
    process.exitCode = await checkRepository(readOptions(args));
  }
} catch (error) {
  console.error(`check: ${error.message}`);
  process.exitCode = 2;
}
