#!/usr/bin/env node
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { findPresetPatchConfig, loadPresetYamlParser, parsePresetYaml, presetPlugin } from './lib/preset-yaml.mjs';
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
const requireKernel = process.env.DSH_REQUIRE_KERNEL === '1' || process.env.DSH_REQUIRE_KERNEL === 'true';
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
  if (requireKernel) {
    console.error(`preset-compose: 要求 DSH_REQUIRE_KERNEL 内核可用，但无法定位内核（${error.message}）`);
    process.exit(2);
  }
  console.log(`preset-compose: 跳过（${error.message}）——组合解析要本机已装内核，CI 上跑不了`);
  process.exit(0);
}

let parseEntryYaml;
try {
  parseEntryYaml = await loadPresetYamlParser(root, kernel);
} catch (error) {
  console.error(`preset-compose: 载入内核的 YAML 解析器失败：${error.message}`);
  process.exit(2);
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

  let entries;
  let declaredConfig;
  try {
    entries = parsePresetYaml(parseEntryYaml, stdout, dumpPath);
    declaredConfig = findPresetPatchConfig(parsePresetYaml(parseEntryYaml, readFileSync(patch, 'utf8'), patch), id);
  } catch (error) {
    return { id, ok: false, reason: error.message, stderr: stderr.trim(), dumpPath };
  }
  const entry = Array.isArray(entries) ? entries.find((row) => row?.id === `preset-${id}`) : undefined;
  if (entry === undefined) return { id, ok: false, reason: `组合树里没有 preset-${id} 行（没有哪条 bundle 组合出它）`, stderr: stderr.trim(), dumpPath };

  const problems = [];
  const { config } = entry;
  if (entry.name !== presetPlugin) problems.push(`这一行不是 ${presetPlugin}`);
  if (config?.id !== id) problems.push(`config.id 是 ${JSON.stringify(config?.id)}，与目录名 ${id} 不一致`);
  const declaredOrder = declaredConfig?.order;
  const order = config?.order;
  if (declaredConfig === undefined) {
    problems.push(`patch 里没有声明 config.id 为 ${id} 的 ${presetPlugin}`);
  } else if (declaredOrder !== undefined && !isDeepStrictEqual(order, declaredOrder)) {
    problems.push(`组合出来的 order 是 ${JSON.stringify(order)}，patch 里写的是 ${JSON.stringify(declaredOrder)}`);
  }
  const rows = Array.isArray(config?.plugins)
    ? config.plugins.map((row) => row?.id).filter((rowId) => typeof rowId === 'string' && rowId !== '')
    : [];
  if (rows.length === 0) problems.push('config.plugins 里一行都没有');

  return { id, ok: problems.length === 0, reason: problems.join('；'), rows, order: typeof order === 'number' ? String(order) : undefined, stderr: stderr.trim(), dumpPath };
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
