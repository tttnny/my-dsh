#!/usr/bin/env node
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const DEFAULT_APP = '/Applications/DeepSeek Harness.app';
const DEFAULT_PORT = 9223;
const DEFAULT_TIMEOUT = 15000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function pickTarget(targets, filter) {
  const pages = targets.filter((target) => target.type === 'page' && typeof target.webSocketDebuggerUrl === 'string');
  const matched = filter === undefined || filter === ''
    ? pages
    : pages.filter((target) => [target.id, target.title, target.url].some((value) => String(value ?? '').includes(filter)));
  if (matched.length === 1) return matched[0];
  if (matched.length === 0) throw new Error(`没有匹配的页面目标${filter ? `：${filter}` : ''}；先运行 state 看目标`);
  throw new Error(`匹配到 ${matched.length} 个页面目标，用 --target 指定唯一一个：${matched.map((target) => `${target.id} ${target.title ?? ''}`).join('；')}`);
}

function parseArgs(argv) {
  const flags = {};
  const positionals = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) {
      positionals.push(arg);
      continue;
    }
    const name = arg.slice(2);
    if (name === '') throw new Error('有一个空的 -- 参数');
    if (name in flags) throw new Error(`参数 --${name} 给了两次`);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) {
      flags[name] = true;
    } else {
      flags[name] = next;
      i += 1;
    }
  }
  return { flags, positionals };
}

function refuse(message) {
  console.error(`dsh-desktop: ${message}`);
  process.exit(2);
}

function readNumber(value, name) {
  const number = Number(value);
  if (!Number.isInteger(number) || number <= 0) throw new Error(`--${name} 要是正整数`);
  return number;
}

async function fetchTargets(port) {
  const response = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(2000) });
  if (!response.ok) throw new Error(`桌面壳调试端口返回 HTTP ${response.status}`);
  const list = await response.json();
  return Array.isArray(list) ? list : [];
}

async function waitForTargets(port, timeout) {
  const deadline = Date.now() + timeout;
  let lastError;
  for (;;) {
    try {
      const targets = await fetchTargets(port);
      if (targets.some((target) => target.type === 'page')) return targets;
    } catch (error) {
      lastError = error;
    }
    if (Date.now() >= deadline) {
      const reason = lastError === undefined ? '没有页面目标' : lastError.message;
      throw new Error(`等不到桌面壳调试端口 ${port}：${reason}；先取得用户同意，再运行 launch 或 restart`);
    }
    await sleep(250);
  }
}

function openApp(app, port) {
  spawn('open', ['-a', app, '--args', `--remote-debugging-port=${port}`], { detached: true, stdio: 'ignore' }).unref();
}

function closeApp(app) {
  try {
    execFileSync('pkill', ['-TERM', '-f', `${app}/Contents/MacOS/`], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function appRunning(app) {
  try {
    execFileSync('pgrep', ['-f', `${app}/Contents/MacOS/`], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

async function waitForExit(app, timeout) {
  const deadline = Date.now() + timeout;
  while (appRunning(app)) {
    if (Date.now() >= deadline) throw new Error('桌面 App 没有在超时内退出；先手动退出，再运行 restart');
    await sleep(250);
  }
}

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.seq = 0;
    this.pending = new Map();
    ws.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      if (message.id === undefined) return;
      const entry = this.pending.get(message.id);
      if (entry === undefined) return;
      this.pending.delete(message.id);
      clearTimeout(entry.timer);
      if (message.error) entry.reject(new Error(JSON.stringify(message.error)));
      else entry.resolve(message.result);
    });
    ws.addEventListener('close', () => {
      for (const entry of this.pending.values()) {
        clearTimeout(entry.timer);
        entry.reject(new Error('CDP 连接已关闭'));
      }
      this.pending.clear();
    });
  }

  send(method, params = {}) {
    const id = ++this.seq;
    this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`${method} 超过 15 秒没有回应`));
      }, 15000);
      this.pending.set(id, { resolve, reject, timer });
    });
  }

  close() {
    this.ws.close();
  }
}

async function openCdp(url) {
  const ws = new WebSocket(url);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('CDP WebSocket 连接超时'));
    }, 5000);
    ws.addEventListener('open', () => {
      clearTimeout(timer);
      resolve();
    }, { once: true });
    ws.addEventListener('error', () => {
      clearTimeout(timer);
      reject(new Error('CDP WebSocket 连接失败'));
    }, { once: true });
  });
  return new Cdp(ws);
}

function printTargets(targets) {
  for (const target of targets) {
    if (target.type !== 'page') continue;
    console.log(`${target.id}\t${target.title ?? ''}\t${target.url ?? ''}`);
  }
}

async function evaluate(target, expression) {
  const cdp = await openCdp(target.webSocketDebuggerUrl);
  try {
    return await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
  } finally {
    cdp.close();
  }
}

async function capture(target, path) {
  const cdp = await openCdp(target.webSocketDebuggerUrl);
  try {
    await cdp.send('Page.enable');
    const result = await cdp.send('Page.captureScreenshot', { format: 'png', fromSurface: true, captureBeyondViewport: false });
    mkdirSync(dirname(path), { recursive: true });
    const bytes = Buffer.from(result.data, 'base64');
    writeFileSync(path, bytes);
    return bytes.length;
  } finally {
    cdp.close();
  }
}

function usage() {
  console.log(`用法：
  node tools/dsh-desktop.mjs state [--port 9223] [--json]
  node tools/dsh-desktop.mjs eval <表达式 | -> [--target 子串] [--port 9223] [--json]
  node tools/dsh-desktop.mjs screenshot [输出.png] [--target 子串] [--port 9223] [--json]
  node tools/dsh-desktop.mjs launch [--port 9223] [--app <路径>] [--timeout 15000] [--json]
  node tools/dsh-desktop.mjs restart [--port 9223] [--app <路径>] [--timeout 15000] [--json]

桌面壳默认 /Applications/DeepSeek Harness.app。启动或重启会打开/结束桌面 App，先在对话里取得用户同意。state 和 screenshot 只读页面状态；eval 执行任意表达式，可能改变页面。它们都不替代真实指针验收。`);
}

async function main() {
  if (process.platform !== 'darwin') refuse('只支持 macOS 的 DeepSeek Harness 桌面壳');
  const [command, ...rest] = process.argv.slice(2);
  if (command === undefined || command === '--help' || command === '-h' || command === 'help') {
    usage();
    return;
  }
  let parsed;
  try {
    parsed = parseArgs(rest);
  } catch (error) {
    refuse(error.message);
  }
  const { flags, positionals } = parsed;
  const known = {
    state: ['port', 'json'],
    eval: ['port', 'json', 'target'],
    screenshot: ['port', 'json', 'target'],
    launch: ['port', 'json', 'app', 'timeout'],
    restart: ['port', 'json', 'app', 'timeout'],
  }[command];
  if (known === undefined) refuse(`认不得的命令：${command}`);
  for (const name of Object.keys(flags)) {
    if (!known.includes(name)) refuse(`命令 ${command} 认不得参数 --${name}`);
  }
  let port;
  let timeout;
  try {
    port = flags.port === undefined ? DEFAULT_PORT : readNumber(flags.port, 'port');
    timeout = flags.timeout === undefined ? DEFAULT_TIMEOUT : readNumber(flags.timeout, 'timeout');
  } catch (error) {
    refuse(error.message);
  }
  const filter = typeof flags.target === 'string' ? flags.target : undefined;
  const json = flags.json === true;
  if (command === 'launch' || command === 'restart') {
    if (positionals.length > 0) refuse(`命令 ${command} 不接受位置参数：${positionals.join(' ')}`);
    const app = resolve(typeof flags.app === 'string' ? flags.app : DEFAULT_APP);
    if (!existsSync(app)) refuse(`找不到桌面壳：${app}`);
    let targets = await fetchTargets(port).catch(() => []);
    if (command === 'launch' && targets.some((target) => target.type === 'page')) {
      if (json) console.log(JSON.stringify({ ok: true, port, app, targets }, null, 2));
      else printTargets(targets);
      return;
    }
    if (command === 'launch' && appRunning(app)) {
      throw new Error('桌面 App 已在运行但没有调试端口；先取得用户同意，再运行 restart');
    }
    if (command === 'restart') {
      const stopped = closeApp(app);
      if (stopped) await waitForExit(app, timeout);
    }
    openApp(app, port);
    targets = await waitForTargets(port, timeout);
    if (json) console.log(JSON.stringify({ ok: true, port, app, targets }, null, 2));
    else printTargets(targets);
    return;
  }
  if (positionals.length > 0 && command !== 'eval' && command !== 'screenshot') {
    refuse(`命令 ${command} 不接受位置参数：${positionals.join(' ')}`);
  }
  const targets = await fetchTargets(port).catch((error) => {
    throw new Error(`连不上桌面壳调试端口 ${port}：${error.message}；先取得用户同意，再运行 launch 或 restart`);
  });
  if (command === 'state') {
    if (json) console.log(JSON.stringify({ ok: true, port, targets }, null, 2));
    else printTargets(targets);
    return;
  }
  const target = pickTarget(targets, filter);
  if (command === 'eval') {
    if (positionals.length === 0) refuse('eval 需要一个表达式，或传 - 从标准输入读');
    const expression = positionals.length === 1 && positionals[0] === '-'
      ? readFileSync(0, 'utf8')
      : positionals.join(' ');
    const result = await evaluate(target, expression);
    if (result.exceptionDetails !== undefined) {
      const detail = result.exceptionDetails.exception?.description ?? result.exceptionDetails.text;
      console.error(`dsh-desktop: 表达式抛错：${detail}`);
      process.exitCode = 1;
      return;
    }
    const remote = result.result;
    const value = remote?.value === undefined ? remote?.description : remote.value;
    if (json) console.log(JSON.stringify({ ok: true, value, remote }, null, 2));
    else console.log(typeof value === 'string' ? value : JSON.stringify(value, null, 2));
    return;
  }
  if (command === 'screenshot') {
    if (positionals.length > 1) refuse('screenshot 只收一个输出路径');
    const path = resolve(positionals[0] ?? 'tmp/desktop.png');
    const bytes = await capture(target, path);
    if (json) console.log(JSON.stringify({ ok: true, path, bytes }, null, 2));
    else console.log(`${path}（${bytes} 字节）`);
  }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(`dsh-desktop: ${error.message}`);
    process.exitCode = 1;
  });
}
