#!/usr/bin/env node
import { cpSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { basename, join } from 'node:path';

import { repoRoot } from '../../tools/lib/repo.mjs';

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

function stop(message, code = 2) {
  console.error(`ci-check: ${message}`);
  process.exit(code);
}

const args = parseArgs(process.argv.slice(2));
const keep = args.keep === true;
const unknown = Object.keys(args).filter((key) => key !== 'keep');
if (unknown.length > 0) stop(`认不得的参数：${unknown.map((key) => `--${key}`).join('、')}`);

const root = repoRoot(import.meta.dirname);
const work = join(root, 'tmp/ci-check');
const workRepo = join(work, 'repo');
const workHome = join(work, 'home');
rmSync(work, { recursive: true, force: true });
mkdirSync(workHome, { recursive: true });

const copyFilter = (src) => {
  const name = basename(src);
  if (name === 'node_modules' || name === '.git' || name === 'tmp' || name === '.DS_Store') return false;
  return !name.endsWith('.tgz');
};
for (const entry of readdirSync(root, { withFileTypes: true })) {
  if (['.git', 'node_modules', 'tmp', '.DS_Store'].includes(entry.name) || entry.name.endsWith('.tgz')) continue;
  cpSync(join(root, entry.name), join(workRepo, entry.name), { recursive: true, filter: copyFilter });
}

const env = {
  ...process.env,
  HOME: workHome,
  COREPACK_HOME: join(workHome, 'corepack'),
  DSH_HOME: join(workHome, '.dsh'),
  CI: 'true',
};

function run(executable, commandArgs, cwd) {
  const result = spawnSync(executable, commandArgs, { cwd, env, stdio: 'inherit' });
  if (result.error !== undefined) stop(`跑不起来 ${executable}：${result.error.message}`);
  return result.status ?? 2;
}

console.log(`ci-check: 干净 HOME ${workHome}`);
console.log(`ci-check: 工作区副本 ${workRepo}`);
console.log('\n=== npm run check -- --install');
const checkStatus = run('npm', ['run', 'check', '--', '--install'], workRepo);
if (checkStatus !== 0) {
  console.error(`ci-check: check 退出码 ${checkStatus}；现场保留在 ${work}`);
  process.exit(checkStatus === 2 ? 2 : 1);
}

if (keep) {
  console.log(`\nci-check: ok；按 --keep 保留了现场：${work}`);
} else {
  rmSync(work, { recursive: true, force: true });
  console.log('\nci-check: ok（与 CI 同一套 install 与 check；现场已清掉）');
}
process.exit(0);
