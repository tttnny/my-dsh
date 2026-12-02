#!/usr/bin/env node
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';

import { currentKernel, dshHome, repoRoot } from './lib/repo.mjs';

const root = repoRoot(resolve(join(import.meta.dirname, '..')));

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (!key.startsWith('--')) {
      out._.push(key);
      continue;
    }
    const next = argv[i + 1];
    out[key.slice(2)] = next === undefined || next.startsWith('--') ? true : ((i += 1), next);
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const profile = typeof args.profile === 'string' ? args.profile : process.env.DSH_PROFILE ?? 'web';
const ids = args.all === true ? undefined : args._;
if (args.all !== true && (ids === undefined || ids.length === 0)) {
  console.error('用法：node tools/preset-compose.mjs <preset-id | --all> [--profile web] [--json]');
  process.exit(2);
}

let kernel;
try {
  kernel = currentKernel(typeof args.dsh === 'string' ? args.dsh : undefined);
} catch (error) {
  console.log(`preset-compose: 跳过（${error.message}）——组合解析要本机已装内核，CI 上跑不了`);
  process.exit(0);
}

const tempHome = join(root, 'tmp/preset-compose/home');
const tempProfile = join(tempHome, 'profiles', profile);
mkdirSync(tempProfile, { recursive: true });
const sourceProfile = join(dshHome(), 'profiles', profile);
for (const file of ['package.json', 'pnpm-lock.yaml']) {
  const from = join(sourceProfile, file);
  if (existsSync(from)) copyFileSync(from, join(tempProfile, file));
}
if (!existsSync(join(tempProfile, 'package.json'))) {
  writeFileSync(join(tempProfile, 'package.json'), `${JSON.stringify({ name: `dsh-profile-${profile}`, private: true }, null, 2)}\n`);
}

function compose(id) {
  const dir = join(root, 'presets', id);
  const patch = join(dir, `${id}.patch.yml`);
  if (!existsSync(patch)) return { id, ok: false, reason: `缺 ${id}.patch.yml` };
  const declaredOrder = /^\s*order:\s*(\d+)\s*$/m.exec(readFileSync(patch, 'utf8'))?.[1];

  const run = spawnSync(kernel.bin, ['--profile', profile, '--patch', patch, '--dump-config'], {
    env: { ...process.env, DSH_HOME: tempHome },
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  const status = run.status ?? 1;
  const stdout = run.stdout ?? '';
  const stderr = (run.stderr ?? '').split('\n').filter((line) => line !== '' && !/^dsh: skipping profile bundle /.test(line)).join('\n');

  const dumpPath = join(root, 'tmp/preset-compose', `${id}.dump.yml`);
  mkdirSync(join(root, 'tmp/preset-compose'), { recursive: true });
  writeFileSync(dumpPath, stdout);

  if (status !== 0) {
    return { id, ok: false, reason: `--dump-config 退出码 ${status}`, stderr: stderr.trim(), dumpPath };
  }

  const lines = stdout.split('\n');
  const at = lines.indexOf(`- id: preset-${id}`);
  if (at === -1) return { id, ok: false, reason: `组合树里没有 preset-${id} 行（没有哪条 bundle 组合出它）`, stderr: stderr.trim(), dumpPath };
  let end = at + 1;
  while (end < lines.length && !/^(- |# )/.test(lines[end])) end += 1;
  const block = lines.slice(at, end).join('\n');
  const problems = [];
  if (!/^\s{2}name: '@deepseek-ai\/dsh-agent-preset'$/m.test(block)) problems.push('这一行不是 @deepseek-ai/dsh-agent-preset');
  const configId = /^\s{4}id:\s*(\S+)\s*$/m.exec(block)?.[1];
  if (configId !== id) problems.push(`config.id 是 ${JSON.stringify(configId)}，与目录名 ${id} 不一致`);
  const order = /^\s{4}order:\s*(\d+)\s*$/m.exec(block)?.[1];
  if (declaredOrder !== undefined && order !== declaredOrder) {
    problems.push(`组合出来的 order 是 ${order}，patch 里写的是 ${declaredOrder}`);
  }
  const rows = [...block.matchAll(/^\s{6}- id:\s*(\S+)\s*$/gm)].map((match) => match[1]);
  if (rows.length === 0) problems.push('config.plugins 里一行都没有');

  return { id, ok: problems.length === 0, reason: problems.join('；'), rows, order, stderr: stderr.trim(), dumpPath };
}

const presetIds = ids ?? readdirSync(join(root, 'presets'), { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && existsSync(join(root, 'presets', entry.name, `${entry.name}.patch.yml`)))
  .map((entry) => entry.name);
const missing = presetIds.filter((id) => !existsSync(join(root, 'presets', id, `${id}.patch.yml`)));
for (const id of missing) console.error(`preset-compose: presets/${id}/${id}.patch.yml 不存在`);

const results = presetIds.filter((id) => !missing.includes(id)).map(compose);
const failed = results.filter((result) => !result.ok);

if (args.json === true) {
  console.log(JSON.stringify(results, null, 2));
} else {
  for (const result of results) {
    if (result.ok) {
      console.log(`preset-compose: ok（${result.id}：组合 ${result.rows.length} 行，order ${result.order}）`);
      if (result.stderr !== '') console.log(`  提示：${result.stderr.split('\n')[0]}`);
    } else {
      console.error(`preset-compose: 不通过（${result.id}）：${result.reason}`);
      if (result.stderr) for (const line of result.stderr.split('\n').slice(0, 10)) console.error(`  ${line}`);
      if (result.dumpPath) console.error(`  组合树在 ${result.dumpPath}`);
    }
  }
}

if (failed.length > 0 || missing.length > 0) process.exit(1);
rmSync(join(root, 'tmp/preset-compose/home'), { recursive: true, force: true });
process.exit(0);
