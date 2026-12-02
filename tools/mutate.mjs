#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { isAbsolute, relative, resolve } from 'node:path';

import { repoRoot } from './lib/repo.mjs';

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (key === '--') {
      out.command = argv.slice(i + 1);
      break;
    }
    if (!key.startsWith('--')) continue;
    const equals = key.indexOf('=');
    if (equals !== -1) {
      out[key.slice(2, equals)] = key.slice(equals + 1);
      continue;
    }
    const name = key.slice(2);
    const next = argv[i + 1];
    out[name] = next === undefined || next.startsWith('--') ? true : ((i += 1), next);
  }
  return out;
}

function stop(message, code = 2) {
  console.error(`mutate: ${message}`);
  process.exit(code);
}

function git(args) {
  const result = spawnSync('git', args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  return { status: result.status ?? 1, stdout: result.stdout ?? '', stderr: result.stderr ?? '' };
}

const args = parseArgs(process.argv.slice(2));
const known = new Set(['file', 'from', 'to', 'dry-run', 'keep', 'command', '_']);
for (const key of Object.keys(args)) {
  if (!known.has(key)) stop(`认不得的参数 --${key}`);
}
if (typeof args.file !== 'string') stop('要 --file <路径>');
if (typeof args.from !== 'string') stop('要 --from <旧文本>');
if (typeof args.to !== 'string') stop('要 --to <新文本>');
if (args.from === '') stop('--from 不能是空串');
if (args.from === args.to) stop('--from 与 --to 相同，变异没有发生');
const dryRun = args['dry-run'] === true;
if (!dryRun && Array.isArray(args.command) === false && args.keep !== true) {
  stop('要一条命令：... -- <命令>；只想留下变异用 --keep，只数命中用 --dry-run');
}

const root = repoRoot(import.meta.dirname);
const target = isAbsolute(args.file) ? resolve(args.file) : resolve(root, args.file);
if (relative(root, target).startsWith('..')) stop(`文件在仓库外：${target}`);
const repoPath = relative(root, target);

const tracked = git(['ls-files', '--error-unmatch', '--', repoPath]);
const dirty = git(['status', '--porcelain', '--', repoPath]);
const clean = tracked.status === 0 && dirty.stdout.trim() === '';

const original = readFileSync(target);
const before = original.toString('utf8');
const occurrences = before.split(args.from).length - 1;
if (occurrences === 0) stop(`${repoPath} 里找不到要替换的文本（注意换行与缩进）`);
if (occurrences > 1) stop(`${repoPath} 里命中 ${occurrences} 处；--from 要把上下文写长一点，恰好命中一处`);

if (dryRun) {
  console.log(`mutate: ${repoPath} 命中 1 处；--dry-run 不改文件`);
  process.exit(0);
}

const mutated = Buffer.from(before.replace(args.from, args.to));
writeFileSync(target, mutated);
console.log(`mutate: ${repoPath}`);
console.log(`  - ${JSON.stringify(args.from)}`);
console.log(`  + ${JSON.stringify(args.to)}`);

let commandStatus = 0;
let spawnError;
try {
  if (Array.isArray(args.command) && args.command.length > 0) {
    const [executable, ...rest] = args.command;
    console.log(`  跑 ${args.command.join(' ')}`);
    const result = spawnSync(executable, rest, { cwd: root, stdio: 'inherit' });
    if (result.error !== undefined) {
      spawnError = result.error.message;
      commandStatus = 2;
    } else {
      commandStatus = result.status ?? 2;
    }
  } else {
    console.log('  没有命令（--keep）：变异保留，记得手工还原');
    commandStatus = 0;
  }
} finally {
  if (args.keep === true) {
    console.log(`mutate: --keep，${repoPath} 保持变异；还原：用编辑器改回原文（这份文件没有可用的 git 还原点）`);
  } else {
    let current;
    try {
      current = readFileSync(target);
    } catch (error) {
      stop(`还原冲突：${repoPath} 无法读取，保留现状（${error.code ?? error.message}）`);
    }
    if (!mutated.equals(current)) {
      stop(`还原冲突：${repoPath} 在验证期间被改写，已保留当前内容`);
    }
    writeFileSync(target, original);
    if (!readFileSync(target).equals(original)) stop(`还原后内容与原来不一致：${repoPath}`);
    if (clean) {
      const status = git(['status', '--porcelain']);
      const others = status.stdout.split('\n').filter((line) => line !== '' && !line.endsWith(` ${repoPath}`));
      if (others.length > 0) {
        console.log('mutate: 注意，工作区还有别的改动：');
        for (const line of others) console.log(`  ${line}`);
      }
    }
    console.log(`mutate: 已还原 ${repoPath}（命令退出码 ${commandStatus}）`);
  }
}
if (spawnError !== undefined) stop(`命令跑不起来：${spawnError}`);
process.exit(commandStatus);
