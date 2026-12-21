#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readlinkSync, realpathSync, symlinkSync, unlinkSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

import { hasDependencies, listPackages, repoRoot } from './lib/repo.mjs';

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

const USAGE = `用法：node tools/worktree-links.mjs [选项]

把主 checkout 的 node_modules 软链进当前 git 工作树；工作树缺依赖时先跑它。

选项：
  -h, --help   显示本帮助并退出
  --dry-run    只报告会建或改哪些软链，不写盘
  --json       输出 JSON

会写文件：在工作树的包目录里建 node_modules 软链（--dry-run 不写）。`;

const argv = process.argv.slice(2);
if (argv.includes('--help') || argv.includes('-h')) {
  console.log(USAGE);
  process.exit(0);
}

const args = parseArgs(argv);
const knownOptions = new Set(['dry-run', 'json']);
for (const key of Object.keys(args)) {
  if (knownOptions.has(key)) continue;
  console.error(`worktree-links: 认不得的参数 --${key}；用 --help 看用法`);
  process.exit(2);
}
const dryRun = args['dry-run'] === true;
const json = args.json === true;

let worktree;
try {
  worktree = repoRoot(process.cwd());
} catch (error) {
  console.error(`worktree-links: ${error.message}`);
  process.exit(2);
}

const git = (...gitArgs) => execFileSync('git', ['-C', worktree, ...gitArgs], { encoding: 'utf8' }).trim();
let commonDir;
let gitDir;
try {
  commonDir = resolve(worktree, git('rev-parse', '--path-format=absolute', '--git-common-dir'));
  gitDir = resolve(worktree, git('rev-parse', '--path-format=absolute', '--git-dir'));
} catch (error) {
  console.error(`worktree-links: 读不到 git 目录：${error.message}`);
  process.exit(2);
}
if (realpathSync(commonDir) === realpathSync(gitDir)) {
  console.error('worktree-links: 当前是主 checkout，不是 git 工作树；主 checkout 的依赖目录本来就在原地。');
  process.exit(2);
}

let main;
try {
  main = repoRoot(dirname(commonDir));
} catch (error) {
  console.error(`worktree-links: ${error.message}`);
  process.exit(2);
}

const results = [];
for (const entry of listPackages(worktree)) {
  if (!hasDependencies(entry.pkg)) continue;
  const target = join(main, entry.rel, 'node_modules');
  const link = join(entry.dir, 'node_modules');
  const record = { package: entry.rel, state: 'unknown', link, target };
  results.push(record);
  const targetExists = existsSync(target);
  const stat = lstatSync(link, { throwIfNoEntry: false });
  if (stat === undefined) {
    if (!targetExists) {
      record.state = 'missing';
      continue;
    }
    if (dryRun) {
      record.state = 'would-link';
      continue;
    }
    try {
      symlinkSync(target, link, 'junction');
      record.state = 'linked';
    } catch (error) {
      record.state = 'error';
      record.error = error.message;
    }
    continue;
  }
  if (!stat.isSymbolicLink()) {
    record.state = 'installed';
    continue;
  }
  const previous = readlinkSync(link);
  record.previous = resolve(entry.dir, previous);
  let current;
  try {
    current = realpathSync(link);
  } catch {
    current = undefined;
  }
  let wanted;
  try {
    wanted = realpathSync(target);
  } catch {
    wanted = undefined;
  }
  if (current !== undefined && wanted !== undefined && current === wanted) {
    record.state = 'already';
    continue;
  }
  if (!targetExists) {
    record.state = 'missing';
    continue;
  }
  if (dryRun) {
    record.state = 'would-relink';
    continue;
  }
  try {
    unlinkSync(link);
    symlinkSync(target, link, 'junction');
    record.state = 'relinked';
  } catch (error) {
    record.state = 'error';
    record.error = error.message;
  }
}

const missing = results.filter(({ state }) => state === 'missing');
const failed = results.filter(({ state }) => state === 'error');
if (json) {
  console.log(JSON.stringify({ worktree, main, dryRun, packages: results }, null, 2));
} else {
  console.log(`worktree-links: ${worktree} ← ${main}${dryRun ? '（dry run，不写盘）' : ''}`);
  for (const record of results) {
    const label = {
      linked: 'linked',
      relinked: 'relinked',
      already: 'already',
      installed: 'installed',
      missing: 'missing',
      'would-link': 'would link',
      'would-relink': 'would relink',
      error: 'error',
    }[record.state] ?? record.state;
    console.log(`  ${label.padEnd(11)} ${record.package}`);
    if (record.state === 'relinked' || record.state === 'would-relink') console.log(`              原指向 ${record.previous}`);
    if (record.state === 'error') console.error(`              ${record.error}`);
  }
  if (missing.length > 0) {
    console.error(`worktree-links: 主 checkout 缺 ${missing.length} 个包的 node_modules：${missing.map(({ package: name }) => name).join('、')}`);
    console.error('worktree-links: 先在主 checkout 跑 node tools/install-dependencies.mjs，再回工作树重跑。');
  }
  console.log(`worktree-links: ${results.length} 个有依赖的包`);
}
process.exitCode = missing.length > 0 || failed.length > 0 ? 1 : 0;
