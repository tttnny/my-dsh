#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readdirSync, readlinkSync, realpathSync, unlinkSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';

import { DEV_PROFILE, devCopyState, dshHome, listPackages, profiles, repoRoot } from './lib/repo.mjs';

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

const USAGE = `用法：node tools/dev-link.mjs [选项]

检查（--write 时修复）开发 profile 里指向仓库的插件软链。

选项：
  -h, --help              显示本帮助并退出
  --write                 修复：重连软链、删孤儿软链（只用于开发 profile ${DEV_PROFILE}）
  --package <包>          只查或只修这个包：包名或 plugins/、presets/ 下的目录名
  --profile <名字>        只查这个 profile，默认 ${DEV_PROFILE}
  --all-profiles          查所有 profile（只读）
  --home <目录>           DSH_HOME，默认 ~/.dsh
  --json                  输出 JSON

会写文件：--write 时改 profile 的 node_modules 软链并跑 pnpm add；不加 --write 只读。`;

const argv = process.argv.slice(2);
if (argv.includes('--help') || argv.includes('-h')) {
  console.log(USAGE);
  process.exit(0);
}

const args = parseArgs(argv);
const knownOptions = new Set(['write', 'package', 'profile', 'all-profiles', 'home', 'json']);
for (const key of Object.keys(args)) {
  if (knownOptions.has(key)) continue;
  console.error(`dev-link: 认不得的参数 --${key}；用 --help 看用法`);
  process.exit(2);
}
const root = repoRoot(resolve(join(import.meta.dirname, '..')));
const write = args.write === true;
const onlyProfile = typeof args.profile === 'string'
  ? args.profile
  : (args['all-profiles'] === true ? undefined : DEV_PROFILE);
if (write && (onlyProfile !== DEV_PROFILE || args['all-profiles'] === true)) {
  console.error(`dev-link: --write 只用于开发 profile ${DEV_PROFILE}。使用 --profile 或 --all-profiles 只读检查其他 profile。`);
  process.exit(2);
}
const home = typeof args.home === 'string' ? resolve(args.home) : dshHome();
if (args.package === true) {
  console.error('dev-link: --package 需要包名或目录名');
  process.exit(2);
}
const onlyPackage = args.package;

let packages = listPackages(root);
if (onlyPackage !== undefined) {
  packages = packages.filter((entry) => entry.name === onlyPackage || entry.rel === `plugins/${onlyPackage}` || entry.rel === `presets/${onlyPackage}`);
  if (packages.length === 0) {
    console.error(`dev-link: 认不出这个包：${onlyPackage}`);
    process.exit(2);
  }
}
const packageNames = onlyPackage === undefined ? undefined : new Set(packages.map((entry) => entry.name));
let list = profiles(home);
if (onlyProfile !== undefined) list = list.filter((profile) => profile.name === onlyProfile);
if (list.length === 0) {
  console.error(`dev-link: ${home}/profiles 下没有${onlyProfile === undefined ? '' : ` ${onlyProfile}`} profile${onlyProfile === undefined ? '' : '（默认只查开发 profile，查全部加 --all-profiles）'}`);
  process.exit(2);
}

function inspect(profile, entry) {
  const short = entry.name.split('/')[1];
  const declared = profile.pkg.dependencies?.[entry.name];
  const bundles = profile.pkg.dsh?.profile?.bundles ?? [];
  const state = devCopyState(profile.dir, entry.name);
  const problems = [];
  if (declared === undefined && state.state === 'missing') {
    return { profile: profile.name, package: entry.name, state: 'absent', declared, problems };
  }
  if (state.state === 'missing') problems.push(`profile 的 dependencies 里写着 ${declared}，node_modules 里却没有这个包`);
  if (state.state === 'materialized' && profile.name === DEV_PROFILE) {
    problems.push(`开发副本被物化成 registry 版本（${state.version ?? '版本不明'}）${declared === undefined ? '' : `，spec 现在是 ${declared}`}——不再跟随仓库`);
  }
  if (state.state === 'dangling') problems.push(`软链断了（${state.target}）——这个 profile 装载时解析不到它`);
  if (state.state === 'link' && state.version !== entry.pkg.version) {
    problems.push(`软链读到的版本 ${state.version} 与仓库 ${entry.pkg.version} 不一致（指到别处了：${state.target}）`);
  }
  if (entry.pkg.dsh?.client !== undefined && declared !== undefined && !bundles.includes(entry.name)) {
    problems.push(`声明了 dsh.client 却不在 dsh.profile.bundles 里——客户端半边不会被服务；用插件管理器启用该 bundle 或加入 dsh.profile.bundles`);
  }
  return { profile: profile.name, package: entry.name, state: state.state, declared, problems, version: state.version };
}

let observations = [];
for (const profile of list) {
  for (const entry of packages) observations.push({ profile, entry, observation: inspect(profile, entry) });
}

if (write) {
  for (const item of observations) {
    const { profile, entry, observation } = item;
    if (!observation.problems.some((problem) => !problem.includes('dsh.profile.bundles'))) continue;
    console.log(`dev-link: ${profile.name} ← ${entry.name}（pnpm add link:${entry.rel} --offline）`);
    try {
      execFileSync('pnpm', ['add', `link:${entry.dir}`, '--offline'], {
        cwd: profile.dir,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (error) {
      console.error(`dev-link: 重连失败：\n${(error.stdout ?? '') + (error.stderr ?? '')}`);
      process.exitCode = 1;
    }
  }
}

function orphanLinks(profile) {
  const dir = join(profile.dir, 'node_modules/@lynn123411');
  if (!existsSync(dir)) return [];
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const packageName = `@lynn123411/${name}`;
    if (packageNames !== undefined && !packageNames.has(packageName)) continue;
    const path = join(dir, name);
    let stat;
    try {
      stat = lstatSync(path);
    } catch {
      continue;
    }
    if (!stat.isSymbolicLink()) continue;
    const target = readlinkSync(path);
    if (!existsSync(path)) {
      out.push({ profile: profile.name, package: packageName, path, target, reason: '软链断了（目标不存在）' });
      continue;
    }
    let real;
    try {
      real = realpathSync(path);
    } catch {
      continue;
    }
    if (real.includes(`${sep}archive${sep}`)) {
      out.push({ profile: profile.name, package: packageName, path, target, reason: '指向已归档的目录' });
    }
  }
  return out;
}

let orphans = list.flatMap((profile) => orphanLinks(profile));
if (write) {
  for (const orphan of orphans) {
    try {
      unlinkSync(orphan.path);
      console.log(`dev-link: 删掉孤儿软链 ${orphan.package}（${orphan.reason}）`);
    } catch (error) {
      console.error(`dev-link: 删除孤儿软链失败（${orphan.path}）：${error.message}`);
      process.exitCode = 1;
    }
  }
  orphans = list.flatMap((profile) => orphanLinks(profile));
  observations = observations.map((item) => ({ ...item, observation: inspect(item.profile, item.entry) }));
}

const withProblems = observations.filter((item) => item.observation.problems.length > 0);
if (args.json === true) {
  console.log(JSON.stringify(observations.map((item) => item.observation), null, 2));
} else {
  const healthy = observations.filter((item) => item.observation.problems.length === 0 && item.observation.state === 'link');
  const absent = observations.filter((item) => item.observation.state === 'absent');
  for (const item of withProblems) {
    const { observation } = item;
    console.error(`dev-link: ${observation.profile} · ${observation.package}（${observation.state}）`);
    for (const problem of observation.problems) console.error(`  ${problem}`);
    if (observation.problems.some((problem) => problem.includes('dsh.profile.bundles'))) {
      console.error(`  包已正确安装时，用插件管理器启用 bundle，再核对 dsh --profile ${observation.profile} --dump-config`);
    }
    if (observation.state === 'materialized' || observation.state === 'dangling' || observation.state === 'missing') {
      if (observation.profile === DEV_PROFILE) {
        console.error(`  重连：node tools/dev-link.mjs --write --package ${item.entry.name}`);
      } else {
        console.error('  在该 profile 的 DSH 插件管理器中检查安装。');
      }
    }
  }
  for (const orphan of orphans) {
    console.error(`dev-link: ${orphan.profile} · ${orphan.package}（孤儿软链：${orphan.reason}）`);
    console.error(`  → ${orphan.target}`);
    if (orphan.profile === DEV_PROFILE) {
      const scope = onlyPackage === undefined ? '' : ` --package ${orphan.package}`;
      console.error(`  清理：node tools/dev-link.mjs --write${scope}`);
    }
  }
  console.log(
    `dev-link: 健康软链 ${healthy.length} 个；没装这个包的组合 ${absent.length} 个；有问题 ${withProblems.length} 个`
    + `；孤儿软链 ${orphans.length} 个`,
  );
  for (const item of healthy) {
    console.log(`  ok   ${item.observation.profile} · ${item.observation.package} @${item.observation.version}`);
  }
}

process.exit(withProblems.length > 0 || orphans.length > 0 ? 1 : 0);
