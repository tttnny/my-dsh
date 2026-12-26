#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { applyBaselineChanges, loadSafeHostExports, loadTypescript, planPackageBaseline, scanHostImports } from './lib/dependency-policy.mjs';
import { SOURCE_PATCHED_DEV_DEPENDENCIES, currentKernel, hasDependencies, kernelBaselines, listPackages, repoRoot, writeJson } from './lib/repo.mjs';

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (!key.startsWith('--')) continue;
    const next = argv[i + 1];
    out[key.slice(2)] = next === undefined || next.startsWith('--') ? true : ((i += 1), next);
  }
  return out;
}

function bumpVersion(version, kind) {
  const parts = String(version).split('-')[0].split('.').map(Number);
  if (kind === 'major') return `${parts[0] + 1}.0.0`;
  if (kind === 'minor') return `${parts[0]}.${parts[1] + 1}.0`;
  return `${parts[0]}.${parts[1]}.${parts[2] + 1}`;
}

function isEmptyLock(path) {
  if (!existsSync(path)) return false;
  const importers = readFileSync(path, 'utf8').split('importers:')[1];
  if (importers === undefined || /^\s{2}\S/m.test(importers) === false) return false;
  return importers.split('\n').every((line) => !/^\s{2}\S/.test(line) || /^\s{2}\S+: \{\}\s*$/.test(line));
}

function planPackageSourcePinned(pkg, name) {
  return ['dependencies', 'optionalDependencies', 'peerDependencies', 'devDependencies'].some((field) => pkg[field]?.[name] !== undefined);
}

function hasPresetBaseline(dir) {
  if (existsSync(join(dir, 'preset-baseline.json'))) return true;
  for (const sub of ['scripts', 'test']) {
    const base = join(dir, sub);
    if (!existsSync(base)) continue;
    try {
      if (readdirSync(base).some((name) => name.includes('preset-baseline'))) return true;
    } catch {
    }
  }
  const build = join(dir, 'build.mjs');
  return existsSync(build) && readFileSync(build, 'utf8').includes('preset-baseline');
}

const USAGE = `用法：node tools/dsh-baseline.mjs [选项]

把各包的 engines.dsh（^<基线版本>）与 @deepseek-ai/、cordis-plugin-*、react 依赖按字段角色对齐到目标内核基线；默认干跑。

选项：
  -h, --help                  显示本帮助并退出
  --check                     只检查：对齐退出 0，不对齐退出 1
  --write                     落盘改写 package.json，并跑 corepack pnpm install --prefer-offline
  --bump <patch|minor|major>  顺手把要改的包版本号升一级
  --only <包,包>              只处理这些包：包名、目录名或 plugins/、presets/ 路径
  --dsh <版本>                目标内核版本，默认当前内核（支持 DSH_INSTALL_DIR）
  --strict-all                --check 时若 --only 未选中的包也未对齐则一并报错退出 1
  --require-kernel            显式要求目标内核可用（内核不可用时退出 2，默认行为一致）
  --root <目录>               指定仓库根（默认按脚本位置定位，供测试夹具使用）

字段政策：cordis 放 peer+dev 同串；schemastery 保留原字段对齐基线；dsh-client-* 与 react 只放 devDependencies；
Host 包非 safe 运行时 value 导入放 peer+dev 同串，类型/脚本引用放 devDependencies。
会写文件：--write 改写 package.json、删空 lock，并启动 corepack pnpm 子进程。`;

const argv = process.argv.slice(2);
if (argv.includes('--help') || argv.includes('-h')) {
  console.log(USAGE);
  process.exit(0);
}

const args = parseArgs(argv);
const knownOptions = new Set(['write', 'check', 'bump', 'only', 'dsh', 'strict-all', 'require-kernel', 'root']);
for (const key of Object.keys(args)) {
  if (knownOptions.has(key)) continue;
  console.error(`dsh-baseline: 认不得的参数 --${key}；用 --help 看用法`);
  process.exit(2);
}
const root = typeof args.root === 'string' ? resolve(args.root) : repoRoot(resolve(join(import.meta.dirname, '..')));
const write = args.write === true;
const check = args.check === true;
const strictAll = args['strict-all'] === true;
const bump = typeof args.bump === 'string' ? args.bump : undefined;
if (bump !== undefined && !['patch', 'minor', 'major'].includes(bump)) {
  console.error(`dsh-baseline: --bump 只认 patch / minor / major（给的是 ${bump}）`);
  process.exit(2);
}
if (write && check) {
  console.error('dsh-baseline: --write 与 --check 互斥');
  process.exit(2);
}

let kernel;
try {
  kernel = currentKernel(typeof args.dsh === 'string' ? args.dsh : undefined);
} catch (error) {
  console.error(`dsh-baseline: ${error.message}`);
  process.exit(2);
}
const target = kernelBaselines(kernel);
console.log(`dsh-baseline: 目标内核 ${target.dsh}（${kernel.pkgDir}）`);
console.log(`dsh-baseline: 独立基线 cordis ${target.cordis ?? '（内核未声明，跳过）'} · schemastery ${target.schemastery ?? '（内核未声明，跳过）'} · loader ${target.cordisLoader ?? '（内核未声明）'}`);

let tsModule;
try {
  tsModule = loadTypescript();
} catch (error) {
  console.error(`dsh-baseline: ${error.message}`);
  process.exit(2);
}
const safeMap = loadSafeHostExports();
const planCache = new Map();
function plan(entry) {
  if (!planCache.has(entry.rel)) planCache.set(entry.rel, planPackageBaseline(entry, target, scanHostImports(entry.dir, tsModule), safeMap));
  return planCache.get(entry.rel).changes;
}

const allPackages = listPackages(root);
let packages = allPackages;
const matchesOnly = (entry, token) => entry.name === token || entry.rel === token
  || entry.rel === `plugins/${token}` || entry.rel === `presets/${token}`;
if (typeof args.only === 'string') {
  const tokens = args.only.split(',').map((token) => token.trim()).filter((token) => token !== '');
  const unknown = tokens.filter((token) => !allPackages.some((entry) => matchesOnly(entry, token)));
  if (unknown.length > 0) {
    console.error(`dsh-baseline: 认不出这些包：${unknown.join('、')}`);
    process.exit(2);
  }
  packages = allPackages.filter((entry) => tokens.some((token) => matchesOnly(entry, token)));
  if (packages.length === 0) {
    console.error(`dsh-baseline: --only 一个包都没认出来：${args.only}`);
    process.exit(2);
  }
}

const plans = packages.map((entry) => ({ entry, changes: plan(entry) })).filter((item) => item.changes.length > 0 || bump !== undefined);
const touched = plans.filter((item) => item.changes.length > 0);

for (const item of plans) {
  const { entry, changes } = item;
  const bumped = changes.length > 0 && bump !== undefined ? bumpVersion(entry.pkg.version, bump) : undefined;
  if (changes.length === 0 && bumped === undefined) continue;
  console.log(`\n${entry.rel}${bumped === undefined ? '' : `  ${entry.pkg.version} -> ${bumped}`}`);
  for (const change of changes) {
    const label = change.remove ? `${change.path}（移除）` : change.path;
    console.log(`  ${label}: ${change.from ?? '（缺）'}${change.remove ? '' : ` -> ${change.to}`}  [${change.reason}]`);
  }
}

function emptyLocks() {
  return packages
    .filter((entry) => !hasDependencies(entry.pkg) && isEmptyLock(join(entry.dir, 'pnpm-lock.yaml')))
    .map((entry) => entry.rel);
}

const outside = allPackages
  .filter((entry) => !packages.includes(entry))
  .filter((entry) => plan(entry).length > 0);

if (check) {
  const locks = emptyLocks();
  for (const rel of locks) console.error(`dsh-baseline: ${rel}/pnpm-lock.yaml 是空 lock——没有依赖的包不入库 lock，删掉它`);
  if (outside.length > 0) {
    const line = `dsh-baseline: 另有 ${outside.length} 个包仍停在旧内核（本次未选）：${outside.map((entry) => entry.rel).join('、')}`;
    if (strictAll) console.error(`${line}；--strict-all 要求全仓基线统一`);
    else console.log(line);
  }
  const strictFailed = strictAll && outside.length > 0;
  if (touched.length === 0 && locks.length === 0 && !strictFailed) {
    console.log(`\ndsh-baseline: --check 通过，${typeof args.only === 'string' ? '选中的包' : '全部包'}已对齐`);
    process.exit(0);
  }
  console.error(`\ndsh-baseline: --check 不通过——选中范围 ${touched.length} 个包要改${strictFailed ? `，范围外 ${outside.length} 个未对齐` : ''}${locks.length === 0 ? '' : `，${locks.length} 个空 lock 要删`}；落盘跑 node tools/dsh-baseline.mjs --write --bump patch`);
  process.exit(1);
}
if (emptyLocks().length > 0 && !write) {
  console.log('\ndsh-baseline: 提示——没有依赖的包目录里有空 lock，跑 --write 会顺手删掉');
}
if (touched.length === 0 && !write) {
  console.log('\ndsh-baseline: 全部包已对齐，没有要改的');
  process.exit(0);
}
if (!write) {
  console.log(`\ndsh-baseline: 干跑结束——${touched.length} 个包要改。落盘跑 node tools/dsh-baseline.mjs --write`);
  process.exit(0);
}

let failed = 0;
for (const item of plans) {
  const { entry, changes } = item;
  if (changes.length === 0) continue;
  applyBaselineChanges(entry.pkg, changes);
  if (bump !== undefined) entry.pkg.version = bumpVersion(entry.pkg.version, bump);
  writeJson(entry.pkgPath, entry.pkg);
  const lockPath = join(entry.dir, 'pnpm-lock.yaml');
  if (!hasDependencies(entry.pkg)) {
    if (existsSync(lockPath)) {
      rmSync(lockPath);
      console.log(`\ndsh-baseline: ${entry.rel} 已改写（没有依赖声明，跳过 pnpm install，删掉空 lock）`);
    } else {
      console.log(`\ndsh-baseline: ${entry.rel} 已改写（没有依赖声明，跳过 pnpm install）`);
    }
    continue;
  }
  console.log(`\ndsh-baseline: ${entry.rel} 已改写，跑 corepack pnpm install --prefer-offline`);
  try {
    execFileSync('corepack', ['pnpm', 'install', '--prefer-offline'], { cwd: entry.dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    failed += 1;
    console.error(`dsh-baseline: ${entry.rel} 的 pnpm install 失败：\n${((error.stdout ?? '') + (error.stderr ?? '')).split('\n').slice(-15).join('\n')}`);
  }
}

console.log(`\ndsh-baseline: 改写 ${touched.length} 个包${failed === 0 ? '' : `，${failed} 个安装失败`}`);
const sourcePinned = touched.filter(({ entry }) => [...SOURCE_PATCHED_DEV_DEPENDENCIES].some((name) => planPackageSourcePinned(entry.pkg, name)));
const presetBaseline = touched.filter(({ entry }) => hasPresetBaseline(entry.dir));
if (sourcePinned.length > 0) {
  console.log('  后续提醒：以下包含实验性源码 pin 依赖的包须同步更新上游源码 pin 版本、补丁位置与 UPSTREAM_SOURCE_HASHES 后再跑包级 check：');
  for (const { entry } of sourcePinned) console.log(`    ${entry.rel}`);
}
if (presetBaseline.length > 0) {
  console.log('  后续提醒：以下包含 preset-baseline 的包须核对上游 preset 结构、allowlist 与 preset-baseline.json，并用目标内核跑 build.mjs --check：');
  for (const { entry } of presetBaseline) console.log(`    ${entry.rel}`);
}
console.log('  接着跑：node scripts/check/assert-ledger.mjs；再在改动的包目录跑 pnpm check');
process.exit(failed === 0 ? 0 : 1);
