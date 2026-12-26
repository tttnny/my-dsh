import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

function commonCheckout(root) {
  const env = { ...process.env };
  delete env.GIT_DIR;
  delete env.GIT_WORK_TREE;
  const result = spawnSync('git', ['-C', root, 'rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8', env });
  if (result.status !== 0) {
    const fallback = spawnSync('git', ['-C', root, 'rev-parse', '--git-common-dir'], { encoding: 'utf8', env });
    if (fallback.status !== 0) return undefined;
    const fallbackDir = resolve(root, fallback.stdout.trim());
    return fallbackDir.endsWith('.git') ? dirname(fallbackDir) : undefined;
  }
  const dir = resolve(root, result.stdout.trim());
  return dir.endsWith('.git') ? dirname(dir) : undefined;
}

export function dshSourceDir(root) {
  const main = commonCheckout(root);
  const candidates = [
    process.env.DSH_SOURCE,
    resolve(root, '..', 'github', 'deepseek-harness'),
    resolve(root, '..', 'deepseek-harness'),
    ...(main ? [resolve(main, '..', 'github', 'deepseek-harness'), resolve(main, '..', 'deepseek-harness')] : []),
  ].filter((dir) => typeof dir === 'string' && dir !== '');
  return candidates.find((dir) => existsSync(join(dir, '.git')));
}

export function git(dir, args) {
  const env = { ...process.env };
  delete env.GIT_DIR;
  delete env.GIT_WORK_TREE;
  const result = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, env });
  return { status: result.status ?? 1, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

export function sourceTag(version) {
  return `dsh-v${version}`;
}

export function sourceTags(dir) {
  const result = git(dir, ['tag', '--list', 'dsh-v*', '--sort=-v:refname']);
  return result.status === 0 ? result.stdout.split('\n').filter(Boolean) : [];
}

export function readSourceFile(dir, tag, path) {
  const result = git(dir, ['show', `${tag}:${path}`]);
  return result.status === 0 ? result.stdout : undefined;
}

export function sourceFileExists(dir, tag, path) {
  return git(dir, ['cat-file', '-e', `${tag}:${path}`]).status === 0;
}

export function readOfficialPreset(dir, tag, official) {
  return readSourceFile(dir, tag, `packages/bundle/web-app/presets/${official}.patch.yml`);
}
