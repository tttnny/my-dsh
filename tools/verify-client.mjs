#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';

import { clientBundleUrls, countBundleMarker } from './lib/client-bundles.mjs';
import { listPackages, repoRoot } from './lib/repo.mjs';
import { exchangeWebLogin, resolveWebLogin } from './lib/web-login.mjs';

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
const root = repoRoot(resolve(import.meta.dirname, '..'));
const wanted = args._[0];
if (wanted === undefined) {
  console.error('用法：node tools/verify-client.mjs <包名 | 包目录名> [--needle <文本>] [--build] [--json] [--url <Web GUI 根地址>] [--login-file <启动入口文件>]');
  console.error('说明：只做首页 bundle 清单与 bundle 字节/needle 核对，不在浏览器执行 client.js；Web 交互与渲染验证请用 ego-browser。');
  process.exit(2);
}

const packages = listPackages(root);
const entry = packages.find((item) => item.name === wanted)
  ?? packages.find((item) => item.rel === wanted)
  ?? packages.find((item) => item.rel === `plugins/${wanted}` || item.rel === `presets/${wanted}`)
  ?? packages.find((item) => item.name.endsWith(`/${wanted}`));
if (entry === undefined) {
  console.error(`verify-client: 认不出这个包：${wanted}`);
  console.error(`  仓库里的包：${packages.map((item) => item.name).join('、')}`);
  process.exit(2);
}
if (entry.pkg.dsh?.client === undefined) {
  console.error(`verify-client: ${entry.name} 没有 dsh.client 声明——它没有浏览器半边，没有 bundle 可取`);
  process.exit(2);
}

function refuse(message) {
  console.error(`verify-client: ${message}`);
  process.exit(2);
}

if ('auth' in args) refuse('请用 --login-file 提供独立验证实例的启动入口文件');

let rootUrl, login;
try {
  ({ root: rootUrl, login } = resolveWebLogin(args.url ?? process.env.DSH_WEB_URL, args['login-file']));
} catch (error) {
  refuse(error.message);
}

if (args.build === true) {
  const scripts = entry.pkg.scripts ?? {};
  if (scripts.build === undefined) {
    console.error(`verify-client: ${entry.name} 没有 build 脚本——手写源码形态的包不用构建`);
    process.exit(2);
  }
  try {
    execFileSync('pnpm', ['run', 'build'], { cwd: entry.dir, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' });
    console.error(`verify-client: 已构建（${entry.name}）`);
  } catch (error) {
    console.error(`verify-client: 构建失败：\n${(error.stdout ?? '') + (error.stderr ?? '')}`);
    process.exit(1);
  }
}

let cookie;
try {
  cookie = await exchangeWebLogin(login);
} catch (error) {
  refuse(error.message);
}

async function request(relative) {
  try {
    return await fetch(new URL(relative, rootUrl), {
      redirect: 'manual',
      headers: { cookie: `${cookie.name}=${cookie.value}` },
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    refuse('请求 Web GUI 失败');
  }
}

const index = await request('');
if (index.status !== 200) {
  console.error(`verify-client: 首页答 ${index.status}`);
  process.exit(2);
}
const html = await index.text();

const target = clientBundleUrls(html).get(entry.name);
if (target === undefined) {
  console.error(`verify-client: 首页清单里没有 ${entry.name}/client.js（确认包已加入 dsh.profile.bundles 且 cordis.patch.yml 有根层裸包名 insert 行并已重组）`);
  process.exit(1);
}
const rev = /[&?]rev=([^&"'\s]+)/.exec(target)?.[1];

const bundle = await request(target);
if (bundle.status !== 200) {
  console.error(`verify-client: bundle 答 ${bundle.status}（rev=${rev ?? '（首页里没写）'}）`);
  process.exit(1);
}
const body = await bundle.text();
const digest = createHash('sha256').update(body).digest('hex').slice(0, 12);

const needle = typeof args.needle === 'string' ? args.needle : undefined;
const hits = needle === undefined ? undefined : countBundleMarker(body, needle);
const report = {
  package: entry.name,
  rev: rev ?? null,
  bytes: Buffer.byteLength(body),
  sha256_12: digest,
  needle: needle ?? null,
  needleHits: hits ?? null,
};

if (args.json === true) console.log(JSON.stringify(report, null, 2));
else console.log(`verify-client: ${entry.name} rev=${rev ?? '（无）'} ${(report.bytes / 1024).toFixed(0)} KB sha256=${digest}`);

if (needle !== undefined && hits === 0) {
  console.error(`verify-client: ${rootUrl.href} 提供的 bundle（rev=${rev ?? '无'}）没有「${needle}」`);
  console.error('  先确认 pnpm build 生成的入口包含该标记，再核对实例的 profile 和开发软链。需要时重新组合该 profile，重跑本命令通过后再刷新浏览器。');
  process.exit(1);
}
if (needle !== undefined) {
  console.log(`verify-client: ok（命中「${needle}」${hits} 次）`);
}
process.exit(0);
