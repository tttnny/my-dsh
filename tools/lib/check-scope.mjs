import { execFileSync } from 'node:child_process';
import { isDeepStrictEqual } from 'node:util';

/** Use repository-relative package directories as selectors. */
export function selectPackages(packages, paths) {
  const byPath = new Map(packages.map((entry) => [entry.rel, entry]));
  return [...new Set(paths)].map((path) => {
    const entry = byPath.get(path);
    if (!entry) throw new Error(`找不到检查范围内的包：${path}`);
    return entry;
  });
}

const pluginDetail = /^docs\/(?:DETAIL(?:\.zh)?\.md|preview(?:\.zh)?\.svg)$/u;

/** Compare the checked-out tree with the event base. Unknown inputs require the full suite. */
export function affectedPackages(root, packages, base) {
  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/iu.test(base)) return packages;

  function git(...args) {
    return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  }

  try {
    const paths = git('diff', '--name-only', '--no-renames', '-z', base, 'HEAD', '--').split('\0').filter(Boolean);
    const active = new Map(packages.map((entry) => [entry.rel, entry]));
    const selected = new Set();
    for (const path of paths) {
      if (/^(?:README\.md$|docs\/|tools\/README\.md$|tools\/preview-svg\/)/u.test(path)) continue;
      const match = /^((?:plugins|presets)\/[^/]+)\/(.+)$/u.exec(path);
      const entry = active.get(match?.[1]);
      if (!entry) return packages;
      const file = match[2];
      if (entry.kind === 'plugin' && pluginDetail.test(file)) continue;
      if (entry.kind === 'plugin' && file === 'package.json') {
        const { version: before, ...oldManifest } = JSON.parse(git('show', `${base}:${path}`));
        const { version: after, ...newManifest } = JSON.parse(git('show', `HEAD:${path}`));
        if (typeof before === 'string' && typeof after === 'string' && isDeepStrictEqual(oldManifest, newManifest)) continue;
      }
      selected.add(entry.rel);
    }
    return packages.filter(({ rel }) => selected.has(rel));
  } catch {
    return packages;
  }
}
