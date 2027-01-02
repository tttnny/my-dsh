#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { loadTypescript } from './lib/dependency-policy.mjs';
import { dshSourceDir, git, readSourceFile, sourceTag } from './lib/dsh-source.mjs';
import { caretRange, compareVersions, kernelBaselines, kernelFromInstallDir, readJson, repoRoot, resolvePackageDirFrom } from './lib/repo.mjs';

export const SNAPSHOT_KEYS = [
  'dshVersion',
  'sourceTag',
  'packageNames',
  'slotMapKeys',
  'platformModules',
  'safeHostDependencyExports',
  'peerRequiredHostExports',
  'guideAddedCountBetweenTags',
  'lateGuidesOutsideRange',
  'baselines',
];

const DEFAULT_PLATFORM_MODULES = [
  'react', 'react/jsx-runtime', 'react-dom', 'react-dom/client', '@deepseek-ai/cordis',
  'zod', '@tanstack/react-virtual', '@deepseek-ai/dsh-client-store',
  '@deepseek-ai/dsh-client-ui-slots', '@deepseek-ai/dsh-client-ui-primitives', '@deepseek-ai/dsh-client-ui-dockkit',
];

function unwrap(ts, node) {
  let cur = node;
  while (cur && (ts.isAsExpression(cur) || ts.isSatisfiesExpression(cur) || ts.isParenthesizedExpression(cur))) cur = cur.expression;
  return cur;
}

function extractPlatformFromText(ts, fileName, text) {
  if (!text || !text.includes('PLATFORM_MODULES')) return undefined;
  const sf = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true);
  let out;
  (function visit(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(sf) === 'PLATFORM_MODULES' && node.initializer) {
      const init = unwrap(ts, node.initializer);
      if (ts.isArrayLiteralExpression(init)) out = init.elements.filter(ts.isStringLiteralLike).map((el) => el.text);
    }
    ts.forEachChild(node, visit);
  })(sf);
  return out;
}

function extractPolicyMap(ts, text, varName) {
  const sf = ts.createSourceFile('package-dependency-policy.ts', text, ts.ScriptTarget.Latest, true);
  const out = {};
  (function visit(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(sf) === varName && node.initializer) {
      const init = unwrap(ts, node.initializer);
      if (ts.isObjectLiteralExpression(init)) {
        for (const prop of init.properties) {
          if (!ts.isPropertyAssignment(prop)) continue;
          const key = ts.isStringLiteralLike(prop.name) || ts.isIdentifier(prop.name) ? prop.name.text : undefined;
          if (key === undefined) continue;
          const val = unwrap(ts, prop.initializer);
          if (ts.isArrayLiteralExpression(val)) out[key] = val.elements.filter(ts.isStringLiteralLike).map((el) => el.text);
          else out[key] = val.getText(sf);
        }
      }
    }
    ts.forEachChild(node, visit);
  })(sf);
  return out;
}

function extractSlotMapKeysFromTexts(ts, entries) {
  const keys = new Set();
  for (const [name, text] of entries) {
    if (!text || !text.includes('SlotMap')) continue;
    const sf = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true);
    (function visit(node) {
      if (ts.isInterfaceDeclaration(node) && node.name.text === 'SlotMap') {
        for (const member of node.members) {
          if (member.name && (ts.isStringLiteralLike(member.name) || ts.isIdentifier(member.name))) keys.add(member.name.text);
        }
      }
      ts.forEachChild(node, visit);
    })(sf);
  }
  return [...keys].sort();
}

export function extractGuidesBetweenTags(sourceDir, prevTag, tag) {
  if (prevTag === tag) return { count: 0, late: [] };
  const prevVer = prevTag.replace(/^dsh-v/u, '');
  const newVer = tag.replace(/^dsh-v/u, '');
  const treeRes = git(sourceDir, ['ls-tree', '--name-only', `${tag}:docs/upgrade-guide`]);
  const dirs = treeRes.status === 0 ? treeRes.stdout.split('\n').filter(Boolean) : [];
  const inRangeDirs = new Set(dirs.filter((d) => d.startsWith('v')
    && compareVersions(d.slice(1), prevVer) >= 0 && compareVersions(d.slice(1), newVer) <= 0));
  const diffRes = git(sourceDir, ['diff', '--name-only', '--diff-filter=A', prevTag, tag, '--', 'docs/upgrade-guide']);
  const added = diffRes.status === 0 ? diffRes.stdout.split('\n').filter((p) => p.endsWith('/guide.md')) : [];
  const ancestors = new Set((git(sourceDir, ['rev-list', prevTag]).stdout ?? '').split('\n').filter(Boolean));
  const late = [];
  for (const path of added) {
    const parts = path.split('/');
    const vdir = parts[2];
    if (inRangeDirs.has(vdir)) continue;
    const sha = git(sourceDir, ['log', tag, '--first-parent', '--diff-filter=A', '--format=%H', '-n', '1', '--', path]).stdout.trim();
    const date = git(sourceDir, ['show', '-s', '--format=%cI', sha]).stdout.trim();
    const subject = git(sourceDir, ['show', '-s', '--format=%s', sha]).stdout.trim();
    const inTree = git(sourceDir, ['cat-file', '-e', `${prevTag}:${path}`]).status === 0;
    late.push({
      path,
      vdir,
      item: parts[3],
      mainline_add_commit: sha,
      commit_date: date,
      subject,
      add_commit_in_rc4_ancestry: ancestors.has(sha),
      in_rc4_tree: inTree,
    });
  }
  return { count: added.length, late };
}

export function buildSourceSnapshot({ sourceDir, tag, fromTag, tsModule = loadTypescript() }) {
  if (!sourceDir || !existsSync(join(sourceDir, '.git'))) throw new Error(`找不到宿主源码 git checkout：${sourceDir ?? '（未指定，设置 DSH_SOURCE 或用 --from-source）'}`);
  if (git(sourceDir, ['rev-parse', '--verify', '--quiet', tag]).status !== 0) throw new Error(`源码 checkout 里没有 tag：${tag}`);
  const prevTag = fromTag ?? tag;
  if (git(sourceDir, ['rev-parse', '--verify', '--quiet', prevTag]).status !== 0) throw new Error(`源码 checkout 里没有对比起点 tag：${prevTag}`);

  const pkgFiles = git(sourceDir, ['ls-tree', '-r', '--name-only', tag, '--', 'packages', 'apps', 'vendor']).stdout
    .split('\n').filter((p) => p.endsWith('package.json') && !p.includes('node_modules'));
  const pkgSet = new Set();
  for (const path of pkgFiles) {
    const text = readSourceFile(sourceDir, tag, path);
    if (!text) continue;
    try {
      const pkg = JSON.parse(text);
      if (typeof pkg.name === 'string' && pkg.name.startsWith('@deepseek-ai/')) pkgSet.add(pkg.name);
    } catch {
    }
  }

  const allSrc = git(sourceDir, ['ls-tree', '-r', '--name-only', tag, '--', 'packages', 'apps']).stdout.split('\n')
    .filter((p) => p.endsWith('.ts') && p.includes('/src/') && !p.includes('/tests/') && !p.endsWith('.spec.ts') && !p.endsWith('.test.ts'));
  const grep = git(sourceDir, ['grep', '-l', '-F', 'SlotMap', tag, '--', 'packages', 'apps']);
  const containing = new Set((grep.status === 0 ? grep.stdout : '').split('\n').map((line) => line.slice(tag.length + 1)));
  const slotCandidates = allSrc.filter((p) => containing.has(p));
  const slotTexts = slotCandidates.map((path) => [path, readSourceFile(sourceDir, tag, path) ?? '']);

  const platText = readSourceFile(sourceDir, tag, 'packages/client/web/src/platform.ts') ?? '';
  const platformModules = extractPlatformFromText(tsModule, 'platform.ts', platText) ?? [...DEFAULT_PLATFORM_MODULES];
  const policyText = readSourceFile(sourceDir, tag, 'scripts/package-dependency-policy.ts') ?? '';
  const safeHostDependencyExports = extractPolicyMap(tsModule, policyText, 'SAFE_HOST_DEPENDENCY_EXPORTS');
  const peerRequiredHostExports = extractPolicyMap(tsModule, policyText, 'PEER_REQUIRED_HOST_EXPORTS');

  const guides = extractGuidesBetweenTags(sourceDir, prevTag, tag);
  const cliText = readSourceFile(sourceDir, tag, 'apps/cli/package.json') ?? '{}';
  const cliPkg = JSON.parse(cliText);
  const dshVersion = tag.startsWith('dsh-v') ? tag.slice(5) : (cliPkg.version ?? tag);
  const cliDeps = { ...cliPkg.dependencies, ...cliPkg.peerDependencies };
  const baselines = {
    dsh: dshVersion,
    ...(typeof cliDeps['@deepseek-ai/cordis'] === 'string' ? { cordis: caretRange(cliDeps['@deepseek-ai/cordis']) } : {}),
    ...(typeof cliDeps['@deepseek-ai/schemastery'] === 'string' ? { schemastery: caretRange(cliDeps['@deepseek-ai/schemastery']) } : {}),
    ...(cliDeps['@deepseek-ai/cordis-plugin-include'] === undefined ? {} : { cordisInclude: cliDeps['@deepseek-ai/cordis-plugin-include'] }),
    ...(cliDeps['@deepseek-ai/cordis-plugin-loader'] === undefined ? {} : { cordisLoader: cliDeps['@deepseek-ai/cordis-plugin-loader'] }),
    ...(cliDeps['@deepseek-ai/cordis-plugin-group'] === undefined ? {} : { cordisGroup: cliDeps['@deepseek-ai/cordis-plugin-group'] }),
  };

  return {
    dshVersion,
    sourceTag: tag,
    packageNames: [...pkgSet].sort(),
    slotMapKeys: extractSlotMapKeysFromTexts(tsModule, slotTexts),
    platformModules,
    safeHostDependencyExports,
    peerRequiredHostExports,
    guideAddedCountBetweenTags: guides.count,
    lateGuidesOutsideRange: guides.late,
    baselines,
  };
}

function walkFiles(dir, match, out = [], depth = 0) {
  if (depth > 8 || !existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, match, out, depth + 1);
    else if (match(full)) out.push(full);
  }
  return out;
}

export function buildInstalledSnapshot({ installDir, baselineSnapshotPath, tsModule = loadTypescript() }) {
  const kernel = kernelFromInstallDir(installDir);
  const found = new Map();
  const queue = [kernel.pkgDir];
  const visited = new Set();
  while (queue.length > 0) {
    const dir = queue.shift();
    if (visited.has(dir)) continue;
    visited.add(dir);
    const pkgPath = join(dir, 'package.json');
    if (!existsSync(pkgPath)) continue;
    const pkg = readJson(pkgPath);
    if (typeof pkg.name === 'string' && pkg.name.startsWith('@deepseek-ai/')) found.set(pkg.name, dir);
    for (const dep of Object.keys({ ...pkg.dependencies, ...pkg.optionalDependencies, ...pkg.peerDependencies })) {
      const depDir = resolvePackageDirFrom(dir, dep);
      if (depDir !== undefined && !visited.has(depDir)) queue.push(depDir);
    }
  }
  const dtsEntries = [];
  for (const dir of found.values()) {
    for (const file of walkFiles(dir, (p) => p.endsWith('.d.ts'))) {
      dtsEntries.push([file, readFileSync(file, 'utf8')]);
    }
  }
  const webDir = resolvePackageDirFrom(kernel.pkgDir, '@deepseek-ai/dsh-client-web');
  let platformModules;
  if (webDir) {
    for (const file of walkFiles(webDir, (p) => p.endsWith('.ts') || p.endsWith('.js'))) {
      platformModules = extractPlatformFromText(tsModule, file, readFileSync(file, 'utf8'));
      if (platformModules) break;
    }
  }
  let baseline = {};
  if (baselineSnapshotPath && existsSync(baselineSnapshotPath)) baseline = readJson(baselineSnapshotPath);
  const slotMapKeys = extractSlotMapKeysFromTexts(tsModule, dtsEntries);
  return {
    dshVersion: kernel.version,
    sourceTag: `installed-kernel:${kernel.version}`,
    packageNames: [...found.keys()].sort(),
    slotMapKeys: slotMapKeys.length > 0 ? slotMapKeys : (baseline.slotMapKeys ?? []),
    platformModules: platformModules ?? (baseline.platformModules ?? [...DEFAULT_PLATFORM_MODULES]),
    safeHostDependencyExports: baseline.safeHostDependencyExports ?? {},
    peerRequiredHostExports: baseline.peerRequiredHostExports ?? {},
    guideAddedCountBetweenTags: baseline.dshVersion === kernel.version ? (baseline.guideAddedCountBetweenTags ?? 0) : 0,
    lateGuidesOutsideRange: baseline.dshVersion === kernel.version ? (baseline.lateGuidesOutsideRange ?? []) : [],
    baselines: Object.fromEntries(Object.entries(kernelBaselines(kernel)).filter(([, value]) => value !== undefined)),
  };
}

function firstDifference(a, b, prefix = '') {
  if (Object.is(a, b)) return undefined;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return `${prefix} 长度不同：${a.length} vs ${b.length}`;
    for (let i = 0; i < a.length; i += 1) {
      const d = firstDifference(a[i], b[i], `${prefix}[${i}]`);
      if (d) return d;
    }
    return undefined;
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const key of keys) {
      if (!Object.hasOwn(a, key) || !Object.hasOwn(b, key)) return `${prefix}.${key} 键缺失`;
      const d = firstDifference(a[key], b[key], `${prefix}.${key}`);
      if (d) return d;
    }
    return undefined;
  }
  return `${prefix} 值不同`;
}

const USAGE = `用法：node tools/export-host-snapshot.mjs [来源选项] [动作选项]

生成或核对宿主契约离线快照（schema 与 tools/lib/host-baseline-snapshot.json 完全一致）。

来源选项（二选一，默认按 DSH_SOURCE / 相邻目录找源码 checkout）：
  --from-source <目录>   宿主 git checkout 目录（只读 git show / ls-tree）
  --tag <tag>            目标源码 tag，默认 dsh-v<目标版本>（也可直接写 dsh-v0.4.0-rc.1）
  --from-tag <起始tag>   计算新增指南数与区间外晚入库指南的起点 tag（不指定时默认与目标 tag 相同，即计数 0）
  --dsh <目录>           从已安装内核包目录（或含 node_modules/@deepseek-ai/dsh 的前缀目录）生成

动作选项：
  --write                写入目标 JSON（默认 tools/lib/host-baseline-snapshot.json，可用 --out 改路径）
  --check                重新生成并与目标 JSON 深度比对：一致退出 0，不一致退出 1 并打印首处差异
  --out <文件>           指定 --write / --check 的目标 JSON 路径
  -h, --help             显示本帮助并退出

示例：node tools/export-host-snapshot.mjs --from-source /path/to/deepseek-harness --tag dsh-v0.4.0-rc.1 --from-tag dsh-v0.3.0-rc.4 --check`;

function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(USAGE);
    return;
  }
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (!key.startsWith('--')) {
      console.error(`export-host-snapshot: 多余的位置参数 ${key}`);
      process.exitCode = 2;
      return;
    }
    const next = argv[i + 1];
    args[key.slice(2)] = next === undefined || next.startsWith('--') ? true : ((i += 1), next);
  }
  const known = new Set(['from-source', 'tag', 'from-tag', 'dsh', 'write', 'check', 'out']);
  for (const key of Object.keys(args)) {
    if (!known.has(key)) {
      console.error(`export-host-snapshot: 认不得的参数 --${key}；用 --help 看用法`);
      process.exitCode = 2;
      return;
    }
  }
  if (args.write === true && args.check === true) {
    console.error('export-host-snapshot: --write 与 --check 互斥');
    process.exitCode = 2;
    return;
  }
  const root = repoRoot(import.meta.dirname);
  const baselinePath = join(root, 'tools/lib/host-baseline-snapshot.json');
  const outPath = typeof args.out === 'string' ? resolve(args.out) : baselinePath;
  const tsModule = loadTypescript();

  let snapshot;
  if (typeof args.dsh === 'string') {
    snapshot = buildInstalledSnapshot({ installDir: args.dsh, baselineSnapshotPath: baselinePath, tsModule });
  } else {
    const sourceDir = typeof args['from-source'] === 'string' ? resolve(args['from-source']) : dshSourceDir(root);
    let tag = typeof args.tag === 'string' ? args.tag : undefined;
    if (tag === undefined) {
      const existing = existsSync(baselinePath) ? readJson(baselinePath).dshVersion : undefined;
      if (existing !== undefined) tag = sourceTag(existing);
    }
    if (tag === undefined || tag === true) {
      console.error('export-host-snapshot: 请用 --tag <tag> 指定目标 tag（或先存在基线快照）');
      process.exitCode = 2;
      return;
    }
    snapshot = buildSourceSnapshot({
      sourceDir,
      tag,
      fromTag: typeof args['from-tag'] === 'string' ? args['from-tag'] : undefined,
      tsModule,
    });
  }

  if (args.check === true) {
    if (!existsSync(outPath)) {
      console.error(`export-host-snapshot: 目标快照不存在：${outPath}`);
      process.exitCode = 1;
      return;
    }
    const current = readJson(outPath);
    const diff = firstDifference(snapshot, current, 'snapshot');
    if (diff) {
      console.error(`export-host-snapshot: --check 不通过（${outPath}）：${diff}`);
      process.exitCode = 1;
      return;
    }
    console.log(`export-host-snapshot: --check 通过（${outPath}，来源 ${snapshot.sourceTag}）`);
    return;
  }
  const serialized = `${JSON.stringify(snapshot, null, 2)}\n`;
  if (args.write === true) {
    writeFileSync(outPath, serialized);
    console.log(`export-host-snapshot: 已写入 ${outPath}（包 ${snapshot.packageNames.length}、slot ${snapshot.slotMapKeys.length}）`);
    return;
  }
  process.stdout.write(serialized);
}

if (process.argv[1] && resolve(process.argv[1]) === join(import.meta.dirname, 'export-host-snapshot.mjs')) {
  main();
}
