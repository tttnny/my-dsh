#!/usr/bin/env node
import { existsSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';

import { dshSourceDir, git, sourceTag } from './lib/dsh-source.mjs';
import {
  currentKernel,
  devCopyState,
  dshHome,
  installedKernels,
  kernelBaselines,
  kernelPresetsDir,
  launcherDir,
  listPackages,
  profiles,
  repoRoot,
  runningInstances,
} from './lib/repo.mjs';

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

const USAGE = `用法：node tools/dsh-env.mjs [选项]

诊断仓库与 DSH 运行环境：DSH_HOME、profile、内核、源码与运行实例。

选项：
  -h, --help      显示本帮助并退出
  --dsh <版本>    按指定内核版本诊断（未安装会报错）
  --json          输出 JSON

只读：读环境变量、DSH_HOME、内核安装目录与 git 状态，不写文件、不联网。`;

const argv = process.argv.slice(2);
if (argv.includes('--help') || argv.includes('-h')) {
  console.log(USAGE);
  process.exit(0);
}

const args = parseArgs(argv);
const knownOptions = new Set(['dsh', 'json']);
for (const key of Object.keys(args)) {
  if (knownOptions.has(key)) continue;
  console.error(`dsh-env: 认不得的参数 --${key}；用 --help 看用法`);
  process.exit(2);
}
const root = repoRoot(resolve(join(import.meta.dirname, '..')));
const home = dshHome();
let kernel;
try {
  kernel = currentKernel(typeof args.dsh === 'string' ? args.dsh : process.env.DSH_KERNEL_VERSION);
} catch (error) {
  console.error(`dsh-env: ${error.message}`);
  process.exit(1);
}
const installed = installedKernels();
const baselines = kernelBaselines(kernel);
const launcher = launcherDir();
const activeProfile = process.env.DSH_PROFILE ?? 'web';
const profile = profiles(home).find((entry) => entry.name === activeProfile);
const running = runningInstances().filter((instance) => instance.profile === activeProfile);
const sourceDir = dshSourceDir(root);

function findPnpmStore(pkgDir) {
  for (let cur = pkgDir; ; cur = join(cur, '..')) {
    const candidates = basename(cur) === 'node_modules' ? [join(cur, '.pnpm')] : [join(cur, 'node_modules/.pnpm')];
    for (const candidate of candidates) {
      try {
        if (statSync(candidate).isDirectory()) return candidate;
      } catch {
      }
    }
    if (resolve(cur, '..') === resolve(cur)) break;
  }
  return null;
}

function computeSourceState(dir, tag) {
  if (!dir) return { git: { head: null, tag: null, ahead: null }, added: [], topDirs: [], guideOk: false };
  const head = git(dir, ['rev-parse', '--short', 'HEAD']);
  const headFull = git(dir, ['rev-parse', 'HEAD']);
  const tagCommit = git(dir, ['rev-parse', '--verify', '--quiet', tag + '^{commit}']);
  let ahead = null;
  let behind = null;
  let diverged = false;
  if (headFull.status === 0 && tagCommit.status === 0) {
    const lr = git(dir, ['rev-list', '--left-right', '--count', `${tag}...HEAD`]);
    if (lr.status === 0) {
      const [l, r] = lr.stdout.trim().split(/\s+/u).map(Number);
      if (Number.isFinite(l) && Number.isFinite(r)) {
        behind = l;
        ahead = r;
        diverged = ahead > 0 && behind > 0;
      }
    }
  }
  const gitState = {
    head: head.status === 0 ? head.stdout.trim() : null,
    headSha: headFull.status === 0 ? headFull.stdout.trim() : null,
    tag: tagCommit.status === 0 ? tag : null,
    tagSha: tagCommit.status === 0 ? tagCommit.stdout.trim() : null,
    ahead,
    behind,
    diverged,
  };
  if (!gitState.tag) return { git: gitState, added: [], topDirs: [], guideOk: false };
  const lsTag = git(dir, ['ls-tree', '--name-only', tag + ':docs/upgrade-guide']);
  const lsHead = git(dir, ['ls-tree', '--name-only', 'HEAD:docs/upgrade-guide']);
  const topDirs = lsTag.status === 0 && lsHead.status === 0
    ? lsHead.stdout.split('\n').filter(Boolean).filter((name) => !lsTag.stdout.split('\n').includes(name))
    : [];
  const diff = git(dir, ['diff', '--name-status', '--no-renames', tag, 'HEAD', '--', 'docs/upgrade-guide']);
  if (diff.status !== 0) return { git: gitState, added: [], topDirs, guideOk: false };
  const added = diff.stdout.split('\n').filter(Boolean).map((line) => line.split('\t'))
    .filter(([status, path]) => status === 'A' && path && path.endsWith('/guide.md')).map(([, path]) => path);
  return { git: gitState, added, topDirs, guideOk: true };
}

function newestMtime(dir) {
  let newest = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    newest = Math.max(newest, entry.isDirectory() ? newestMtime(path) : statSync(path).mtimeMs);
  }
  return newest;
}

function stalePackages(instance) {
  if (instance.startedAt === undefined || profile === undefined) return [];
  return listPackages(root)
    .filter((entry) => devCopyState(profile.dir, entry.name).state === 'link')
    .filter((entry) => {
      const lib = join(entry.dir, 'lib');
      return existsSync(lib) && newestMtime(lib) > instance.startedAt;
    })
    .map((entry) => entry.rel);
}

function instanceOrigin(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : null;
  } catch {
    return null;
  }
}

const sourceState = computeSourceState(sourceDir, sourceTag(kernel.version));
const sourceGit = sourceState.git;
const store = findPnpmStore(kernel.pkgDir);

const report = {
  repo: root,
  dshHome: home,
  profile: activeProfile,
  profileDir: profile?.dir ?? join(home, 'profiles', activeProfile),
  profileExists: profile !== undefined,
  kernelVersion: kernel.version,
  kernelDir: kernel.dir,
  kernelPkgDir: kernel.pkgDir,
  installedKernels: installed.map((entry) => entry.version),
  kernelPkg: join(kernel.pkgDir, 'package.json'),
  kernelReal: realpathSync(kernel.pkgDir),
  kernelStore: store,
  kernelPresetsDir: kernelPresetsDir(kernel) ?? null,
  dshBin: kernel.bin,
  dshBinExists: existsSync(kernel.bin),
  baselines,
  launcherDir: launcher ?? null,
  sourceDir: sourceDir ?? null,
  sourceHead: sourceGit.head,
  sourceTag: sourceGit.tag,
  sourceAhead: sourceGit.ahead,
  sourceBehind: sourceGit.behind ?? null,
  sourceDiverged: sourceGit.diverged ?? false,
  sourceHeadSha: sourceGit.headSha ?? null,
  sourceTagSha: sourceGit.tagSha ?? null,
  sourceGuideExtra: sourceState.topDirs,
  sourceGuideAddedFiles: sourceState.added,
  running: running.map((instance) => ({
    url: instanceOrigin(instance.url),
    log: instance.logPath,
    startedAt: instance.startedAt ?? null,
    stale: stalePackages(instance),
  })),
};

function sourceStatusText(r) {
  if (!r.sourceDir) return '（源码目录不存在）';
  if (!r.sourceTag) return 'HEAD ' + r.sourceHead + '；找不到 dsh-v' + r.kernelVersion + ' tag——不能当该版本源码读';
  if (r.sourceAhead === null || r.sourceBehind === null) return r.sourceHead + '；无法计算与 ' + r.sourceTag + ' 的提交差异';
  if (r.sourceAhead === 0 && r.sourceBehind === 0) {
    if (r.sourceHeadSha && r.sourceHeadSha === r.sourceTagSha) return r.sourceHead + '；HEAD 与 ' + r.sourceTag + ' 指向同一提交';
    return r.sourceHead + '；HEAD 与 ' + r.sourceTag + ' 无相互独有提交（不同 SHA）';
  }
  if (r.sourceBehind > 0 && r.sourceAhead === 0) return r.sourceHead + '；HEAD 落后于 ' + r.sourceTag + ' 共 ' + r.sourceBehind + ' 个提交——读运行版本请用 git show ' + r.sourceTag + ':<路径>';
  if (r.sourceAhead > 0 && r.sourceBehind === 0) return r.sourceHead + '；HEAD 比 ' + r.sourceTag + ' 多 ' + r.sourceAhead + ' 个提交——读运行版本请用 git show ' + r.sourceTag + ':<路径> 或已安装内核';
  return r.sourceHead + '；HEAD 与 ' + r.sourceTag + ' 已分叉（HEAD 独有 ' + r.sourceAhead + '、tag 侧独有 ' + r.sourceBehind + '）';
}

function sourceGuideText(r) {
  if (!r.sourceTag) return '（没有源码 tag，不比较）';
  if (r.sourceGuideAddedFiles.length > 0) {
    const sample = r.sourceGuideAddedFiles.slice(0, 3).map((p) => p.split('/').slice(2, 4).join('/')).join('、');
    return `HEAD 比 ${r.sourceTag} 在 docs/upgrade-guide 新增 ${r.sourceGuideAddedFiles.length} 篇指南（如 ${sample}）。若目标为未发布 checkout，请按 upgrading.md rule 5 对照目标代码核实是否已生效`;
  }
  return `docs/upgrade-guide 与 ${r.sourceTag} 无文件级新增`;
}

if (args.json === true) {
  console.log(JSON.stringify(report, null, 2));
} else {
  const lines = [
    ['仓库根', report.repo],
    ['DSH_HOME', report.dshHome],
    ['profile', `${report.profile}${report.profileExists ? '' : '（不存在）'} → ${report.profileDir}`],
    ['内核', `${report.kernelVersion}（${report.kernelPkgDir}）`],
    ['已装内核', report.installedKernels.map((version) => (version === report.kernelVersion ? `${version} ← 在用` : version)).join('、') || '（无）'],
    ['内核实现', report.kernelReal],
    ['内核包仓', report.kernelStore ?? '（非 pnpm 布局（npm node_modules））'],
    ['官方 preset', report.kernelPresetsDir ?? '（这台机器没装 @deepseek-ai/dsh-web-app）'],
    ['dsh 二进制', `${report.dshBin}${report.dshBinExists ? '' : '（不存在）'}`],
    ['内核对齐目标', `engines.dsh ^${report.baselines.dsh} · cordis ${report.baselines.cordis ?? '（内核未声明）'} · schemastery ${report.baselines.schemastery ?? '（内核未声明）'}`],
    ['启动器', report.launcherDir ?? '（找不到）'],
    ['DSH 源码', report.sourceDir ?? '（找不到：默认找仓库同级的 ../github/deepseek-harness，或设 DSH_SOURCE）'],
    ['DSH 源码状态', sourceStatusText(report)],
    ['源码指南', sourceGuideText(report)],
  ];
  for (const instance of report.running) {
    lines.push(['运行中实例', `${instance.url ?? '（没有 HTTP 地址）'}\n${' '.repeat(16)}实例日志 ${instance.log}`]);
    if (instance.startedAt === null) {
      lines.push(['实例产物', '无法确认实例本次启动时间，跳过新旧判断']);
    } else if (instance.stale.length > 0) {
      lines.push(['实例产物', `${instance.stale.length} 个包的 lib/ 比实例启动新（宿主半边需在插件管理器重组 profile 才生效）`]);
    }
  }
  const columns = (text) => [...text].reduce((sum, char) => sum + (char.codePointAt(0) > 0x2e80 ? 2 : 1), 0);
  const width = Math.max(...lines.map(([label]) => columns(label)));
  for (const [label, value] of lines) {
    console.log(`${label}${' '.repeat(width - columns(label))}  ${value}`);
  }
}
