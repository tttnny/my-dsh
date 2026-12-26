import { spawnSync } from 'node:child_process';
import { existsSync, lstatSync, readdirSync, readFileSync, readlinkSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { basename, delimiter, dirname, join, resolve } from 'node:path';

const ROOT_MARKERS = ['.githooks', 'AGENTS.md'];

export const DEV_PROFILE = 'web';

export const SOURCE_PATCHED_DEV_DEPENDENCIES = new Set([
  '@deepseek-ai/dsh-experimental-translator',
  '@deepseek-ai/dsh-experimental-client-ui-cot-translation',
]);

const DEPENDENCY_FIELDS = ['dependencies', 'optionalDependencies', 'peerDependencies', 'devDependencies'];

export function repoRoot(start = process.cwd()) {
  let dir = resolve(start);
  for (;;) {
    if (ROOT_MARKERS.every((marker) => existsSync(join(dir, marker)))) return dir;
    const up = dirname(dir);
    if (up === dir) throw new Error(`找不到仓库根：从 ${start} 逐级向上都没有 .githooks 与 AGENTS.md`);
    dir = up;
  }
}

export function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function writeJson(path, value) {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

export function listPackages(root) {
  const out = [];
  for (const [kind, top] of [['plugin', 'plugins'], ['preset', 'presets']]) {
    const base = join(root, top);
    if (!existsSync(base)) continue;
    for (const entry of readdirSync(base, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (!entry.isDirectory()) continue;
      const dir = join(base, entry.name);
      const pkgPath = join(dir, 'package.json');
      if (!existsSync(pkgPath)) continue;
      const pkg = readJson(pkgPath);
      out.push({ kind, rel: `${top}/${entry.name}`, dir, pkgPath, name: pkg.name, pkg });
    }
  }
  return out;
}

export function hasDependencies(pkg) {
  return DEPENDENCY_FIELDS
    .some((field) => Object.keys(pkg[field] ?? {}).length > 0);
}

export function declaredRanges(pkg, match) {
  const out = [];
  for (const field of DEPENDENCY_FIELDS) {
    for (const [name, range] of Object.entries(pkg[field] ?? {})) {
      if (match(name)) out.push({ field, name, range });
    }
  }
  return out;
}

export function compareVersions(a, b) {
  const parse = (v) => {
    const [core, pre] = String(v).split('-');
    return { core: core.split('.').map(Number), pre: pre === undefined ? undefined : pre.split('.') };
  };
  const left = parse(a);
  const right = parse(b);
  for (let i = 0; i < 3; i += 1) {
    const diff = (left.core[i] ?? 0) - (right.core[i] ?? 0);
    if (diff !== 0) return diff;
  }
  if (left.pre === undefined || right.pre === undefined) {
    return left.pre === right.pre ? 0 : left.pre === undefined ? 1 : -1;
  }
  for (let i = 0; i < Math.max(left.pre.length, right.pre.length); i += 1) {
    const l = left.pre[i];
    const r = right.pre[i];
    if (l === r) continue;
    if (l === undefined) return -1;
    if (r === undefined) return 1;
    const ln = Number(l);
    const rn = Number(r);
    const bothNumeric = !Number.isNaN(ln) && !Number.isNaN(rn);
    if (bothNumeric && ln !== rn) return ln - rn;
    if (bothNumeric) continue;
    return l < r ? -1 : 1;
  }
  return 0;
}

export function bareVersion(range) {
  return String(range).trim().replace(/^[\^~>=<\s]+/, '');
}

export function caretRange(version) {
  return `^${bareVersion(version)}`;
}

function realpathOrSelf(path) {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}

export function kernelFromPkgJson(pkgPath, source = 'unknown') {
  let realPkgPath;
  try {
    realPkgPath = realpathSync(pkgPath);
  } catch {
    throw new Error(`找不到 @deepseek-ai/dsh 的 package.json：${pkgPath}`);
  }
  const pkg = readJson(realPkgPath);
  if (pkg.name !== '@deepseek-ai/dsh') throw new Error(`${pkgPath} 的 name 不是 @deepseek-ai/dsh`);
  const pkgDir = dirname(realPkgPath);
  const binRel = typeof pkg.bin === 'string' ? pkg.bin : pkg.bin?.dsh ?? './bin.js';
  const m = pkgDir.match(/^(.*\/versions\/[^/]+)\/node_modules\/(?:\.pnpm\/[^/]+\/node_modules\/)?@deepseek-ai\/dsh$/u);
  const launcherBin = m ? join(m[1], 'node_modules/.bin/dsh') : undefined;
  return {
    version: pkg.version,
    dir: m ? m[1] : pkgDir,
    pkgDir,
    bin: launcherBin && existsSync(launcherBin) ? launcherBin : join(pkgDir, binRel),
    pkg,
    source,
  };
}

export function kernelFromInstallDir(installDir) {
  const root = resolve(installDir);
  const direct = join(root, 'package.json');
  const nested = join(root, 'node_modules/@deepseek-ai/dsh/package.json');
  if (existsSync(direct)) {
    try {
      if (readJson(direct).name === '@deepseek-ai/dsh') return kernelFromPkgJson(direct, 'env');
    } catch {
    }
  }
  if (existsSync(nested)) return kernelFromPkgJson(nested, 'env');
  if (existsSync(direct)) return kernelFromPkgJson(direct, 'env');
  throw new Error(`DSH_INSTALL_DIR=${installDir} 下找不到 @deepseek-ai/dsh/package.json`);
}

export function launcherDir() {
  const candidates = [
    process.env.DSH_LAUNCHER_DIR,
    join(homedir(), 'Library/Application Support/in.dsh-plug.dsh-launcher'),
    join(homedir(), '.local/share/in.dsh-plug.dsh-launcher'),
    join(homedir(), '.config/in.dsh-plug.dsh-launcher'),
  ].filter(Boolean);
  return candidates.find((dir) => existsSync(dir));
}

function dedupKernels(kernels) {
  const seen = new Set();
  const out = [];
  for (const kernel of kernels) {
    if (kernel === undefined || seen.has(kernel.pkgDir)) continue;
    seen.add(kernel.pkgDir);
    out.push(kernel);
  }
  return out;
}

export function installedKernels() {
  const launcher = launcherDir();
  const scanned = [];
  const versions = launcher && join(launcher, 'versions');
  if (versions && existsSync(versions)) {
    for (const entry of readdirSync(versions, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const dir = join(versions, entry.name);
      const pkgPath = join(dir, 'node_modules/@deepseek-ai/dsh/package.json');
      if (!existsSync(pkgPath)) continue;
      try {
        scanned.push(kernelFromPkgJson(pkgPath, 'launcher'));
      } catch {
      }
    }
  }
  const sorted = scanned.sort((a, b) => compareVersions(b.version, a.version));
  if (process.env.DSH_INSTALL_DIR) {
    try {
      const envKernel = kernelFromInstallDir(process.env.DSH_INSTALL_DIR);
      return dedupKernels([envKernel, ...sorted]);
    } catch {
    }
  }
  return dedupKernels(sorted);
}

function pathKernels() {
  const out = [];
  const pathEnv = process.env.PATH ?? '';
  for (const dir of pathEnv.split(delimiter).filter(Boolean)) {
    const candidate = join(dir, 'dsh');
    if (!existsSync(candidate)) continue;
    let realBin;
    try {
      realBin = realpathSync(candidate);
    } catch {
      continue;
    }
    let cur = dirname(realBin);
    for (let depth = 0; depth < 6; depth += 1) {
      const pkgPath = join(cur, 'package.json');
      if (existsSync(pkgPath)) {
        try {
          if (readJson(pkgPath).name === '@deepseek-ai/dsh') out.push(kernelFromPkgJson(pkgPath, 'path'));
        } catch {
        }
        break;
      }
      const up = dirname(cur);
      if (up === cur) break;
      cur = up;
    }
  }
  return dedupKernels(out);
}

export function launcherConfig() {
  const launcher = launcherDir();
  if (launcher === undefined) return undefined;
  const path = join(launcher, 'config.json');
  if (!existsSync(path)) return undefined;
  try {
    return readJson(path);
  } catch {
    return undefined;
  }
}

function originOf(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : undefined;
  } catch {
    return undefined;
  }
}

export function runningKernel(profile = process.env.DSH_PROFILE ?? DEV_PROFILE) {
  const config = launcherConfig();
  if (config === undefined) return undefined;
  const instances = Array.isArray(config.instances) ? config.instances : [];
  const versions = Array.isArray(config.versions) ? config.versions : [];
  const kernels = installedKernels();
  const kernelOf = (instance) => {
    const version = versions.find((entry) => entry.id === instance?.version_id);
    if (version === undefined) return undefined;
    if (typeof version.dir === 'string' && version.dir !== '') {
      const realDir = realpathOrSelf(version.dir);
      const byDir = kernels.find((kernel) => realpathOrSelf(kernel.dir) === realDir || realpathOrSelf(kernel.pkgDir) === realDir);
      if (byDir !== undefined) return byDir;
    }
    return kernels.find((kernel) => kernel.version === version.version);
  };
  const live = new Set(runningInstances().filter((instance) => instance.profile === profile).map((instance) => instance.id));
  const liveEntries = instances.filter((instance) => live.has(instance.id));
  const wantOrigin = originOf(process.env.DSH_WEB_URL ?? '');
  if (wantOrigin !== undefined) {
    const hit = liveEntries.find((instance) => originOf(instance.url) === wantOrigin);
    if (hit !== undefined) return kernelOf(hit);
  }
  const lastLive = liveEntries.find((instance) => instance.id === config.settings?.last_instance_id);
  if (lastLive !== undefined) {
    const k = kernelOf(lastLive);
    if (k !== undefined) return k;
  }
  const liveKernels = dedupKernels(liveEntries.map(kernelOf));
  if (liveKernels.length === 1) return liveKernels[0];
  if (liveKernels.length > 1) return undefined;
  const running = kernelOf(liveEntries[0]);
  if (running !== undefined) return running;
  const last = instances.find((instance) => instance.id === config.settings?.last_instance_id);
  if (last !== undefined && (last.last_profile ?? last.default_profile) === profile) return kernelOf(last);
  return undefined;
}

function candidateKernels() {
  return dedupKernels([...installedKernels(), ...pathKernels()]);
}

export function currentKernel(version) {
  const want = version ?? process.env.DSH_KERNEL_VERSION ?? undefined;
  const hasWant = want !== undefined && want !== '';
  if (process.env.DSH_INSTALL_DIR) {
    try {
      const envKernel = kernelFromInstallDir(process.env.DSH_INSTALL_DIR);
      if (!hasWant || envKernel.version === want) return envKernel;
    } catch (error) {
      if (!hasWant) throw error;
    }
  }
  const candidates = candidateKernels();
  if (hasWant) {
    const hit = candidates.find((kernel) => kernel.version === want);
    if (hit === undefined) {
      throw new Error(`内核 ${want} 没有安装；已装的是 ${candidates.map((k) => k.version).join('、') || '（一个都没有）'}`);
    }
    return hit;
  }
  if (candidates.length === 0) {
    throw new Error(`找不到已装内核：请设置 DSH_INSTALL_DIR（指向 @deepseek-ai/dsh 包目录）或安装 @deepseek-ai/dsh（launcher 目录 ${launcherDir() ?? '未找到'}）`);
  }
  return runningKernel() ?? candidates[0];
}

export function resolveKernel(opts = {}) {
  const version = typeof opts === 'string' ? opts : opts?.version;
  return currentKernel(version);
}

export function resolvePackageDirFrom(fromPkgDir, depPackageName) {
  const realFrom = realpathOrSelf(fromPkgDir);
  const anchor = join(realFrom, 'package.json');
  if (existsSync(anchor)) {
    const req = createRequire(anchor);
    try {
      const pkgJson = realpathSync(req.resolve(`${depPackageName}/package.json`));
      if (readJson(pkgJson).name === depPackageName) return dirname(pkgJson);
    } catch {
    }
  }
  for (let cur = realFrom; ; cur = dirname(cur)) {
    const bases = basename(cur) === 'node_modules'
      ? [cur, join(cur, '..')]
      : [join(cur, 'node_modules')];
    for (const base of bases) {
      const candidate = join(base, depPackageName);
      const pkgJson = join(candidate, 'package.json');
      if (existsSync(pkgJson)) {
        try {
          if (readJson(pkgJson).name === depPackageName) return realpathOrSelf(candidate);
        } catch {
        }
      }
    }
    if (dirname(cur) === cur) break;
  }
  if (existsSync(anchor)) {
    const req = createRequire(anchor);
    try {
      let dir = dirname(realpathSync(req.resolve(depPackageName)));
      for (let depth = 0; depth < 10; depth += 1) {
        const pkgJson = join(dir, 'package.json');
        if (existsSync(pkgJson) && readJson(pkgJson).name === depPackageName) return realpathOrSelf(dir);
        if (dirname(dir) === dir) break;
        dir = dirname(dir);
      }
    } catch {
    }
  }
  return undefined;
}

export function resolveKernelPackageDir(kernel, depPackageName) {
  return resolvePackageDirFrom(kernel.pkgDir ?? join(kernel.dir, 'node_modules/@deepseek-ai/dsh'), depPackageName);
}

export function kernelBaselines(kernel) {
  const deps = { ...kernel.pkg.dependencies, ...kernel.pkg.peerDependencies };
  const groupDir = resolveKernelPackageDir(kernel, '@deepseek-ai/cordis-plugin-group');
  let groupRange = deps['@deepseek-ai/cordis-plugin-group'];
  if (groupRange === undefined && groupDir !== undefined) {
    const version = readJson(join(groupDir, 'package.json')).version;
    if (typeof version === 'string') groupRange = `~${version}`;
  }
  return {
    dsh: kernel.version,
    cordis: deps['@deepseek-ai/cordis'] === undefined ? undefined : caretRange(deps['@deepseek-ai/cordis']),
    schemastery: deps['@deepseek-ai/schemastery'] === undefined ? undefined : caretRange(deps['@deepseek-ai/schemastery']),
    cordisInclude: deps['@deepseek-ai/cordis-plugin-include'],
    cordisLoader: deps['@deepseek-ai/cordis-plugin-loader'],
    cordisGroup: groupRange,
  };
}

export function dshHome() {
  return process.env.DSH_HOME === undefined || process.env.DSH_HOME === '' ? join(homedir(), '.dsh') : resolve(process.env.DSH_HOME);
}

export function kernelPresetsDir(kernel) {
  const dir = resolveKernelPackageDir(kernel, '@deepseek-ai/dsh-web-app');
  const presets = dir && join(dir, 'presets');
  if (presets && existsSync(presets)) return presets;
  const pnpmDir = join(kernel.dir ?? '', 'node_modules/.pnpm');
  if (!existsSync(pnpmDir)) return undefined;
  const candidates = readdirSync(pnpmDir)
    .filter((name) => name.startsWith('@deepseek-ai+dsh-web-app@'))
    .sort()
    .map((name) => join(pnpmDir, name, 'node_modules/@deepseek-ai/dsh-web-app/presets'))
    .filter((candidate) => existsSync(candidate));
  return candidates[0];
}

export function profiles(home = dshHome()) {
  const base = join(home, 'profiles');
  if (!existsSync(base)) return [];
  const out = [];
  for (const entry of readdirSync(base, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isDirectory()) continue;
    const pkgPath = join(base, entry.name, 'package.json');
    if (!existsSync(pkgPath)) continue;
    out.push({ name: entry.name, dir: join(base, entry.name), pkgPath, pkg: readJson(pkgPath) });
  }
  return out;
}

export function resolveStartedAt(entry = {}, options = {}) {
  const run = options.runCommand ?? ((cmd, args) => spawnSync(cmd, args, { encoding: 'utf8' }));
  const isAlive = options.isAlive ?? ((pid) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  });
  const rawPid = entry.pid ?? entry.processId;
  const pid = typeof rawPid === 'number' || (typeof rawPid === 'string' && /^\d+$/.test(rawPid)) ? Number(rawPid) : NaN;
  if (Number.isInteger(pid) && pid > 0) {
    if (!isAlive(pid)) return undefined;
    const result = run('ps', ['-o', 'lstart=', '-p', String(pid)]);
    if (result?.status === 0) {
      const ms = Date.parse(String(result.stdout ?? '').trim());
      if (Number.isFinite(ms)) return ms;
    }
  }
  if (entry.startedAt !== undefined) {
    const ms = typeof entry.startedAt === 'number' ? entry.startedAt : Date.parse(String(entry.startedAt));
    if (Number.isFinite(ms)) return ms;
  }
  return undefined;
}

export function runningInstances() {
  const launcher = launcherDir();
  if (launcher === undefined) return [];
  const path = join(launcher, 'running.json');
  if (!existsSync(path)) return [];
  let parsed;
  try {
    parsed = readJson(path);
  } catch {
    return [];
  }
  return Object.entries(parsed).map(([id, entry]) => {
    const logPath = join(launcher, 'logs', `${id}.log`);
    return { id, profile: entry.profile, url: entry.url, logPath, startedAt: resolveStartedAt(entry) };
  });
}

export function devCopyState(profileDir, name) {
  const short = name.split('/')[1];
  const path = join(profileDir, 'node_modules/@lynn123411', short);
  let stat;
  try {
    stat = lstatSync(path);
  } catch {
    return { state: 'missing' };
  }
  if (!stat.isSymbolicLink()) {
    let version;
    try {
      version = readJson(join(path, 'package.json')).version;
    } catch {
      version = undefined;
    }
    return { state: 'materialized', version };
  }
  const target = readlinkSync(path);
  let version;
  try {
    version = readJson(join(path, 'package.json')).version;
  } catch {
    return { state: 'dangling', target };
  }
  return { state: 'link', target, version };
}
