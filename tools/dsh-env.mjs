#!/usr/bin/env node
import { existsSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { dshSourceDir } from './lib/dsh-source.mjs';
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

const args = parseArgs(process.argv.slice(2));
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
  ];
  for (const instance of report.running) {
    lines.push(['运行中实例', `${instance.url ?? '（没有 HTTP 地址）'}\n${' '.repeat(16)}实例日志 ${instance.log}`]);
    if (instance.stale.length > 0) {
      lines.push(['实例产物', `${instance.stale.length} 个包的 lib/ 比实例启动新（宿主半边要重新组合才生效，见 docs/rules/dev-copy.md「生效时机」）`]);
    }
  }
  const columns = (text) => [...text].reduce((sum, char) => sum + (char.codePointAt(0) > 0x2e80 ? 2 : 1), 0);
  const width = Math.max(...lines.map(([label]) => columns(label)));
  for (const [label, value] of lines) {
    console.log(`${label}${' '.repeat(width - columns(label))}  ${value}`);
  }
}
