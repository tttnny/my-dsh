#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { basename } from 'node:path';

import { listPackages, repoRoot } from './lib/repo.mjs';
import { startTimer } from './lib/release-timing.mjs';

const USAGE = `用法：node tools/publish-plan.mjs [选项]

对照 package.json 与 registry 生成发布计划；不给 --packages 时自动挑可发的包。

选项：
  -h, --help          显示本帮助并退出
  --packages <列表>    只判定这些包：包名、目录名，或 plugins/、presets/ 下的包路径；逗号或空白分隔
  --dry-run           按打包判定；配合 --packages 时不查 registry
  --json              JSON 写 stdout，摘要写 stderr

会联网：每个候选包跑一次 npm view 查 registry；不写文件。`;

const argv = process.argv.slice(2);
if (argv.includes('--help') || argv.includes('-h')) {
  console.log(USAGE);
  process.exit(0);
}

const planned = startTimer('生成发布计划');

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
  console.error(`publish-plan: ${message}`);
  process.exit(code);
}

const args = parseArgs(argv);
const known = new Set(['packages', 'json', 'dry-run']);
for (const key of Object.keys(args)) {
  if (!known.has(key)) stop(`认不得的参数 --${key}；只认 --packages、--json 与 --dry-run，--help 看用法`);
}
const json = args.json === true;
const dryRun = args['dry-run'] === true;
const packagesArg = typeof args.packages === 'string' ? args.packages : '';

const root = repoRoot(import.meta.dirname);
const packages = listPackages(root);

function publishedVersions(name) {
  const result = spawnSync('npm', ['view', name, 'versions', '--json', '--fetch-retries=0', '--fetch-timeout=10000'], { encoding: 'utf8' });
  if (result.error !== undefined) stop(`跑不起来 npm：${result.error.message}`);
  const output = (result.stdout ?? '').trim();
  if (result.status !== 0) {
    const text = `${result.stdout ?? ''}\n${result.stderr ?? ''}`;
    if (/E404|404 Not Found|is not in this registry/i.test(text)) return [];
    stop(`查 registry 失败（${name}）：${text.trim().split('\n').slice(-3).join(' ')}`);
  }
  if (output === '') return [];
  let parsed;
  try {
    parsed = JSON.parse(output);
  } catch {
    stop(`读不懂 npm view 的输出（${name}）：${output.slice(0, 200)}`);
  }
  return Array.isArray(parsed) ? parsed : [parsed];
}

const index = new Map();
for (const entry of packages) {
  for (const token of [entry.name, entry.name.split('/').pop(), entry.rel, basename(entry.dir)]) {
    index.set(token, entry);
  }
}

const tokens = packagesArg.split(/[\s,，]+/).filter((token) => token !== '');
const explicit = tokens.length > 0;
const candidates = [];
if (!explicit) {
  candidates.push(...packages);
} else {
  const seen = new Set();
  for (const token of tokens) {
    const entry = index.get(token);
    if (entry === undefined) {
      stop(`认不得的包 ${token}；给包名、目录名或 plugins/、presets/ 下的包路径`);
    }
    if (seen.has(entry.rel)) continue;
    seen.add(entry.rel);
    candidates.push(entry);
  }
}

const plan = { publish: [], skip: [], blocked: [] };
for (const entry of candidates) {
  const version = entry.pkg.version;
  const record = { name: entry.name, version, rel: entry.rel };
  if (entry.pkg.private === true) {
    plan.blocked.push({ ...record, reason: 'package.json 写了 "private": true' });
    continue;
  }
  if (entry.pkg.publishConfig?.access !== 'public') {
    plan.blocked.push({ ...record, reason: 'publishConfig.access 不是 "public"，scoped 包会发不出去' });
    continue;
  }
  if (typeof version !== 'string' || version === '') {
    plan.blocked.push({ ...record, reason: 'package.json 没有 version' });
    continue;
  }
  if (!(explicit && dryRun) && publishedVersions(entry.name).includes(version)) {
    if (explicit) {
      plan.blocked.push({ ...record, reason: `registry 上已有 ${version}；先改 package.json 的 version` });
    } else {
      plan.skip.push({ ...record, reason: `registry 上已有 ${version}` });
    }
    continue;
  }
  plan.publish.push(record);
}

const lines = [];
lines.push(explicit ? 'publish-plan: 按 --packages 指定的包判定' : 'publish-plan: 自动挑包（registry 上已有本地版本的包不列）');
for (const entry of plan.publish) lines.push(`${dryRun ? '打包' : '发布'}  ${entry.name}@${entry.version}  ${entry.rel}`);
for (const entry of plan.skip) lines.push(`跳过  ${entry.name}@${entry.version}  ${entry.rel}  ${entry.reason}`);
for (const entry of plan.blocked) lines.push(`拦下  ${entry.name}@${entry.version}  ${entry.rel}  ${entry.reason}`);
lines.push(`publish-plan: ${dryRun ? '可打包' : '可发'} ${plan.publish.length} 个，跳过 ${plan.skip.length} 个，拦下 ${plan.blocked.length} 个`);
if (plan.publish.length === 0 && plan.blocked.length === 0) {
  lines.push('publish-plan: 没有可发的包——先改要发的包 package.json 的 version');
}

const stream = json ? process.stderr : process.stdout;
for (const line of lines) stream.write(`${line}\n`);
if (json) process.stdout.write(`${JSON.stringify(plan, null, 2)}\n`);
planned();
process.exit(plan.blocked.length === 0 && plan.publish.length > 0 ? 0 : 1);
