#!/usr/bin/env node
/**
 * 仓库级检查和包级 check。默认检查所有现役包，使用包内已装依赖。
 *   node tools/check.mjs --ledger-only            # 仓库级检查，包括现有产物的新鲜度
 *   node tools/check.mjs --install --base <SHA>   # CI：按提交差异选包，基准不可用则全量
 *   node tools/check.mjs --install --packages <目录[,目录]>  # 指定包，逐包冻结安装
 *   node tools/check.mjs --json                   # 机器读
 * 退出码：0 全通过，1 有检查返回非零，2 有包因缺 node_modules 被跳过或参数不对。
 */
import { execFile, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs, promisify } from 'node:util';

import { affectedPackages, selectPackages } from './lib/check-scope.mjs';
import { hasDependencies, listPackages, repoRoot } from './lib/repo.mjs';

const root = repoRoot(resolve(join(import.meta.dirname, '..')));
const packages = listPackages(root);
const exec = promisify(execFile);
const maxBuffer = 64 * 1024 * 1024;

function readScope() {
  try {
    const { values } = parseArgs({ options: {
      json: { type: 'boolean' },
      'ledger-only': { type: 'boolean' },
      install: { type: 'boolean' },
      base: { type: 'string' },
      packages: { type: 'string' },
    } });
    const { base, packages: paths, 'ledger-only': ledgerOnly, install } = values;
    if (Number(base !== undefined) + Number(paths !== undefined) + Number(ledgerOnly === true) > 1) {
      throw new Error('--base、--packages 和 --ledger-only 只能选一个');
    }
    if (ledgerOnly && install) throw new Error('--ledger-only 无需 --install');
    const selected = ledgerOnly ? []
      : paths !== undefined ? selectPackages(packages, paths.split(','))
      : base !== undefined ? affectedPackages(root, packages, base)
      : packages;
    return { ...values, selected, scoped: paths !== undefined || base !== undefined };
  } catch (error) {
    console.error(`check: ${error.message}`);
    process.exit(2);
  }
}

const { json, install, selected, scoped } = readScope();

/** 在一个目录跑一条命令，回传结果（输出在非 json 模式下原样透传）。 */
function run(command, cwd, passthrough) {
  const result = spawnSync(command[0], command.slice(1), {
    cwd,
    encoding: 'utf8',
    stdio: passthrough ? ['ignore', 'inherit', 'inherit'] : ['ignore', 'pipe', 'pipe'],
    maxBuffer,
  });
  return {
    status: result.status ?? (result.error === undefined ? 1 : 2),
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    error: result.error?.message,
  };
}

async function runPackageCommand(entry, args) {
  if (!install) return run(['pnpm', ...args], entry.dir, !json);
  try {
    const output = await exec('pnpm', args, { cwd: entry.dir, encoding: 'utf8', maxBuffer });
    return { status: 0, ...output };
  } catch ({ code, stdout, stderr, message }) {
    if (Number.isInteger(code)) return { status: code, stdout, stderr };
    return { status: 2, stdout, stderr, error: message };
  }
}

async function checkPackage(entry) {
  const results = [];
  const name = entry.rel;
  const hasCheck = typeof entry.pkg.scripts?.check === 'string';
  if (install && hasDependencies(entry.pkg)) {
    const result = await runPackageCommand(entry, ['install', '--frozen-lockfile']);
    results.push({ name, command: 'pnpm install --frozen-lockfile', ...result });
    if (result.status !== 0) return results;
  }
  if (!hasCheck) {
    results.push({ name, command: '(没有 check 脚本)', status: 0, skipped: true });
  } else if (hasDependencies(entry.pkg) && !existsSync(join(entry.dir, 'node_modules'))) {
    results.push({ name, command: 'pnpm check', status: 2, missingDependencies: true,
      error: `缺 node_modules：先在 ${name} 安装依赖` });
  } else {
    if (!json && !install) console.log(`\n=== ${name} → pnpm check`);
    const result = await runPackageCommand(entry, ['check']);
    results.push({ name, command: 'pnpm check', ...result });
  }
  return results;
}

const results = [];
if (!json && scoped) console.log(`check: 包级范围 ${selected.map(({ rel }) => rel).join('、') || '无'}`);

// 详情文档与配图：每个包都要有 meta.detail、成对的文档与自包含 SVG，发布后才读得到。
const detail = run(['node', join(root, 'tools/assert-detail.mjs')], root, !json);
results.push({ name: '（详情文档与配图）', command: 'node tools/assert-detail.mjs', ...detail });
if (!json) console.log(detail.status === 0 ? 'check: 详情文档与配图通过' : 'check: 详情文档与配图不通过');

const diagnostics = run([process.execPath, '--test', join(root, 'tools/test-dsh-env.mjs')], root, !json);
results.push({ name: '（环境诊断脱敏）', command: 'node --test tools/test-dsh-env.mjs', ...diagnostics });
if (!json) console.log(diagnostics.status === 0 ? 'check: 环境诊断脱敏通过' : 'check: 环境诊断脱敏不通过');

const clientBundles = run([process.execPath, '--test', join(root, 'tools/test-client-bundles.mjs')], root, !json);
results.push({ name: '（客户端清单解析）', command: 'node --test tools/test-client-bundles.mjs', ...clientBundles });
if (!json) console.log(clientBundles.status === 0 ? 'check: 客户端清单解析通过' : 'check: 客户端清单解析不通过');

const checkScope = run([process.execPath, '--test', join(root, 'tools/test-check-scope.mjs')], root, !json);
results.push({ name: '（检查范围）', command: 'node --test tools/test-check-scope.mjs', ...checkScope });
if (!json) console.log(checkScope.status === 0 ? 'check: 检查范围通过' : 'check: 检查范围不通过');

// Independent packages write to their own directories. Keep two jobs in CI and group each package's logs.
const queue = selected.entries();
const checked = new Array(selected.length);
async function worker() {
  for (const [index, entry] of queue) {
    const entries = await checkPackage(entry);
    checked[index] = entries;
    if (json) continue;
    for (const { name, command, stdout, stderr, skipped } of entries) {
      if (install || skipped) console.log(`\n=== ${name} → ${command}`);
      if (stdout) process.stdout.write(stdout);
      if (stderr) process.stderr.write(stderr);
    }
  }
}
await Promise.all(Array.from({ length: install ? 2 : 1 }, worker));
results.push(...checked.flat());

// The ledger includes assertions that read build output, so run it after the package builds.
const ledger = run(['node', join(root, 'tools/assert-ledger.mjs')], root, !json);
results.push({ name: '（仓库台账）', command: 'node tools/assert-ledger.mjs', ...ledger });
if (!json) console.log(ledger.status === 0 ? 'check: 台账通过' : 'check: 台账不通过');

// 产物新鲜度放在各包的 check **之后**：绝大多数包的 check 里带构建，跑完它自己就修好了；
// 这里要抓的是「check 跑完了，产物还是比源码旧」——那说明这个包的 check 不构建，而它的自检
// 里有读 lib/ 的脚本。放在最前面只会对「本来就打算构建」的包误报。
if (!scoped || selected.length > 0) {
  const args = scoped ? ['--packages', selected.map(({ rel }) => rel).join(',')] : [];
  const artifacts = run(['node', join(root, 'tools/assert-artifacts.mjs'), ...args], root, !json);
  results.push({ name: '（产物新鲜度）', command: 'node tools/assert-artifacts.mjs', ...artifacts });
  if (!json) console.log(artifacts.status === 0 ? 'check: 产物新鲜' : 'check: 产物比源码旧（有包的 check 不构建，却读 lib/）');
}

const failed = results.filter((result) => result.status !== 0);
const blocked = failed.some(({ missingDependencies }) => missingDependencies);
if (json) {
  console.log(JSON.stringify({
    ok: failed.length === 0 && !blocked,
    blocked,
    results: results.map(({ name, command, status, skipped, error }) => ({ name, command, status, ...(skipped === undefined ? {} : { skipped }), ...(error === undefined ? {} : { error }) })),
  }, null, 2));
} else {
  console.log(`\ncheck: ${results.length - failed.length}/${results.length} 通过${blocked ? '；有包因为缺依赖没跑' : ''}`);
  for (const result of failed) console.error(`  ${result.name}：${result.command} 退出码 ${result.status}${result.error === undefined ? '' : `（${result.error}）`}`);
}
if (blocked) process.exit(2);
process.exit(failed.length === 0 ? 0 : 1);
