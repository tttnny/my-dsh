#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { SOURCE_PATCHED_DEV_DEPENDENCIES, currentKernel, kernelBaselines, listPackages, repoRoot, writeJson } from './lib/repo.mjs';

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

function hasDependencies(pkg) {
  return ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']
    .some((field) => Object.keys(pkg[field] ?? {}).length > 0);
}

function isEmptyLock(path) {
  if (!existsSync(path)) return false;
  const importers = readFileSync(path, 'utf8').split('importers:')[1];
  if (importers === undefined || /^\s{2}\S/m.test(importers) === false) return false;
  return importers.split('\n').every((line) => !/^\s{2}\S/.test(line) || /^\s{2}\S+: \{\}\s*$/.test(line));
}

const USAGE = `用法：node tools/dsh-baseline.mjs [选项]

把各包的 engines.dsh 与 @deepseek-ai/ 依赖对齐到目标内核基线；默认干跑。

选项：
  -h, --help                  显示本帮助并退出
  --check                     只检查：对齐退出 0，不对齐退出 1
  --write                     落盘改写 package.json，并按需跑 pnpm install
  --bump <patch|minor|major>  顺手把要改的包版本号升一级
  --only <包,包>              只处理这些包：包名、目录名或 plugins/、presets/ 路径
  --dsh <版本>                目标内核版本，默认当前内核

会写文件：--write 改写 package.json、删空 lock，并跑 pnpm install（启动子进程）。`;

const argv = process.argv.slice(2);
if (argv.includes('--help') || argv.includes('-h')) {
  console.log(USAGE);
  process.exit(0);
}

const args = parseArgs(argv);
const knownOptions = new Set(['write', 'check', 'bump', 'only', 'dsh']);
for (const key of Object.keys(args)) {
  if (knownOptions.has(key)) continue;
  console.error(`dsh-baseline: 认不得的参数 --${key}；用 --help 看用法`);
  process.exit(2);
}
const root = repoRoot(resolve(join(import.meta.dirname, '..')));
const write = args.write === true;
const check = args.check === true;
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
console.log(`dsh-baseline: 目标内核 ${target.dsh}（${kernel.dir}）`);
console.log(`dsh-baseline: 独立基线 cordis ${target.cordis ?? '（内核未声明，跳过）'} · schemastery ${target.schemastery ?? '（内核未声明，跳过）'}`);

function plan(entry) {
  const changes = [];
  const dshRange = `>=${target.dsh}`;
  const engine = entry.pkg.engines?.dsh;
  if (engine !== dshRange) changes.push({ path: 'engines.dsh', from: engine, to: dshRange });
  for (const field of ['dependencies', 'peerDependencies', 'devDependencies']) {
    for (const [name, range] of Object.entries(entry.pkg[field] ?? {})) {
      if (name.startsWith('@deepseek-ai/dsh-')) {
        const exactPinned = field === 'devDependencies' && SOURCE_PATCHED_DEV_DEPENDENCIES.has(name);
        const expected = exactPinned ? target.dsh : dshRange;
        if (range !== expected) changes.push({ path: `${field}.${name}`, from: range, to: expected });
      }
      if (name === '@deepseek-ai/cordis' && target.cordis !== undefined && range !== target.cordis) {
        changes.push({ path: `${field}.${name}`, from: range, to: target.cordis });
      }
      if (name === '@deepseek-ai/schemastery' && target.schemastery !== undefined && range !== target.schemastery) {
        changes.push({ path: `${field}.${name}`, from: range, to: target.schemastery });
      }
    }
  }
  return changes;
}

function apply(pkg, changes) {
  for (const change of changes) {
    const [head, ...rest] = change.path.split('.');
    if (rest.length === 0) {
      pkg.engines = { ...pkg.engines, dsh: change.to };
      continue;
    }
    const field = head;
    const name = rest.join('.');
    pkg[field][name] = change.to;
  }
}

const allPackages = listPackages(root);
let packages = allPackages;
const matchesOnly = (entry, token) => entry.name === token || entry.rel === token
  || entry.rel === `plugins/${token}` || entry.rel === `presets/${token}`;
if (typeof args.only === 'string') {
  const tokens = args.only.split(',').map((token) => token.trim()).filter((token) => token !== '');
  const unknown = tokens.filter((token) => !allPackages.some((entry) => matchesOnly(entry, token)));
  if (unknown.length > 0) {
    console.error(`dsh-baseline: 认不出这些包，已跳过：${unknown.join('、')}`);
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
  for (const change of changes) console.log(`  ${change.path}: ${change.from ?? '（缺）'} -> ${change.to}`);
}

function emptyLocks() {
  return packages
    .filter((entry) => !hasDependencies(entry.pkg) && isEmptyLock(join(entry.dir, 'pnpm-lock.yaml')))
    .map((entry) => entry.rel);
}

if (check) {
  const locks = emptyLocks();
  for (const rel of locks) console.error(`dsh-baseline: ${rel}/pnpm-lock.yaml 是空 lock——没有依赖的包不入库 lock，删掉它`);
  const outside = allPackages
    .filter((entry) => !packages.includes(entry))
    .filter((entry) => plan(entry).length > 0);
  if (outside.length > 0) {
    console.log(`dsh-baseline: 另有 ${outside.length} 个包仍停在旧内核（本次未选）：${outside.map((entry) => entry.rel).join('、')}`);
  }
  if (touched.length === 0 && locks.length === 0) {
    console.log(`\ndsh-baseline: --check 通过，${typeof args.only === 'string' ? '选中的包' : '全部包'}已对齐`);
    process.exit(0);
  }
  console.error(`\ndsh-baseline: --check 不通过——${touched.length} 个包要改${locks.length === 0 ? '' : `，${locks.length} 个空 lock 要删`}；落盘跑 node tools/dsh-baseline.mjs --write --bump patch`);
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
  apply(entry.pkg, changes);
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
  console.log(`\ndsh-baseline: ${entry.rel} 已改写，跑 pnpm install`);
  try {
    execFileSync('pnpm', ['install'], { cwd: entry.dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (error) {
    failed += 1;
    console.error(`dsh-baseline: ${entry.rel} 的 pnpm install 失败：\n${((error.stdout ?? '') + (error.stderr ?? '')).split('\n').slice(-15).join('\n')}`);
  }
}

console.log(`\ndsh-baseline: 改写 ${touched.length} 个包${failed === 0 ? '' : `，${failed} 个安装失败`}`);
console.log('  接着跑：node scripts/check/assert-ledger.mjs；再在改动的包目录跑 pnpm check');
process.exit(failed === 0 ? 0 : 1);
