#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { clientBundleUrls } from './lib/client-bundles.mjs';
import { bootWeb, bundleLoadErrors, redactLogin, runWithHome } from './lib/host-start.mjs';
import { defaultRegistry, readRegistry, waitForPublishedPackage } from './lib/npm-registry.mjs';
import { compareVersions, listPackages, readJson, repoRoot } from './lib/repo.mjs';
import { exchangeWebLogin } from './lib/web-login.mjs';
import { startTimer, timed } from './lib/release-timing.mjs';

const versionPattern = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/u;

const USAGE = `用法：node tools/verify-release.mjs <发布记录 JSON> [选项]

在隔离环境安装发布记录里的 npm 包，冷启动 Web 验证客户端。

位置参数：
  <发布记录 JSON>     CI 产出的回执（name / version / tag / sha256）

选项：
  -h, --help          显示本帮助并退出
  --dsh <版本>         指定验收内核版本（默认取工具基线快照或 engines.dsh 下界）
  --dsh-bin <路径>     用本机已有的 dsh，不安装内核
  --registry <URL>     注册表，默认 ${defaultRegistry}

验收范围：隔离 profile 安装与 dsh plugin 参数透传、Web 首页清单与客户端 bundle HTTP 下载核对、
启动日志中的版本不符跳过/插件禁用/加载失败拒绝关键字；不在浏览器里执行 client.js 或校验渲染（页面交互请用 ego-browser）。

会联网（下载发布包）；会启动 npm 与 dsh 子进程；临时工作区建在仓库 tmp/ 下，结束时删除。`;

export function fetchVerifiedArchive(registry, entry, options = {}) {
  const { name, version, sha256 } = entry;
  const spec = `${name}@${version}`;
  const elapsed = startTimer(spec);
  return waitForPublishedPackage(registry, name, [entry], {
    onVisible: elapsed,
    ...options,
    async read(packument, timeout) {
      const { tarball, integrity } = packument.versions[version].dist ?? {};
      if (!tarball || !integrity) return undefined;
      const url = new URL(tarball);
      if (url.origin !== new URL(registry).origin || url.username || url.password) {
        throw new Error(`${spec} 的压缩包地址与注册表来源不同`);
      }
      const bytes = await readRegistry(url, 'arrayBuffer', timeout);
      if (bytes === undefined) return undefined;
      const archive = Buffer.from(bytes);
      const sri = 'sha512-' + createHash('sha512').update(archive).digest('base64');
      const digest = createHash('sha256').update(archive).digest('hex');
      if (!integrity.split(/\s+/u).includes(sri) || digest !== sha256) {
        throw new Error(`${spec} 的压缩包完整性与 npm 或 CI 发布记录不符`);
      }
      elapsed('压缩包通过 npm 和 CI 哈希校验');
      return archive;
    },
  });
}

export function selectReleasedPackages(root, receipt, options = {}) {
  const packages = new Map(listPackages(root).map(({ pkg }) => [pkg.name, pkg]));
  if (!Array.isArray(receipt) || receipt.length === 0) throw new Error('发布记录为空或格式错误');
  const seen = new Set();
  return receipt.map((entry) => {
    const { name, version, tag, sha256 } = entry ?? {};
    const pkg = packages.get(name);
    if (pkg?.version !== version || !pkg?.dsh?.bundle || seen.has(name) || !versionPattern.test(version) ||
        typeof tag !== 'string' || tag.trim() === '' || !/^[a-f0-9]{64}$/u.test(sha256)) {
      throw new Error(`发布记录与当前提交不符：${name}@${version}`);
    }
    const range = pkg.engines?.dsh;
    const dshVersion = typeof range === 'string' ? range.match(/(\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?)/u)?.[1] : undefined;
    if (range !== undefined && (typeof range !== 'string' || range.trim() === '' || !dshVersion || !/^[0-9A-Za-z~^<>=\s.|*+-]+$/u.test(range))) {
      throw new Error(`${name} 的 engines.dsh 不是合法 SemVer 范围：${JSON.stringify(range)}`);
    }
    if (dshVersion === undefined && (options.dsh === undefined || !versionPattern.test(options.dsh))) {
      throw new Error(`${name} 缺明确的 engines.dsh 版本基线；请用 --dsh <版本> 指定验收内核版本`);
    }
    seen.add(name);
    return { name, version, tag, sha256, dshVersion, client: Boolean(pkg.dsh.client) };
  });
}

export function baselineDshVersion(root) {
  for (const rel of ['tools/lib/host-baseline-snapshot.json', 'scripts/check/host-baseline-snapshot.json']) {
    const path = join(root, rel);
    if (existsSync(path)) {
      const v = readJson(path)?.dshVersion;
      if (typeof v === 'string' && versionPattern.test(v)) return v;
    }
  }
  return undefined;
}

async function runChecked(home, label, argv, timeoutMs) {
  const { status, output } = await timed(label, () => runWithHome(home, argv, timeoutMs));
  if (status !== 0) {
    const tail = redactLogin(output.trim()).split('\n').slice(-30).join('\n');
    throw new Error(`${label}失败（${status === null ? '超时' : `退出码 ${status}`}）\n${tail}`);
  }
  return output;
}

async function checkWeb(bin, home, profile, overlay, entries) {
  const boot = await bootWeb(bin, home, profile, overlay);
  try {
    if (boot.status !== 0 || !boot.marker) throw new Error('隔离 Web 未提供登录地址');
    const login = new URL(boot.marker);
    const root = new URL(login.pathname, login.origin);
    const cookie = await exchangeWebLogin(login);
    const request = (url) => fetch(url, {
      redirect: 'manual', headers: { cookie: `${cookie.name}=${cookie.value}` }, signal: AbortSignal.timeout(10_000),
    });
    const page = await request(root);
    if (!page.ok) throw new Error(`隔离 Web 首页返回 HTTP ${page.status}`);
    const bundles = clientBundleUrls(await page.text());
    const clientUrls = new Set(entries.filter(({ client }) => client).map(({ name }) => {
      const url = bundles.get(name);
      if (!url) throw new Error(`隔离 Web 首页未登记 ${name} 客户端`);
      return new URL(url, root).href;
    }));
    for (const url of clientUrls) {
      const bundle = await request(url);
      if (!bundle.ok || (await bundle.arrayBuffer()).byteLength === 0) throw new Error('隔离 Web 客户端包下载失败');
    }
    const failures = bundleLoadErrors(boot.output);
    if (failures.length > 0) throw new Error(`隔离 Web 启动日志存在 bundle 装载错误（共 ${failures.length} 行）：\n${failures.slice(0, 10).join('\n')}`);
  } catch (error) {
    const tail = redactLogin(boot.output.trim()).split('\n').slice(-30).join('\n');
    throw new Error(`${error.message}\n${tail}`, { cause: error });
  } finally {
    await boot.kill();
  }
}

export async function prepareRelease(entries, prepare, download) {
  const [kernel, ...archives] = await Promise.allSettled([
    timed('准备隔离 DSH 环境', prepare),
    ...entries.map(async (entry) => download(entry)),
  ]);
  const failures = [kernel, ...archives].filter((result) => result.status === 'rejected');
  if (failures.length) throw new Error(failures.map(({ reason }) => reason.message ?? String(reason)).join('\n'));
  return archives.map(({ value }) => value);
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(USAGE);
    return;
  }
  for (const arg of argv) {
    if (!arg.startsWith('-')) continue;
    if (arg === '--dsh' || arg === '--dsh-bin' || arg === '--registry' || arg.startsWith('--dsh=') || arg.startsWith('--dsh-bin=') || arg.startsWith('--registry=')) continue;
    throw new Error(`认不得的参数 ${arg}；用 --help 看用法`);
  }
  const { values, positionals } = parseArgs({
    args: argv, allowPositionals: true, options: { dsh: { type: 'string' }, 'dsh-bin': { type: 'string' }, registry: { type: 'string' } },
  });
  if (positionals.length !== 1) throw new Error('用法：verify-release.mjs <发布记录 JSON> [--dsh 版本] [--dsh-bin 路径] [--registry URL]；用 --help 看完整用法');
  const root = repoRoot(import.meta.dirname);
  const entries = selectReleasedPackages(root, readJson(positionals[0]), { dsh: values.dsh });
  const registry = (values.registry ?? defaultRegistry).replace(/\/+$/u, '');
  const tmp = join(root, 'tmp');
  mkdirSync(tmp, { recursive: true });
  const workspace = mkdtempSync(join(tmp, 'verify-release-'));
  const home = join(workspace, 'home');
  const profile = 'release-check';
  try {
    const declared = entries.map(({ dshVersion }) => dshVersion).filter(Boolean).sort(compareVersions);
    const version = values.dsh ?? baselineDshVersion(root) ?? declared.at(-1);
    if (!version || !versionPattern.test(version)) throw new Error(`验收目标内核版本无效或缺失：${version ?? '（无）'}；请用 --dsh <精确版本> 指定`);
    const kernel = join(workspace, 'kernel');
    const bin = values['dsh-bin'] === undefined ? join(kernel, 'node_modules/.bin/dsh') : resolve(values['dsh-bin']);
    const archives = await prepareRelease(entries, async () => {
      if (values['dsh-bin'] === undefined) {
        await runChecked(home, `安装 DSH ${version}`, ['npm', 'install', '--prefix', kernel,
          '--no-audit', '--no-fund', '--registry', registry, `@deepseek-ai/dsh@${version}`], 5 * 60_000);
      }
      const installedVersion = (await runChecked(home, '读取 DSH 版本', [bin, '--version'], 30_000)).trim();
      if (installedVersion !== version) throw new Error(`验收需要 DSH ${version}，实际为 ${installedVersion}`);
      await runChecked(home, '创建隔离 Web profile', [bin, '--profile', profile, '--from-default-profile', 'web', '--dump-config'], 60_000);
    }, async (entry) => {
      const bytes = await fetchVerifiedArchive(registry, entry);
      const path = join(workspace, `${entry.name.replace(/^@/u, '').replace('/', '-')}-${entry.version}.tgz`);
      writeFileSync(path, bytes);
      return path;
    });
    await runChecked(home, '安装已验证的发布包', [bin, 'plugin', '--profile', profile, 'add',
      '--ignore-scripts', '--registry', registry, ...archives], 5 * 60_000);
    for (const { name, version } of entries) {
      const installed = readJson(join(home, 'profiles', profile, 'node_modules', name, 'package.json'));
      if (installed.name !== name || installed.version !== version) throw new Error(`已安装的 ${name} 与发布记录不符`);
    }
    await timed('Web 冷启动与客户端检查', () => checkWeb(bin, home, profile, join(workspace, 'overlay.yml'), entries));
    console.log(`verify-release: ${entries.length} 个 npm 包安装通过，DSH ${version} 隔离 Web 冷启动通过`);
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await main();
  } catch (error) {
    console.error(`verify-release: ${error.message}`);
    process.exitCode = 1;
  }
}
