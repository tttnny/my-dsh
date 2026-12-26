#!/usr/bin/env node
import { cpSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { repoRoot } from '../../tools/lib/repo.mjs';

const USAGE = `用法：node scripts/check/reproduce-ci.mjs [选项]

选项：
  --mode <both|no-kernel|with-kernel>   模拟内核档位（默认 both：跑无内核档，有可用内核目录时再跑有内核档）
  --dsh-dir <目录>                      with-kernel 档的 @deepseek-ai/dsh 包目录（或读环境变量 DSH_INSTALL_DIR）
  --keep                                保留 tmp/ci-check 现场供排查
  -h, --help                            显示帮助并退出`;

export function ciChildEnv(workHome, extra = {}) {
  const env = {
    ...process.env,
    HOME: workHome,
    COREPACK_HOME: join(workHome, 'corepack'),
    DSH_HOME: join(workHome, '.dsh'),
    DSH_LAUNCHER_DIR: join(workHome, 'launcher'),
    CI: 'true',
  };
  delete env.DSH_INSTALL_DIR;
  delete env.DSH_KERNEL_VERSION;
  mkdirSync(env.DSH_LAUNCHER_DIR, { recursive: true });
  return { ...env, ...extra };
}

function parseArgs(argv) {
  const out = { mode: 'both' };
  const options = { mode: true, 'dsh-dir': true };
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (key === '-h' || key === '--help') return { help: true };
    if (!key.startsWith('--')) throw new Error(`认不得的参数：${key}`);
    const name = key.slice(2);
    if (name === 'keep') {
      out.keep = true;
      continue;
    }
    if (!options[name]) throw new Error(`认不得的参数：${key}`);
    out[name] = argv[i + 1];
    if (out[name] === undefined || out[name].startsWith('--')) throw new Error(`${key} 需要一个值`);
    i += 1;
  }
  return out;
}

function main(argv) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (error) {
    console.error(`ci-check: ${error.message}`);
    return 2;
  }
  if (args.help) {
    console.log(USAGE);
    return 0;
  }
  if (!['both', 'no-kernel', 'with-kernel'].includes(args.mode)) {
    console.error(`ci-check: --mode 只认 both / no-kernel / with-kernel（现为 ${args.mode}）`);
    return 2;
  }

  const inheritedDshDir = args['dsh-dir'] || process.env.DSH_INSTALL_DIR;
  if (args.mode === 'with-kernel' && !inheritedDshDir) {
    console.error('ci-check: with-kernel 档需要 --dsh-dir 或环境变量 DSH_INSTALL_DIR 指向 @deepseek-ai/dsh 包目录');
    return 2;
  }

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

  mkdirSync(join(work, 'git-hooks'), { recursive: true });
  const gitBase = [
    '-c', 'user.name=ci-check',
    '-c', 'user.email=ci-check@example.invalid',
    '-c', 'commit.gpgsign=false',
    '-c', `core.hooksPath=${join(work, 'git-hooks')}`,
  ];
  const git = (...gitArgs) => spawnSync('git', [...gitBase, ...gitArgs], { cwd: workRepo, encoding: 'utf8' });
  for (const step of [['init', '-q', '-b', 'main'], ['add', '-A'], ['commit', '-qm', 'ci-check 副本基线']]) {
    const result = git(...step);
    if (result.status === 0) continue;
    console.error(`ci-check: 副本 git ${step[0]} 失败：${(result.stderr || result.error?.message || result.status).toString().trim()}`);
    return 2;
  }
  const snapshot = git('rev-parse', '--short', 'HEAD').stdout.trim();

  const baseEnv = ciChildEnv(workHome);
  const run = (executable, commandArgs, cwd, env) => {
    const result = spawnSync(executable, commandArgs, { cwd, env, stdio: 'inherit' });
    if (result.error !== undefined) {
      console.error(`ci-check: 跑不起来 ${executable}：${result.error.message}`);
      return 2;
    }
    return result.status ?? 2;
  };

  let failed = 0;
  console.log(`ci-check: 干净 HOME ${workHome}（DSH_LAUNCHER_DIR 已隔离为空目录）`);
  console.log(`ci-check: 工作区副本 ${workRepo}`);
  console.log(`ci-check: 副本 git 快照 ${snapshot}（模拟干净检出，让 ls-files 与真实仓库一致）`);

  const runNoKernel = () => {
    console.log('\n=== [no-kernel] 无 DSH_INSTALL_DIR 时 --require-kernel 必须失败关闭 ===');
    const gateStatus = run(process.execPath, ['scripts/check/assert-ledger.mjs', '--source-only', '--require-kernel'], workRepo, baseEnv);
    if (gateStatus === 0) {
      console.error('ci-check: 无内核环境下 --require-kernel 居然通过了');
      failed = 1;
    } else {
      console.log(`ci-check: --require-kernel 按预期拒绝无内核环境（退出码 ${gateStatus}）`);
    }
    console.log('\n=== [no-kernel] CI=true 下显式 --no-require-kernel 完整跑检查 ===');
    const checkStatus = run('npm', ['run', 'check', '--', '--install', '--no-require-kernel'], workRepo, baseEnv);
    if (checkStatus !== 0) {
      console.error(`ci-check: no-kernel 完整检查退出码 ${checkStatus}`);
      failed = 1;
    }
  };

  const runWithKernel = () => {
    if (!inheritedDshDir) {
      console.log('\n=== [with-kernel] 未提供 --dsh-dir / DSH_INSTALL_DIR，跳过有内核档 ===');
      return;
    }
    const env = ciChildEnv(workHome, {
      DSH_INSTALL_DIR: resolve(inheritedDshDir),
      DSH_KERNEL_VERSION: process.env.DSH_KERNEL_VERSION ?? '',
    });
    console.log(`\n=== [with-kernel] DSH_INSTALL_DIR=${env.DSH_INSTALL_DIR} 强制 --require-kernel ===`);
    const checkStatus = run('npm', ['run', 'check', '--', '--install', '--require-kernel'], workRepo, env);
    if (checkStatus !== 0) {
      console.error(`ci-check: with-kernel 完整检查退出码 ${checkStatus}`);
      failed = 1;
    }
  };

  if (args.mode === 'both' || args.mode === 'no-kernel') runNoKernel();
  if (args.mode === 'both' || args.mode === 'with-kernel') runWithKernel();

  if (failed !== 0 || args.keep) {
    console.log(`\nci-check: ${failed !== 0 ? '失败' : 'ok'}；现场保留在 ${work}`);
    return failed !== 0 ? 1 : 0;
  }
  rmSync(work, { recursive: true, force: true });
  console.log('\nci-check: ok（现场已清掉）');
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main(process.argv.slice(2)));
}
