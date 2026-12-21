#!/usr/bin/env node
import { existsSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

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
const kernel = currentKernel(typeof args.dsh === 'string' ? args.dsh : process.env.DSH_KERNEL_VERSION);
const installed = installedKernels();
const baselines = kernelBaselines(kernel);
const launcher = launcherDir();
const activeProfile = process.env.DSH_PROFILE ?? 'web';
const profile = profiles(home).find((entry) => entry.name === activeProfile);
const running = runningInstances().filter((instance) => instance.profile === activeProfile);
const sourceDir = dshSourceDir(root);
let sourceGit = { head: null, tag: null, ahead: null };
if (sourceDir) {
  const head = git(sourceDir, ['rev-parse', '--short', 'HEAD']);
  const tag = sourceTag(kernel.version);
  const found = git(sourceDir, ['rev-parse', '--verify', '--quiet', 'refs/tags/' + tag]);
  let ahead = null;
  if (head.status === 0 && found.status === 0) {
    const count = git(sourceDir, ['rev-list', '--count', tag + '..HEAD']);
    if (count.status === 0) ahead = Number(count.stdout.trim());
  }
  sourceGit = { head: head.status === 0 ? head.stdout.trim() : null, tag: found.status === 0 ? tag : null, ahead };
}

let sourceGuideExtra = [];
if (sourceDir && sourceGit.tag) {
  const guideDirs = (rev) => git(sourceDir, ['ls-tree', '--name-only', rev + ':docs/upgrade-guide']).stdout
    .split('\n').filter(Boolean);
  const inTag = guideDirs(sourceGit.tag);
  sourceGuideExtra = guideDirs('HEAD').filter((name) => !inTag.includes(name));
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

const report = {
  repo: root,
  dshHome: home,
  profile: activeProfile,
  profileDir: profile?.dir ?? join(home, 'profiles', activeProfile),
  profileExists: profile !== undefined,
  kernelVersion: kernel.version,
  kernelDir: kernel.dir,
  installedKernels: installed.map((entry) => entry.version),
  kernelPkg: join(kernel.dir, 'node_modules/@deepseek-ai/dsh/package.json'),
  kernelReal: realpathSync(join(kernel.dir, 'node_modules/@deepseek-ai/dsh')),
  kernelStore: join(kernel.dir, 'node_modules/.pnpm'),
  kernelPresetsDir: kernelPresetsDir(kernel) ?? null,
  dshBin: kernel.bin,
  dshBinExists: existsSync(kernel.bin),
  baselines,
  launcherDir: launcher ?? null,
  sourceDir: sourceDir ?? null,
  sourceHead: sourceGit.head,
  sourceTag: sourceGit.tag,
  sourceAhead: sourceGit.ahead,
  sourceGuideExtra,
  running: running.map((instance) => ({
    url: instanceOrigin(instance.url),
    log: instance.logPath,
    startedAt: instance.startedAt ?? null,
    stale: stalePackages(instance),
  })),
};

if (args.json === true) {
  console.log(JSON.stringify(report, null, 2));
} else {
  const lines = [
    ['仓库根', report.repo],
    ['DSH_HOME', report.dshHome],
    ['profile', `${report.profile}${report.profileExists ? '' : '（不存在）'} → ${report.profileDir}`],
    ['内核', `${report.kernelVersion}（${report.kernelDir}）`],
    ['已装内核', report.installedKernels.map((version) => (version === report.kernelVersion ? `${version} ← 在用` : version)).join('、')],
    ['内核实现', report.kernelReal],
    ['内核包仓', report.kernelStore],
    ['官方 preset', report.kernelPresetsDir ?? '（这台机器没装 @deepseek-ai/dsh-web-app）'],
    ['dsh 二进制', `${report.dshBin}${report.dshBinExists ? '' : '（不存在）'}`],
    ['内核对齐目标', `engines.dsh >=${report.baselines.dsh} · cordis ${report.baselines.cordis ?? '（内核未声明）'} · schemastery ${report.baselines.schemastery ?? '（内核未声明）'}`],
    ['启动器', report.launcherDir ?? '（找不到）'],
    ['DSH 源码', report.sourceDir ?? '（找不到：默认找仓库同级的 ../github/deepseek-harness，或设 DSH_SOURCE）'],
    ['DSH 源码状态', !report.sourceDir ? '（源码目录不存在）' : report.sourceTag ? (report.sourceHead + (report.sourceAhead > 0 ? '；HEAD 比 ' + report.sourceTag + ' 多 ' + report.sourceAhead + ' 个提交——读运行版本用 git show ' + report.sourceTag + ':<路径> 或已安装内核' : '；HEAD 与 ' + report.sourceTag + ' 对齐')) : 'HEAD ' + report.sourceHead + '；找不到 dsh-v' + report.kernelVersion + ' tag——不能当该版本源码读'],
    ['源码指南', !report.sourceTag ? '（没有源码 tag，不比较）' : report.sourceGuideExtra.length > 0 ? 'HEAD 比 ' + report.sourceTag + ' 多 ' + report.sourceGuideExtra.join('、') + ' —— post-tag 指南，不当本次升级依据；按 tag 的 docs/upgrade-guide 读' : '与 ' + report.sourceTag + ' 的 docs/upgrade-guide 对齐'],
  ];
  for (const instance of report.running) {
    lines.push(['运行中实例', `${instance.url ?? '（没有 HTTP 地址）'}\n${' '.repeat(16)}实例日志 ${instance.log}`]);
    if (instance.stale.length > 0) {
      lines.push(['实例产物', `${instance.stale.length} 个包的 lib/ 比实例启动新（宿主半边需在插件管理器重组 profile 才生效）`]);
    }
  }
  const columns = (text) => [...text].reduce((sum, char) => sum + (char.codePointAt(0) > 0x2e80 ? 2 : 1), 0);
  const width = Math.max(...lines.map(([label]) => columns(label)));
  for (const [label, value] of lines) {
    console.log(`${label}${' '.repeat(width - columns(label))}  ${value}`);
  }
}
