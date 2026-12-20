import { existsSync, lstatSync, readdirSync, readFileSync, readlinkSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

const ROOT_MARKERS = ['.githooks', 'AGENTS.md'];

export const DEV_PROFILE = 'web';


export const SOURCE_PATCHED_DEV_DEPENDENCIES = new Set([
  '@deepseek-ai/dsh-experimental-translator',
  '@deepseek-ai/dsh-experimental-client-ui-cot-translation',
]);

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
  return ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']
    .some((field) => Object.keys(pkg[field] ?? {}).length > 0);
}

export function declaredRanges(pkg, match) {
  const out = [];
  for (const field of ['dependencies', 'peerDependencies', 'devDependencies']) {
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

export function launcherDir() {
  const candidates = [
    process.env.DSH_LAUNCHER_DIR,
    join(homedir(), 'Library/Application Support/in.dsh-plug.dsh-launcher'),
    join(homedir(), '.local/share/in.dsh-plug.dsh-launcher'),
    join(homedir(), '.config/in.dsh-plug.dsh-launcher'),
  ].filter(Boolean);
  return candidates.find((dir) => existsSync(dir));
}

export function installedKernels() {
  const launcher = launcherDir();
  if (launcher === undefined) return [];
  const versions = join(launcher, 'versions');
  if (!existsSync(versions)) return [];
  const out = [];
  for (const entry of readdirSync(versions, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const dir = join(versions, entry.name);
    const pkgPath = join(dir, 'node_modules/@deepseek-ai/dsh/package.json');
    if (!existsSync(pkgPath)) continue;
    const pkg = readJson(pkgPath);
    out.push({ version: pkg.version ?? entry.name, dir, bin: join(dir, 'node_modules/.bin/dsh'), pkg });
  }
  return out.sort((a, b) => compareVersions(b.version, a.version));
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

export function runningKernel(profile = process.env.DSH_PROFILE ?? DEV_PROFILE) {
  const config = launcherConfig();
  if (config === undefined) return undefined;
  const instances = Array.isArray(config.instances) ? config.instances : [];
  const versions = Array.isArray(config.versions) ? config.versions : [];
  const kernels = installedKernels();
  const kernelOf = (instance) => {
    const version = versions.find((entry) => entry.id === instance?.version_id);
    if (version === undefined) return undefined;
    return kernels.find((kernel) => kernel.dir === version.dir)
      ?? kernels.find((kernel) => kernel.version === version.version);
  };
  const live = new Set(runningInstances().filter((instance) => instance.profile === profile).map((instance) => instance.id));
  const running = kernelOf(instances.find((instance) => live.has(instance.id)));
  if (running !== undefined) return running;
  const last = instances.find((instance) => instance.id === config.settings?.last_instance_id);
  if (last !== undefined && (last.last_profile ?? last.default_profile) === profile) return kernelOf(last);
  return undefined;
}

export function currentKernel(version) {
  const kernels = installedKernels();
  if (kernels.length === 0) {
    throw new Error(`找不到已装内核：${launcherDir() ?? '（连启动器目录都没有）'}/versions 下没有 node_modules/@deepseek-ai/dsh`);
  }
  if (version === undefined) return runningKernel() ?? kernels[0];
  const hit = kernels.find((kernel) => kernel.version === version);
  if (hit === undefined) {
    throw new Error(`内核 ${version} 没有安装；已装的是 ${kernels.map((k) => k.version).join('、')}`);
  }
  return hit;
}

export function kernelBaselines(kernel) {
  const deps = { ...kernel.pkg.dependencies, ...kernel.pkg.peerDependencies };
  return {
    dsh: kernel.version,
    cordis: deps['@deepseek-ai/cordis'] === undefined ? undefined : caretRange(deps['@deepseek-ai/cordis']),
    schemastery: deps['@deepseek-ai/schemastery'] === undefined ? undefined : caretRange(deps['@deepseek-ai/schemastery']),
  };
}

export function dshHome() {
  return process.env.DSH_HOME === undefined || process.env.DSH_HOME === '' ? join(homedir(), '.dsh') : resolve(process.env.DSH_HOME);
}

export function kernelPresetsDir(kernel) {
  const store = join(kernel.dir, 'node_modules/.pnpm');
  if (!existsSync(store)) return undefined;
  for (const entry of readdirSync(store).filter((name) => name.startsWith('@deepseek-ai+dsh-web-app@'))) {
    const dir = join(store, entry, 'node_modules/@deepseek-ai/dsh-web-app/presets');
    if (existsSync(dir)) return dir;
  }
  return undefined;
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
    let startedAt;
    try {
      startedAt = statSync(logPath).birthtimeMs;
    } catch {
      startedAt = undefined;
    }
    return { id, profile: entry.profile, url: entry.url, logPath, startedAt };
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
