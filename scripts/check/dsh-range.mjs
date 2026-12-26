import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

let cachedSemver;

function semverCandidates(startDir) {
  const out = [];
  for (let dir = startDir, i = 0; i < 8; dir = dirname(dir), i += 1) {
    out.push(dir);
    if (existsSync(join(dir, '.git')) || existsSync(join(dir, '.githooks'))) {
      const pluginsDir = join(dir, 'plugins');
      if (existsSync(pluginsDir)) {
        for (const entry of readdirSync(pluginsDir, { withFileTypes: true })) {
          if (entry.isDirectory()) out.push(join(pluginsDir, entry.name));
        }
      }
    }
    if (dirname(dir) === dir) break;
  }
  return out;
}

function loadFromPnpmStore(baseDirs) {
  for (const base of baseDirs) {
    for (const nm of [join(base, 'node_modules/.pnpm'), join(base, 'plugins/dsh-model-submenu/node_modules/.pnpm')]) {
      if (!existsSync(nm)) continue;
      const hit = readdirSync(nm).filter(name => name.startsWith('semver@')).sort().at(-1);
      if (!hit) continue;
      const pkgJson = join(nm, hit, 'node_modules/semver/package.json');
      if (existsSync(pkgJson)) {
        const loaded = createRequire(pkgJson)('semver');
        if (loaded?.validRange) return loaded;
      }
    }
  }
  return undefined;
}

export function loadSemver() {
  if (cachedSemver !== undefined) return cachedSemver;
  const bases = semverCandidates(process.cwd());
  const anchors = [];
  if (process.env.DSH_INSTALL_DIR) anchors.push(join(process.env.DSH_INSTALL_DIR, 'package.json'));
  for (const base of bases) {
    anchors.push(join(base, 'package.json'));
    anchors.push(join(base, 'node_modules/@deepseek-ai/dsh/package.json'));
  }
  for (const anchor of anchors) {
    if (!existsSync(anchor)) continue;
    try {
      const req = createRequire(anchor);
      const loaded = req('semver');
      if (loaded?.validRange) {
        cachedSemver = loaded;
        return cachedSemver;
      }
    } catch {
    }
  }
  const fallback = loadFromPnpmStore(bases);
  if (fallback) {
    cachedSemver = fallback;
    return cachedSemver;
  }
  throw new Error('无法解析 semver 模块：请在 DSH 内核或插件包目录安装依赖（如 plugins/dsh-model-submenu 的 node_modules）');
}

export function declaredVersionOfRange(range) {
  if (typeof range !== 'string' || range.trim() === '') return undefined;
  const semver = loadSemver();
  try {
    if (!semver.validRange(range, { includePrerelease: true })) return undefined;
    const min = semver.minVersion(range, { includePrerelease: true });
    if (min) return min.version;
  } catch {
    return undefined;
  }
  const match = /(?:^|[\s~^>=])(\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?)/u.exec(range.trim());
  return match?.[1];
}

export function validDshEngineRange(range, targetVersion) {
  if (typeof range !== 'string' || range !== range.trim()) return false;
  const semver = loadSemver();
  if (!semver.validRange(range, { includePrerelease: true })) return false;
  if (typeof targetVersion === 'string' && !semver.satisfies(targetVersion, range, { includePrerelease: true })) return false;
  const caret = /^\^(\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?)$/u;
  if (caret.test(range)) {
    const base = declaredVersionOfRange(range);
    return typeof targetVersion !== 'string' || base === targetVersion;
  }
  const bounded = /^>=(\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?)\s+<(\d+\.\d+\.\d+)-0$/u;
  const match = bounded.exec(range);
  if (!match) return false;
  const [, lower, upperCore] = match;
  if (typeof targetVersion === 'string' && lower !== targetVersion) return false;
  if (typeof targetVersion === 'string') {
    const [major, minor] = targetVersion.split('.').map(Number);
    const expectedUpper = major > 0 ? `${major + 1}.0.0` : `0.${minor + 1}.0`;
    if (upperCore !== expectedUpper) return false;
  }
  return !semver.satisfies(upperCore, range, { includePrerelease: true });
}

export function versionInRange(version, range) {
  const semver = loadSemver();
  if (!semver.validRange(range, { includePrerelease: true })) return false;
  return semver.satisfies(version, range, { includePrerelease: true });
}
