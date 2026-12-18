import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setImmediate } from 'node:timers/promises';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(process.argv[2] ?? join(here, '..'));
const repoRoot = resolve(root, '../..');
const hostCss = readFileSync(require.resolve('@deepseek-ai/dsh-client-ui-theme/src/styles/design-platform.css'), 'utf8');
const headerCss = readFileSync(join(root, 'src/client/styles/header.css'), 'utf8');
const tokensCss = readFileSync(join(root, 'src/client/styles/tokens.css'), 'utf8');
const markdownCss = readFileSync(join(root, 'src/client/styles/markdown.css'), 'utf8');

function findChrome() {
  for (const bin of [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  ]) {
    if (existsSync(bin)) return bin;
  }
  return undefined;
}

const chrome = findChrome();
if (chrome === undefined) {
  console.log('  skip 找不到 Chrome，跳过头部布局浏览器回归');
  process.exit(0);
}

const hostLayoutCss = `
*, *::before, *::after { box-sizing: border-box; }
html, body { margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, sans-serif; font-size: 14px; }
#stage { width: 100vw; height: 100vh; }
#conv { position: relative; display: flex; flex-direction: column; min-width: 0; background: var(--dsw-alias-bg-base, #fff); }
[data-slot], [data-slot-item], [data-slot-factory] { display: contents; }
.header { display: grid; grid-template-columns: auto minmax(0, 1fr); flex: none; box-sizing: border-box; min-height: 76px; padding: 10px 28px 0 20px; border-bottom: 0.5px solid #ccc; }
.titleRow { grid-column: 2; container-type: inline-size; display: flex; align-items: center; gap: 0; min-height: 30px; padding-inline-start: max(0px, calc(var(--dsh-frame-leading-clearance, 0px) - 20px)); }
.titleCluster { display: flex; flex: 1; align-items: center; gap: 10px; min-width: 0; --title-cluster-fade: 20px; margin: -4px calc(-1 * var(--title-cluster-fade)) -4px -4px; padding: 4px var(--title-cluster-fade) 4px 4px; overflow: clip; }
.headerUtilities { display: flex; flex: none; align-items: center; gap: 8px; margin-left: 20px; }
.headerCorner { display: flex; flex: none; align-items: center; margin-left: 8px; margin-right: -16px; }
.crumbs { display: flex; align-items: center; gap: 4px; min-width: 0; overflow: hidden; white-space: nowrap; }
.crumbCurrent { display: inline-block; max-width: 220px; overflow: hidden; padding: 4px 8px; border-radius: 8px; font-size: 14px; line-height: 20px; text-overflow: ellipsis; white-space: nowrap; font-weight: 500; }
.headerActions { display: flex; flex: none; align-items: center; gap: 10px; }
.tabs { grid-column: 1 / -1; position: relative; z-index: 1; display: flex; gap: 16px 20px; width: 100%; min-width: 0; box-sizing: border-box; align-items: flex-start; flex-wrap: wrap; margin-top: 10px; padding-left: 8px; }
.viewTabs { display: flex; flex-wrap: wrap; gap: 32px; min-width: 0; min-height: 25px; }
.viewTabs button[role='tab'] { height: 25px; padding: 0; border: 0; background: transparent; font: inherit; white-space: nowrap; }
.viewsMore { flex: none; width: 22px; height: 22px; padding: 0; border: 0; background: transparent; font: inherit; }
.icon-btn { width: 24px; height: 24px; padding: 0; border: 0; background: transparent; font: inherit; }
#markdown { width: 700px; }
`;

const fixture = `<!doctype html>
<html lang="en" data-native-plus="on" data-np-header-tabs="on" data-np-quotes="on" data-np-tables="on" data-np-code="on" data-np-images="on" data-np-inline-stroke="on" data-np-changed-files="on" data-np-presented-files="on">
<head>
<meta charset="utf-8" />
<style>${hostLayoutCss}</style>
<style>${hostCss}</style>
<style>${tokensCss}</style>
<style>${headerCss}</style>
<style>${markdownCss}</style>
<script>window.__errors = []; addEventListener('error', (event) => window.__errors.push(String(event.message))); addEventListener('unhandledrejection', (event) => window.__errors.push(String(event.reason)));</script>
</head>
<body>
<div id="stage">
  <div id="conv" data-phase="active" style="width: 900px">
    <div data-slot="conversation.header" data-plugin="dsh-ui-conversation">
      <header class="header" data-window-drag>
        <div class="headerLeading" data-conversation-header-leading=""></div>
        <div data-slot="conversation.session.header" data-plugin="dsh-ui-conversation">
          <div class="titleRow">
            <div class="titleCluster">
              <nav class="crumbs" aria-label="Session">
                <span class="crumb" id="crumb">Workspace</span>
                <span class="crumbSep">/</span>
                <span class="crumb crumbCurrent" id="title">Refactor the plugin settings header layout</span>
              </nav>
              <div class="headerActions"></div>
            </div>
            <div class="headerUtilities">
              <div data-slot="conversation.session.header.utilities" data-plugin="dsh-ui-conversation">
                <div data-slot-item="" data-plugin="plugin-utilities"><button id="utility-btn" class="icon-btn" aria-label="Utility">U</button></div>
              </div>
              <div data-slot-factory="contextMenu.button" data-plugin="dsh-ui-conversation">
                <button id="more-btn" class="icon-btn" data-context-menu-trigger="" aria-label="More actions">M</button>
              </div>
            </div>
            <div class="headerCorner" data-conversation-header-corner=""><button id="corner-btn" class="icon-btn" aria-label="Corner">+</button></div>
          </div>
          <div class="tabs">
            <div class="viewTabs" role="tablist" data-conversation-tabs="">
              <button role="tab" aria-selected="true">Conversation</button>
              <button role="tab" aria-selected="false">Terminal</button>
              <button role="tab" aria-selected="false">Files</button>
            </div>
            <button id="views-more" class="viewsMore" aria-label="更多会话视图" aria-haspopup="menu" style="display:none">⋯</button>
          </div>
        </div>
      </header>
    </div>
  </div>
  <div id="markdown" data-chat-flow-kind="assistant-step" data-chat-group-part="body">
    <div class="md-code-block" id="fc-code"><div data-code-block-banner="">banner</div><pre><code>const x = 1;</code></pre></div>
    <div id="fc-table-wrap"><table><tbody><tr><td>cell</td></tr></tbody></table></div>
    <blockquote id="fc-quote">Quote</blockquote>
    <img id="fc-img" alt="" width="40" height="20" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='40' height='20'%3E%3Crect width='40' height='20' fill='%23417'/%3E%3C/svg%3E" />
    <p><code id="fc-inline">inline</code></p>
    <div data-changed-files="" id="fc-changed">changed</div>
    <div data-presented-file="" id="fc-presented">presented</div>
  </div>
</div>
</body>
</html>
`;

const profile = join(repoRoot, 'tmp', `native-plus-browser-${process.pid}`);
mkdirSync(profile, { recursive: true });
const fixturePath = join(profile, 'fixture.html');
writeFileSync(fixturePath, fixture);
const child = spawn(chrome, [
  '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
  '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
let socket;
let passed = 0;
let total = 0;
async function test(label, fn) {
  total += 1;
  try {
    await fn();
    passed += 1;
    console.log('  ok   ' + label);
  } catch (error) {
    console.error('  FAIL ' + label + ': ' + error.message);
    process.exitCode = 1;
  }
}

try {
  let port;
  for (let attempt = 0; attempt < 100 && port === undefined; attempt += 1) {
    const portFile = join(profile, 'DevToolsActivePort');
    if (existsSync(portFile)) {
      const first = readFileSync(portFile, 'utf8').split('\n')[0].trim();
      if (first !== '') port = Number(first);
    }
    if (port === undefined) await sleep(100);
  }
  if (port === undefined) throw new Error('Chrome 没有启动远程调试端口');
  const response = await fetch(`http://127.0.0.1:${port}/json/version`);
  const version = await response.json();
  socket = new WebSocket(version.webSocketDebuggerUrl);
  await new Promise((resolvePromise, reject) => {
    socket.addEventListener('open', resolvePromise, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });
  let sequence = 0;
  const pending = new Map();
  socket.addEventListener('message', (event) => {
    const message = JSON.parse(event.data);
    if (message.id === undefined) return;
    const entry = pending.get(message.id);
    if (entry === undefined) return;
    pending.delete(message.id);
    if (message.error !== undefined) entry.reject(new Error(JSON.stringify(message.error)));
    else entry.resolve(message.result);
  });
  const send = (method, params = {}, sessionId) => new Promise((resolvePromise, reject) => {
    const id = ++sequence;
    pending.set(id, { resolve: resolvePromise, reject });
    socket.send(JSON.stringify({ id, method, params, ...(sessionId === undefined ? {} : { sessionId }) }));
  });
  const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  await send('Page.enable', {}, sessionId);
  await send('Runtime.enable', {}, sessionId);
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false }, sessionId);
  await send('Page.navigate', { url: 'file://' + fixturePath }, sessionId);
  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId);
    if (result.exceptionDetails !== undefined) throw new Error(JSON.stringify(result.exceptionDetails));
    return result.result.value;
  };
  for (let attempt = 0; attempt < 80; attempt += 1) {
    if (await evaluate('document.readyState') === 'complete') break;
    await sleep(50);
  }
  await evaluate('document.fonts.ready');
  const metrics = () => evaluate(`(() => {
    const box = (selector) => {
      const element = document.querySelector(selector);
      if (element === null) return null;
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return { x: rect.x, y: rect.y, left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, width: rect.width, height: rect.height, display: style.display, paddingLeft: parseFloat(style.paddingLeft), borderTopWidth: parseFloat(style.borderTopWidth), borderTopStyle: style.borderTopStyle };
    };
    return {
      header: box('header.header'), titleRow: box('.titleRow'), titleCluster: box('.titleCluster'), title: box('#title'), crumbs: box('.crumbs'), more: box('#more-btn'), tabs: box('.tabs'), tabStrip: box('[data-conversation-tabs]'), utility: box('#utility-btn'), corner: box('#corner-btn'),
      errors: window.__errors,
      convWidth: document.querySelector('#conv').getBoundingClientRect().width,
    };
  })()`);
  const setConvWidth = async (width) => {
    await evaluate(`document.querySelector('#conv').style.width = ${JSON.stringify(width + 'px')}`);
    await setImmediate();
  };
  const setClearance = async (value) => {
    await evaluate(value === undefined
      ? `document.documentElement.style.removeProperty('--dsh-frame-leading-clearance')`
      : `document.documentElement.style.setProperty('--dsh-frame-leading-clearance', ${JSON.stringify(value)})`);
    await setImmediate();
  };

  const setTabCount = async (count) => {
    await evaluate(`(() => {
      const strip = document.querySelector('[data-conversation-tabs]');
      const names = ['Conversation', 'Terminal', 'Files', 'Changes', 'History', 'Logs'];
      strip.replaceChildren(...Array.from({ length: ${count} }, (_, i) => {
        const button = document.createElement('button');
        button.setAttribute('role', 'tab');
        button.setAttribute('aria-selected', i === 0 ? 'true' : 'false');
        button.textContent = names[i % names.length];
        return button;
      }));
    })()`);
    await setImmediate();
  };
  const pressTab = async () => {
    await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 }, sessionId);
    await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, nativeVirtualKeyCode: 9 }, sessionId);
    await setImmediate();
    return evaluate(`(() => { const el = document.activeElement; return { id: el.id || el.getAttribute('aria-label') || (el.textContent || '').trim(), left: el.getBoundingClientRect().left }; })()`);
  };

  await test('宽列单行头部：高度约 50px，标签与标题同一行并靠右', async () => {
    await setConvWidth(900);
    await setClearance(undefined);
    const m = await metrics();
    assert.ok(m.header.height >= 40 && m.header.height <= 58, '头部高度 ' + m.header.height);
    assert.ok(Math.abs((m.tabStrip.top + m.tabStrip.bottom) / 2 - (m.title.bottom + m.title.top) / 2) < 12, '标签与标题不在同一行');
    assert.ok(m.titleCluster.left < m.utility.left && m.utility.right <= m.more.left + 1 && m.more.right <= m.corner.left + 1 && m.corner.left <= m.tabs.left + 1,
      '单行视觉顺序应跟随 DOM 顺序 标题 → 工具栏 → 更多 → 角落 → 标签: ' + JSON.stringify({ title: m.titleCluster.left, utility: m.utility.left, more: m.more.left, corner: m.corner.left, tabsL: m.tabs.left }));
    assert.ok(m.tabs.right >= m.header.right - 130, '标签没有靠右');
    assert.equal(m.errors.length, 0, m.errors.join('; '));
  });

  await test('连续 Tab 的焦点落点单调不降（视觉顺序跟随 DOM 焦点顺序）', async () => {
    await setConvWidth(900);
    await setClearance(undefined);
    await evaluate('document.activeElement?.blur?.(); document.body.focus();');
    const sequence = [];
    for (let i = 0; i < 6; i += 1) sequence.push(await pressTab());
    assert.deepEqual(sequence.map((stop) => stop.id), ['utility-btn', 'more-btn', 'corner-btn', 'Conversation', 'Terminal', 'Files'], JSON.stringify(sequence));
    for (let i = 1; i < sequence.length; i += 1) {
      assert.ok(sequence[i].left >= sequence[i - 1].left, 'Tab 落点从左到右应单调不降: ' + JSON.stringify(sequence));
    }
  });

  await test('520px 阈值：519px 不拍平、520px 拍平；6 个标签折叠后仍单行且无横向溢出', async () => {
    await setClearance(undefined);
    await setConvWidth(519);
    const narrow = await evaluate(`getComputedStyle(document.querySelector('header.header')).display`);
    assert.equal(narrow, 'grid', '519px 不应拍平：' + narrow);
    await setConvWidth(520);
    const wide = await evaluate(`getComputedStyle(document.querySelector('header.header')).display`);
    assert.equal(wide, 'flex', '520px 应拍平：' + wide);
    await setTabCount(6);
    await evaluate(`document.querySelector('#views-more').style.display = 'inline-flex'; for (const [i, tab] of [...document.querySelectorAll('[data-conversation-tabs] > button')].entries()) { if (i >= 1) tab.style.display = 'none'; }`);
    await setImmediate();
    const m = await metrics();
    assert.ok(m.header.height >= 40 && m.header.height <= 58, '6 个标签折叠后头部应为单行: ' + m.header.height);
    assert.ok(await evaluate(`getComputedStyle(document.querySelector('#views-more')).display !== 'none'`), '「更多会话视图」应出现');
    assert.ok(await evaluate(`document.querySelector('#conv').scrollWidth <= document.querySelector('#conv').clientWidth`), '6 个标签不应把会话列撑出横向滚动');
    assert.ok(Math.abs((m.tabStrip.top + m.tabStrip.bottom) / 2 - (m.title.top + m.title.bottom) / 2) < 12, '折叠后的标签仍应在同一行');
    await evaluate(`document.querySelector('#title').textContent = 'An extremely long conversation title that should be clipped and never overflow the conversation column width at five hundred twenty pixels'`);
    await setImmediate();
    assert.ok(await evaluate(`document.querySelector('#conv').scrollWidth <= document.querySelector('#conv').clientWidth`), '长标题不应撑出横向溢出');
    await evaluate(`document.querySelector('#views-more').style.display = 'none'; document.querySelector('#title').textContent = 'Refactor the plugin settings header layout'`);
    await setTabCount(3);
  });

  await test('macOS 窗口让位变量把标题起点推到交通灯之后（96px）', async () => {
    await setConvWidth(900);
    await setClearance(undefined);
    const normal = await metrics();
    assert.ok(normal.crumbs.left >= 19 && normal.crumbs.left <= 24, '无让位时标题起点 ' + normal.crumbs.left);
    await setClearance('96px');
    const cleared = await metrics();
    assert.ok(cleared.header.paddingLeft >= 96, '头部起始内边距 ' + cleared.header.paddingLeft);
    assert.ok(cleared.crumbs.left >= 95, '标题起点 ' + cleared.crumbs.left + ' 压到了交通灯区域');
    await setClearance(undefined);
  });

  await test('窄会话列回落到宿主双行，标签换到标题下方', async () => {
    await setConvWidth(480);
    await setClearance('96px');
    const m = await metrics();
    assert.equal(m.header.display, 'grid', '窄列头部不应被拍平');
    assert.ok(m.tabs.top >= m.titleRow.bottom - 1, '窄列标签没有换到下一行: ' + JSON.stringify({ tabsTop: m.tabs.top, titleBottom: m.titleRow.bottom }));
    assert.ok(m.header.height >= 70, '窄列头部高度 ' + m.header.height);
    assert.ok(m.crumbs.left >= 95, '窄列标题也应按让位变量起始: ' + m.crumbs.left);
    await setClearance(undefined);
  });

  await test('深色主题下头部单行布局不漂移', async () => {
    await setConvWidth(900);
    await evaluate(`document.body.setAttribute('data-ds-dark-theme', '')`);
    const m = await metrics();
    assert.ok(m.header.height >= 40 && m.header.height <= 58, '深色头部高度 ' + m.header.height);
    await evaluate(`document.body.removeAttribute('data-ds-dark-theme')`);
  });

  await test('forced-colors 下阴影装饰仍有一像素可视线边框', async () => {
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }] }, sessionId);
    const before = await evaluate(`(() => ({
      code: getComputedStyle(document.querySelector('#fc-code')).borderTopWidth,
      quote: getComputedStyle(document.querySelector('#fc-quote')).borderTopWidth,
      img: getComputedStyle(document.querySelector('#fc-img')).borderTopWidth,
      changed: getComputedStyle(document.querySelector('#fc-changed')).borderTopWidth,
      presented: getComputedStyle(document.querySelector('#fc-presented')).borderTopWidth,
      table: getComputedStyle(document.querySelector('#fc-table-wrap')).borderTopWidth,
      inline: getComputedStyle(document.querySelector('#fc-inline')).borderTopWidth,
    }))()`);
    for (const [name, width] of Object.entries(before)) assert.equal(width, '1px', name + ' 在 forced-colors 下没有边框: ' + width);
    await send('Emulation.setEmulatedMedia', { features: [] }, sessionId);
    const normal = await evaluate(`getComputedStyle(document.querySelector('#fc-quote')).borderTopWidth`);
    assert.notEqual(normal, '1px', '普通模式不应套用 forced-colors 边框');
  });
  await send('Emulation.setEmulatedMedia', { features: [] }, sessionId);
} finally {
  try { socket?.close(); } catch {  }
  if (child.exitCode === null) {
    child.kill();
    await Promise.race([
      new Promise((resolvePromise) => child.once('exit', resolvePromise)),
      sleep(1000).then(() => { if (child.exitCode === null) child.kill('SIGKILL'); }),
    ]);
  }
  rmSync(profile, { recursive: true, force: true });
}

console.log(passed + '/' + total + ' passed');
if (process.exitCode === undefined && passed !== total) process.exitCode = 1;
