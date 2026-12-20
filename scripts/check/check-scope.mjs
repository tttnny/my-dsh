import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

export function selectPackages(packages, paths) {
  const byPath = new Map(packages.map((entry) => [entry.rel, entry]));
  return [...new Set(paths)].map((path) => {
    const entry = byPath.get(path);
    if (!entry) throw new Error(`找不到检查范围内的包：${path}`);
    return entry;
  });
}

function git(root, ...args) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

export function existsCommit(root, revision) {
  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/iu.test(revision)) return false;
  try {
    git(root, 'cat-file', '-e', `${revision}^{commit}`);
    return true;
  } catch {
    return false;
  }
}

export function githubCheck(root, env) {
  const name = env.GITHUB_EVENT_NAME;
  if (env.GITHUB_ACTIONS !== 'true' || !['pull_request', 'push'].includes(name)) return null;
  const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'));
  const base = name === 'pull_request' ? event.pull_request?.base?.sha : event.before;
  if (!existsCommit(root, base)) {
    if (name === 'push' && event.forced === true) return { scoped: false };
    throw new Error('GitHub 事件的比较提交不可用。请确认工作流检出了完整 Git 历史。');
  }
  return { base, scoped: name === 'pull_request' };
}

const pluginDetail = /^docs\/(?:DETAIL(?:\.zh)?\.md|preview(?:\.zh)?\.svg)$/u;

export function affectedPackages(root, packages, base) {
  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/iu.test(base)) return packages;

  try {
    const paths = git(root, 'diff', '--name-only', '--no-renames', '-z', base, 'HEAD', '--').split('\0').filter(Boolean);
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
        const { version: before, ...oldManifest } = JSON.parse(git(root, 'show', `${base}:${path}`));
        const { version: after, ...newManifest } = JSON.parse(git(root, 'show', `HEAD:${path}`));
        if (typeof before === 'string' && typeof after === 'string' && isDeepStrictEqual(oldManifest, newManifest)) continue;
      }
      selected.add(entry.rel);
    }
    return packages.filter(({ rel }) => selected.has(rel));
  } catch {
    return packages;
  }
}
