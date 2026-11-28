#!/usr/bin/env node
/**
 * 宿主半边的装载冒烟：在本机再起一个 DSH 实例，看本仓的包能不能真的挂上去。
 *
 *   1. 在 tmp/host-smoke/ 下复制一份当前 DSH_HOME（不带 sessions / storages / attachments / cache），
 *      并把 profile 里 @lynn123411/* 的软链改写成指向本仓库的绝对路径——那份副本因此不会
 *      反写正在跑的那份 profile；
 *   2. 用 `port: 0` + `printUrl` 的覆盖层起一个实例（不改端口、不开浏览器、不碰启动器）；
 *   3. 登录换 cookie，判四件事：实例起来了、首页 200、启动日志里没有装载异常、
 *      每个声明了 dsh.client 的本仓插件都能从 `/plugins/??<包名>/client.js&rev=…` 取到；
 *   4. 收掉进程。--serve 保留进程供浏览器验收，按 Ctrl+C 结束。失败时保留 home 与日志。
 *
 * 用法：
 *   node tools/host-smoke.mjs                      # 当前 profile（$DSH_PROFILE，默认 web）
 *   node tools/host-smoke.mjs --profile web
 *   node tools/host-smoke.mjs --compose-only       # 只跑 --dump-config（0.1 秒，先排除组合问题）
 *   node tools/host-smoke.mjs --serve              # 冒烟通过后保留实例，打印根地址与凭据文件路径
 *   node tools/host-smoke.mjs --keep               # 跑完保留 home 与日志
 * 退出码：0 装载通过，1 装载不通过，2 跑不起来。
 */
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join, resolve } from 'node:path';

import { clientBundleUrls } from './lib/client-bundles.mjs';
import { currentKernel, dshHome, listPackages, repoRoot } from './lib/repo.mjs';
import { exchangeWebLogin } from './lib/web-login.mjs';

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** 逐个解析 `--k v` 与 `--flag`。 */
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

/**
 * 起一个子进程，轮询到退出或等到 marker 出现（或超时）。
 * @param {string[]} argv - 可执行文件与参数。
 * @param {number} timeoutMs - 毫秒上限。
 * @param {(output: string) => string|undefined} [marker] - 每轮拿当前输出调一次，返回非 undefined 即算等到。
 */
async function run(argv, timeoutMs, marker) {
  const child = spawn(argv[0], argv.slice(1), { env: { ...process.env, DSH_HOME: tempHome }, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  let matched;
  let exited;
  let forceStop;
  const closed = new Promise((resolve) => {
    child.once('error', (error) => { output += `${error.message}\n`; });
    child.once('close', (code) => {
      clearTimeout(forceStop);
      exited = code ?? 1;
      resolve(exited);
    });
  });
  const kill = () => {
    if (exited !== undefined || forceStop !== undefined) return closed;
    child.kill('SIGTERM');
    forceStop = setTimeout(() => child.kill('SIGKILL'), 5_000).unref();
    return closed;
  };
  const result = (status) => ({
    status,
    marker: matched,
    get output() { return output; },
    closed,
    kill,
  });
  const onData = (chunk) => {
    output += chunk.toString();
    if (marker !== undefined && matched === undefined) matched = marker(output);
  };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (exited !== undefined) return result(exited);
    if (matched !== undefined) return result(0);
    if (Date.now() > deadline) {
      await kill();
      return result(null);
    }
    await sleep(100);
  }
}

/** 日志末尾若干非空行。 */
const logTail = (text, count) => text.split('\n').filter((line) => line !== '').slice(-count);
const redactLogin = (text) => text.replace(/([?&]token=)[^\s&#]+/g, '$1[已隐藏]');

const args = parseArgs(process.argv.slice(2));
if (args.serve !== undefined && (args.serve !== true || args['compose-only'] !== undefined)) {
  console.error('host-smoke: --serve 不接收参数，且不能与 --compose-only 同用');
  process.exit(2);
}
const root = repoRoot(resolve(join(import.meta.dirname, '..')));
const profile = typeof args.profile === 'string' ? args.profile : process.env.DSH_PROFILE ?? 'web';
const home = dshHome();
const sourceProfile = join(home, 'profiles', profile);
if (!existsSync(sourceProfile)) {
  console.error(`host-smoke: ${sourceProfile} 不存在——先给这个 profile 装一次（dsh plugin --profile ${profile} add …）`);
  process.exit(2);
}

let kernel;
try {
  kernel = currentKernel(typeof args.dsh === 'string' ? args.dsh : undefined);
} catch (error) {
  console.error(`host-smoke: ${error.message}`);
  process.exit(2);
}

const workRoot = join(root, 'tmp/host-smoke');
mkdirSync(workRoot, { recursive: true });
const workspace = mkdtempSync(join(workRoot, 'run-'));
const tempHome = join(workspace, 'home');
const tempProfile = join(tempHome, 'profiles', profile);
const logPath = join(workspace, `${profile}.log`);
const overlayPath = join(workspace, 'overlay.yml');

// ── 1. 复制一份 home（不碰正在服务的那份） ──────────────────────────────────
const SKIP = new Set(['sessions', 'storages', 'attachments', 'cache', 'bot', '.DS_Store', '.pnpm-store']);
mkdirSync(tempHome);
for (const entry of readdirSync(home, { withFileTypes: true })) {
  if (SKIP.has(entry.name)) continue;
  cpSync(join(home, entry.name), join(tempHome, entry.name), { recursive: true, dereference: false, verbatimSymlinks: true });
}

// profile 里的软链是在原地写的相对路径，搬进 tmp 就指丢了——改写成指向本仓库的绝对软链。
const ownPackages = listPackages(root);
const linkDir = join(tempProfile, 'node_modules/@lynn123411');
let relinked = 0;
for (const entry of ownPackages) {
  const path = join(linkDir, entry.name.split('/')[1]);
  // 用 lstat 判存在：复制过来的软链是相对路径，在这里已经是断链，existsSync 会答 false。
  try {
    lstatSync(path);
  } catch {
    continue;
  }
  rmSync(path, { recursive: true, force: true });
  symlinkSync(entry.dir, path, 'dir');
  relinked += 1;
}

writeFileSync(overlayPath, [
  '# tools/host-smoke.mjs 的覆盖层：换端口、不弹浏览器、把地址打出来。只在副本 home 上生效。',
  '- id: webserver',
  '  config:',
  '    host: 127.0.0.1',
  '    port: 0',
  '    compression: gzip',
  '- id: web-runtime',
  '  config:',
  '    openBrowser: false',
  '    printUrl: true',
  '',
].join('\n'));

console.log(`host-smoke: 副本 home ${tempHome.replace(`${root}/`, '')}（软链重指 ${relinked} 个包）`);
console.log(`host-smoke: 内核 ${kernel.version}，profile ${profile}`);

// ── 2. 组合解析：先花 0.1 秒排除「连组合都过不去」 ──────────────────────────
const compose = await run([kernel.bin, '--profile', profile, '--dump-config'], 60_000);
if (compose.status !== 0) {
  console.error('host-smoke: --dump-config 没通过，装载无从谈起');
  for (const line of logTail(compose.output, 20)) console.error(`  ${line}`);
  process.exit(1);
}
const missingBundles = [...compose.output.matchAll(/skipping profile bundle "([^"]+)"/g)]
  .map((match) => match[1])
  .filter((name) => name.startsWith('@lynn123411/'));
if (missingBundles.length > 0) {
  console.error(`host-smoke: 组合阶段就有本仓 bundle 解析不到：${missingBundles.join('、')}`);
  console.error('  node tools/dev-link.mjs 看开发副本状态');
  process.exit(1);
}
console.log('host-smoke: 组合解析通过（本仓 bundle 全部解析到）');
if (args['compose-only'] === true) {
  rmSync(workspace, { recursive: true, force: true });
  process.exit(0);
}

// ── 3. 起实例 ──────────────────────────────────────────────────────────────
const boot = await run([kernel.bin, '--profile', profile, '--patch', overlayPath], 90_000,
  (output) => /dsh web: (http\S+)(?=\s)/.exec(output)?.[1]);

const saveLog = () => writeFileSync(logPath, redactLogin(boot.output), { mode: 0o600 });
if (boot.status !== 0 || boot.marker === undefined) {
  await boot.kill();
  saveLog();
  console.error('host-smoke: 没有可用实例地址，日志末尾：');
  for (const line of logTail(redactLogin(boot.output), 30)) console.error(`  ${line}`);
  console.error(`  完整日志 ${logPath.replace(`${root}/`, '')}`);
  process.exit(1);
}
const login = new URL(boot.marker);
const webRoot = new URL(login.href);
webRoot.search = '';
console.log(`host-smoke: 实例起来了 ${webRoot.href}`);

// ── 4. 判据 ────────────────────────────────────────────────────────────────
const failures = [];
const check = (label, ok, detail = '') => {
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${label}${detail === '' ? '' : `（${detail}）`}`);
  if (!ok) failures.push(label);
};

try {
  const cookie = await exchangeWebLogin(login);
  check('Token 登录交换通过', true);
  const request = (target) => fetch(new URL(target, webRoot), {
    redirect: 'manual',
    headers: { cookie: `${cookie.name}=${cookie.value}` },
    signal: AbortSignal.timeout(10_000),
  });
  const index = await request('');
  check('首页 200', index.status === 200, `HTTP ${index.status}`);
  const addresses = clientBundleUrls(await index.text());
  const packagesByAddress = new Map();

  for (const entry of ownPackages.filter((item) => item.pkg.dsh?.client !== undefined)) {
    const address = addresses.get(entry.name);
    if (address === undefined) {
      check(`${entry.name}/client.js 在首页清单里`, false);
      continue;
    }
    if (!packagesByAddress.has(address)) packagesByAddress.set(address, []);
    packagesByAddress.get(address).push(entry.name);
  }
  for (const [address, names] of packagesByAddress) {
    const bundle = await request(address);
    const { byteLength } = await bundle.arrayBuffer();
    check(`客户端 bundle 取得到：${names.join('、')}`, bundle.status === 200 && byteLength > 0, `HTTP ${bundle.status}，${byteLength} 字节`);
  }

  // 加载期异常：这几条是宿主日志里装载失败的长相（见 docs/rules/client-wiring.md、dev-copy.md）。
  const patterns = [
    /Cannot find package/,
    /plugin tree failed to load/,
    /failed to import:/,
    /never started/,
    /skipping profile bundle "@lynn123411\//,
  ];
  const bad = boot.output.split('\n').filter((line) => patterns.some((pattern) => pattern.test(line)));
  check('启动日志里没有装载异常', bad.length === 0, bad.length === 0 ? '' : bad[0].slice(0, 120));
} catch (error) {
  check('探针跑完', false, error.message);
}

saveLog();
console.log(`host-smoke: 日志 ${logPath.replace(`${root}/`, '')}`);
if (failures.length > 0) {
  await boot.kill();
  console.error(`host-smoke: FAIL（${failures.length}）——副本 home 与日志都留着看现场`);
  process.exit(1);
}
console.log('host-smoke: PASS');

if (args.serve === true) {
  const loginFile = join(workspace, 'login-url');
  let stopped = false;
  const stop = () => { stopped = true; void boot.kill(); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  try {
    writeFileSync(loginFile, `${login.href}\n`, { mode: 0o600, flag: 'wx' });
    console.log(`host-smoke: 浏览器验收地址 ${webRoot.href}，--login-file ${loginFile.replace(`${root}/`, '')}，按 Ctrl+C 结束`);
    const code = await boot.closed;
    if (!stopped) {
      console.error(`host-smoke: 验收实例提前退出（${code}）`);
      process.exitCode = 1;
    }
  } finally {
    await boot.kill();
    rmSync(loginFile, { force: true });
    process.off('SIGINT', stop);
    process.off('SIGTERM', stop);
    saveLog();
  }
} else {
  await boot.kill();
}
if (args.keep !== true) rmSync(tempHome, { recursive: true, force: true });
