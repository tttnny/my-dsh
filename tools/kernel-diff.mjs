#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { dshSourceDir, git, sourceTag, sourceTags } from './lib/dsh-source.mjs';
import { compareVersions, declaredRanges, installedKernels, kernelPresetsDir, listPackages, readJson, repoRoot, resolveKernelPackageDir, resolvePackageDirFrom } from './lib/repo.mjs';

const FLAGS = new Set(['--from-source', '--declared', '--presets', '--all', '--all-paths', '--list']);

const USAGE = `用法：node tools/kernel-diff.mjs <旧版本> [新版本] [选项]
      node tools/kernel-diff.mjs --list [--from-source]

比较两个 DSH 版本：已装内核的安装产物，或源码 checkout 的两个 tag。

位置参数：
  <旧版本>        旧内核版本号
  [新版本]        新内核版本号，默认本机最新已装内核

选项：
  -h, --help      显示本帮助并退出
  --list          只列出可比的版本（加 --from-source 列源码 tag）
  --from-source   按源码 tag 比（源码 checkout 用 DSH_SOURCE 指定）
  --declared      只比本仓声明过的 @deepseek-ai/ 包
  --only <包名>   只比指定包，可重复
  --presets       顺带比官方 preset 的差异
  --all           package.json 的版本号变动也列
  --all-paths     --from-source 时列出 packages/ 之外的全部路径

只读：读已装内核或源码 checkout，不写文件、不联网（git 除外）。`;

function parseArgs(argv) {
  const out = { _: [], only: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (!key.startsWith('--')) {
      out._.push(key);
      continue;
    }
    const next = argv[i + 1];
    const value = next === undefined || next.startsWith('--') || FLAGS.has(key) ? true : ((i += 1), next);
    if (key === '--only') out.only.push(value);
    else out[key.slice(2)] = value;
  }
  return out;
}

const argv = process.argv.slice(2);
if (argv.includes('--help') || argv.includes('-h')) {
  console.log(USAGE);
  process.exit(0);
}

const args = parseArgs(argv);
const knownOptions = new Set(['from-source', 'declared', 'presets', 'all', 'all-paths', 'list', 'only']);
for (const key of Object.keys(args)) {
  if (key === '_' || knownOptions.has(key)) continue;
  console.error(`kernel-diff: 认不得的参数 --${key}；用 --help 看用法`);
  process.exit(2);
}
const root = repoRoot(import.meta.dirname);
const kernels = installedKernels();
const fromSource = args['from-source'] === true;
const declaredOnly = args.declared === true;
const listPresets = args.presets === true;

function declaredNames() {
  const names = new Set();
  for (const entry of listPackages(root)) {
    for (const { name } of declaredRanges(entry.pkg, (name) => name.startsWith('@deepseek-ai/'))) names.add(name);
  }
  return names;
}

const only = args.only.filter((name) => name !== true).map((name) => (name.startsWith('@deepseek-ai/') ? name : `@deepseek-ai/${name}`));
const declared = declaredOnly ? declaredNames() : undefined;

function wanted(name) {
  if (only.length > 0 ? !only.includes(name) : !name.startsWith('@deepseek-ai/')) return false;
  if (declared !== undefined && !declared.has(name)) return false;
  return true;
}

if (args.list === true) {
  if (fromSource) {
    const source = dshSourceDir(root);
    if (source === undefined) {
      console.error('kernel-diff: 找不到 DSH 源码 checkout；用 DSH_SOURCE 指定（默认找仓库同级的 ../github/deepseek-harness）');
      process.exit(2);
    }
    for (const tag of sourceTags(source)) console.log(`${tag.slice('dsh-v'.length)}\t${source}`);
    process.exit(0);
  }
  if (kernels.length === 0) {
    console.error('kernel-diff: 这台机器上没有已装内核');
    process.exit(2);
  }
  for (const kernel of kernels) console.log(`${kernel.version}\t${kernel.dir}`);
  process.exit(0);
}

if (args._.length === 0) {
  console.error('用法：node tools/kernel-diff.mjs <旧版本> [新版本] [--from-source] [--declared] [--presets] [--only <包名>]... [--all]；--help 看完整用法');
  process.exit(2);
}
const olderVersion = args._[0];

function isDirectory(path) {
  try {
    return lstatSync(path).isDirectory();
  } catch {
    return false;
  }
}

if (fromSource) {
  const source = dshSourceDir(root);
  if (source === undefined) {
    console.error('kernel-diff: 找不到 DSH 源码 checkout；用 DSH_SOURCE 指定（默认找仓库同级的 ../github/deepseek-harness）');
    process.exit(2);
  }
  let newerVersion = args._[1];
  if (newerVersion === undefined) {
    if (kernels.length === 0) {
      console.error('kernel-diff: 没给新版本，这台机器也没有已装内核');
      process.exit(2);
    }
    newerVersion = kernels[0].version;
  }
  const olderTag = sourceTag(olderVersion);
  const newerTag = sourceTag(newerVersion);
  const tags = sourceTags(source);
  const missing = [olderTag, newerTag].filter((tag) => !tags.includes(tag));
  if (missing.length > 0) {
    console.error(`kernel-diff: 源码 checkout 里没有 tag ${missing.join('、')}；最近的发布 tag：${tags.slice(0, 6).join('、') || '（一个都没有）'}`);
    process.exit(2);
  }

  function packagesAt(tag) {
    const found = new Map();
    const result = git(source, ['ls-tree', '-r', '--name-only', tag, '--', 'packages']);
    if (result.status !== 0) return found;
    for (const path of result.stdout.split('\n')) {
      if (!path.endsWith('/package.json') || path.includes('node_modules')) continue;
      const blob = git(source, ['show', `${tag}:${path}`]);
      if (blob.status !== 0) continue;
      try {
        const pkg = JSON.parse(blob.stdout);
        if (typeof pkg.name === 'string') found.set(path.slice(0, -'/package.json'.length), pkg.name);
      } catch {
      }
    }
    return found;
  }

  function groupByPackage(statusLines, dirs) {
    const groups = new Map();
    for (const line of statusLines) {
      const [status, path] = line.split('\t');
      if (status === undefined || path === undefined || !path.startsWith('packages/')) continue;
      const parts = path.split('/');
      let dir;
      for (let depth = Math.min(parts.length - 1, 5); depth >= 2; depth -= 1) {
        const candidate = parts.slice(0, depth).join('/');
        if (dirs.has(candidate)) {
          dir = candidate;
          break;
        }
      }
      if (dir === undefined) continue;
      const name = dirs.get(dir);
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name).push({ status, file: path.slice(dir.length + 1) });
    }
    return groups;
  }

  const olderDirs = packagesAt(olderTag);
  const newerDirs = packagesAt(newerTag);
  const unknown = only.filter((name) => ![...olderDirs.values(), ...newerDirs.values()].includes(name));
  if (unknown.length > 0) {
    console.error(`kernel-diff: 源码里没有这些包（名字拼错了？）：${unknown.join('、')}`);
    process.exit(2);
  }
  const diff = git(source, ['diff', '--no-renames', '--name-status', olderTag, newerTag, '--', 'packages']);
  if (diff.status !== 0) {
    console.error(`kernel-diff: git diff 失败：${diff.stderr.trim()}`);
    process.exit(2);
  }
  const groups = groupByPackage(diff.stdout.split('\n').filter(Boolean), new Map([...olderDirs, ...newerDirs]));
  const olderNames = new Set(olderDirs.values());
  const newerNames = new Set(newerDirs.values());
  const added = [...newerNames].filter((name) => !olderNames.has(name) && wanted(name)).sort();
  const removed = [...olderNames].filter((name) => !newerNames.has(name) && wanted(name)).sort();

  const changed = [];
  for (const [name, entries] of [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (!wanted(name)) continue;
    const kept = entries.filter((entry) => args.all === true || !entry.file.endsWith('package.json'));
    if (kept.length > 0) changed.push({ name, entries: kept.sort((a, b) => a.file.localeCompare(b.file)) });
  }

  console.log(`kernel-diff: ${olderVersion} → ${newerVersion}（源码 tag ${olderTag} → ${newerTag}）`);
  console.log(`  源码：${source}`);
  if (only.length > 0) console.log(`  只比：${only.join('、')}`);
  if (declaredOnly) console.log(`  只比本仓声明过的 ${declared.size} 个包`);
  console.log(`  包数 ${olderDirs.size} → ${newerDirs.size}；内容有差异的 ${changed.length}，新版新装 ${added.length}，新版没有 ${removed.length}`);
  if (added.length > 0) console.log(`  新版新装：${added.join('、')}`);
  if (removed.length > 0) {
    console.log(`  新版没有：${removed.join('、')}`);
    console.log(`  退役包列表（${removed.length}）：${removed.join('、')}`);
  }
  for (const item of changed) {
    console.log(`\n${item.name}`);
    for (const entry of item.entries) console.log(`  ${entry.status} ${entry.file}`);
  }
  if (changed.length === 0 && added.length === 0 && removed.length === 0) console.log('\npackages/ 下没有差异');
  console.log('\n  package.json 的版本号变动不计（--all 连它一起列）');

  if (listPresets) {
    const presets = git(source, ['diff', '--no-renames', '--name-status', olderTag, newerTag, '--', 'packages/bundle/web-app/presets']);
    const lines = presets.status === 0 ? presets.stdout.split('\n').filter(Boolean) : [];
    const listed = git(source, ['ls-tree', '--name-only', `${newerTag}:packages/bundle/web-app/presets`]);
    const officialCount = listed.status === 0 ? listed.stdout.split('\n').filter((name) => name.endsWith('.patch.yml')).length : 0;
    console.log('\n官方 preset：');
    if (lines.length === 0) console.log(officialCount > 0 ? `  ${officialCount} 份官方 preset 一字未动` : '  官方 preset 均未变动');
    for (const line of lines) {
      const [status, path] = line.split('\t');
      console.log(`  ${status} ${path === undefined ? '' : path.split('/').pop()}`);
    }
  }

  const guidesDiff = git(source, ['diff', '--name-status', '--no-renames', olderTag, newerTag, '--', 'docs/upgrade-guide']);
  if (guidesDiff.status === 0) {
    const guideLines = guidesDiff.stdout.split('\n').filter(Boolean)
      .map((line) => line.split('\t')).filter(([, path]) => path && (path.endsWith('/guide.md') || path.endsWith('/README.md')));
    const guideAdded = guideLines.filter(([status]) => status === 'A').map(([, path]) => path);
    const guideChanged = guideLines.filter(([status]) => status !== 'A').map(([status, path]) => `${status} ${path}`);
    console.log(`\n升级指南（docs/upgrade-guide）${olderVersion} → ${newerVersion}：新增 ${guideAdded.length} 篇、变更/删除 ${guideChanged.length} 项`);
    for (const path of guideAdded) {
      const dirVer = path.split('/')[2] ?? '';
      const ver = dirVer.startsWith('v') ? dirVer.slice(1) : '';
      const inRange = ver !== '' && compareVersions(ver, olderVersion) >= 0 && compareVersions(ver, newerVersion) < 0;
      const isGuide = path.endsWith('/guide.md');
      console.log(`  + ${path}${isGuide && !inRange ? '   ← 不在标准 SemVer 区间目录内，极易漏读！' : ''}`);
    }
    for (const line of guideChanged) console.log(`  ${line}`);
  }

  const outside = git(source, ['diff', '--no-renames', '--name-only', olderTag, newerTag, '--', '.', ':(exclude)packages']);
  const outsidePaths = outside.status === 0 ? outside.stdout.split('\n').filter(Boolean) : [];
  if (outsidePaths.length > 0) {
    console.log(`\npackages/ 之外还有 ${outsidePaths.length} 个文件变动${args['all-paths'] === true ? '' : '（--all-paths 列出来）'}`);
    if (args['all-paths'] === true) for (const path of outsidePaths) console.log(`  ${path}`);
  }
  process.exit(0);
}

const newerVersion = args._[1] ?? kernels[0]?.version;
const find = (version) => kernels.find((kernel) => kernel.version === version);
const older = find(olderVersion);
const newer = newerVersion === undefined ? undefined : find(newerVersion);
for (const [version, kernel] of [[olderVersion, older], [newerVersion, newer]]) {
  if (kernel === undefined) {
    console.error(
      `kernel-diff: 内核 ${version} 没有安装；已装的是 ${kernels.map((entry) => entry.version).join('、') || '（一个都没有）'}\n` +
        '  上一版与这一版的差异看源码 tag：加 --from-source（升级后旧内核通常已经不在了）',
    );
    process.exit(2);
  }
}
if (older.dir === newer.dir && older.pkgDir === newer.pkgDir) {
  console.error(`kernel-diff: 新旧是同一份内核（${olderVersion}）`);
  process.exit(2);
}

function presetsDirOf(kernel) {
  return kernelPresetsDir(kernel);
}

if (listPresets) {
  const olderPresets = presetsDirOf(older);
  const newerPresets = presetsDirOf(newer);
  const names = new Set([
    ...(olderPresets === undefined ? [] : readdirSync(olderPresets)),
    ...(newerPresets === undefined ? [] : readdirSync(newerPresets)),
  ]);
  const moved = [];
  for (const name of [...names].sort()) {
    if (!name.endsWith('.patch.yml')) continue;
    const before = olderPresets === undefined ? undefined : readFileSync(join(olderPresets, name), 'utf8');
    const after = newerPresets === undefined ? undefined : readFileSync(join(newerPresets, name), 'utf8');
    if (before !== after) moved.push(name);
  }
  console.log(`kernel-diff: 官方 preset ${olderVersion} → ${newerVersion}`);
  const presetCount = Math.max(
    ...(olderPresets === undefined ? [0] : [readdirSync(olderPresets).filter((n) => n.endsWith('.patch.yml')).length]),
    ...(newerPresets === undefined ? [0] : [readdirSync(newerPresets).filter((n) => n.endsWith('.patch.yml')).length]),
  );
  if (moved.length === 0) console.log(presetCount > 0 ? `  ${presetCount} 份官方 preset 一字未动` : '  官方 preset 均未变动');
  for (const name of moved) console.log(`  ${name}`);
  process.exit(0);
}

function packagesOf(kernel) {
  const found = new Map();
  const startDir = kernel.pkgDir ?? join(kernel.dir, 'node_modules/@deepseek-ai/dsh');
  const queue = [startDir];
  const visited = new Set();
  while (queue.length > 0) {
    const dir = queue.shift();
    if (visited.has(dir)) continue;
    visited.add(dir);
    let pkg;
    try {
      pkg = readJson(join(dir, 'package.json'));
    } catch {
      continue;
    }
    if (typeof pkg.name === 'string' && !found.has(pkg.name)) found.set(pkg.name, dir);
    for (const dep of Object.keys({ ...pkg.dependencies, ...pkg.optionalDependencies, ...pkg.peerDependencies })) {
      const depDir = resolvePackageDirFrom(dir, dep);
      if (depDir !== undefined && !visited.has(depDir)) queue.push(depDir);
    }
  }
  for (const name of only) {
    if (!found.has(name)) {
      const extra = resolveKernelPackageDir(kernel, name);
      if (extra !== undefined) found.set(name, extra);
    }
  }
  return found;
}

function filesOf(dir, prefix = '') {
  const out = new Map();
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules') continue;
    const path = join(dir, entry.name);
    const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
    let stat;
    try {
      stat = lstatSync(path);
    } catch {
      continue;
    }
    if (stat.isSymbolicLink()) continue;
    if (stat.isDirectory()) {
      for (const [key, value] of filesOf(path, rel)) out.set(key, value);
      continue;
    }
    if (!stat.isFile()) continue;
    out.set(rel, createHash('sha256').update(readFileSync(path)).digest('hex'));
  }
  return out;
}

const olderPackages = packagesOf(older);
const newerPackages = packagesOf(newer);
const depCountOf = (map) => [...map.keys()].filter((name) => name !== '@deepseek-ai/dsh').length;
if (depCountOf(olderPackages) === 0 || depCountOf(newerPackages) === 0) {
  console.error(`kernel-diff: 内核依赖包解析为空（${olderVersion}: ${depCountOf(olderPackages)} 个，${newerVersion}: ${depCountOf(newerPackages)} 个）——拒绝输出假绿结论`);
  process.exit(2);
}
const unknown = only.filter((name) => !newerPackages.has(name) && !olderPackages.has(name));
if (unknown.length > 0) {
  console.error(`kernel-diff: 包仓里没有这些包（名字拼错了？）：${unknown.join('、')}`);
  process.exit(2);
}

const changed = [];
const added = [];
const removed = [];
for (const name of [...newerPackages.keys()].sort()) {
  if (!wanted(name)) continue;
  const before = olderPackages.get(name);
  const after = newerPackages.get(name);
  if (before === undefined) {
    added.push(name);
    continue;
  }
  const filesBefore = filesOf(before);
  const filesAfter = filesOf(after);
  const entries = [];
  for (const [file, hash] of filesAfter) {
    if (file === 'package.json' && args.all !== true) continue;
    if (!filesBefore.has(file)) entries.push(`+ ${file}`);
    else if (filesBefore.get(file) !== hash) entries.push(`M ${file}`);
  }
  for (const file of filesBefore.keys()) {
    if (file === 'package.json' && args.all !== true) continue;
    if (!filesAfter.has(file)) entries.push(`- ${file}`);
  }
  if (entries.length > 0) changed.push({ name, entries: entries.sort() });
}
for (const name of [...olderPackages.keys()].sort()) {
  if (!newerPackages.has(name) && wanted(name)) removed.push(name);
}

console.log(`kernel-diff: ${olderVersion} → ${newerVersion}（已装内核的安装产物）`);
if (only.length > 0) console.log(`  只比：${only.join('、')}`);
if (declaredOnly) console.log(`  只比本仓声明过的 ${declared.size} 个包`);
const outside = [...olderPackages.keys(), ...newerPackages.keys()].filter((name) => !name.startsWith('@deepseek-ai/'));
console.log(`  包数 ${olderPackages.size} → ${newerPackages.size}（第三方 ${outside.length} 个不逐包比）；内容有差异的 ${changed.length}，新版新装 ${added.length}，新版没有 ${removed.length}`);
if (added.length > 0) console.log(`  新版新装：${added.join('、')}`);
if (removed.length > 0) console.log(`  新版没有：${removed.join('、')}`);

for (const item of changed) {
  console.log(`\n${item.name}`);
  for (const entry of item.entries) console.log(`  ${entry}`);
}
if (changed.length === 0 && added.length === 0) console.log('\n没有差异');
