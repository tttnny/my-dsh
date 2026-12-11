import assert from 'node:assert/strict';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

import { installDom, loadClientBundle, primitivesStub } from '../../../../tools/lib/dom-harness.mjs';
import { zh } from '../src/client/locales.ts';

const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
const dom = installDom(JSDOM, { storage: false, raf: true });

const { createElement, act } = await import('react');
const { createRoot } = await import('react-dom/client');

const primitives = primitivesStub({
  Button: (props) => createElement(
    'button',
    { type: 'button', onClick: props.onClick, disabled: props.disabled },
    props.children,
  ),
  Tag: (props) => createElement('span', { 'data-tone': props.tone }, props.children),
});

const exported = await loadClientBundle({ root, primitives });

const registrations = [];
const table = {
  locale: { register: () => () => {}, bind: () => (key) => key },
  slots: {
    inject: (_slot, register) => { register(); return () => {}; },
    register: (options, component) => { registrations.push({ options, component }); return () => {}; },
  },
};
const ctx = new Proxy(
  { effect: (fn) => { fn(); return () => {}; }, inject: () => () => {}, get: (name) => table[name] },
  {
    get(target, prop) {
      if (typeof prop === 'symbol' || prop === 'then') return undefined;
      if (prop in target) return target[prop];
      if (prop === 'locale' || prop === 'slots') return table[prop];
      throw new Error('cannot get property "' + String(prop) + '" without inject');
    },
  },
);
exported.apply(ctx);
const card = registrations.find((entry) => entry.options.name === 'plugins.bundle.config').component;
const t = (key) => zh[key] ?? key;

const DEFAULT_UPDATE = { current: '0.7.5', latest: '0.7.5', hasUpdate: false, error: null, checkedAt: 1 };

let fetchUrl = '';
let statusUrl = '';
let fetchMethod = 'GET';
let fetchBody = null;
let fetchCode = 200;
let updateBody = DEFAULT_UPDATE;
let updateCode = 200;
let postResponse;
let postController = null;
let operationBody = { state: 'idle' };
let postCount = 0;
let operationCount = 0;

globalThis.fetch = async (url, init = {}) => {
  fetchUrl = String(url);
  fetchMethod = init.method ?? 'GET';
  if (fetchUrl.includes('/dsh-kimi-cu/update')) {
    if (fetchUrl.includes('?status=1')) {
      operationCount += 1;
      return Response.json(operationBody);
    }
    if (fetchMethod === 'POST') {
      postCount += 1;
      if (postResponse) return postResponse();
      const stream = new ReadableStream({
        start(controller) { postController = controller; },
      });
      return new Response(stream, { status: 200 });
    }
    return new Response(JSON.stringify(updateBody), {
      status: updateCode,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  statusUrl = fetchUrl;
  return new Response(JSON.stringify(fetchBody), {
    status: fetchCode,
    headers: { 'Content-Type': 'application/json' },
  });
};

let copied = '';
Object.defineProperty(dom.window.navigator, 'clipboard', {
  value: { writeText: async (text) => { copied = text; } },
  configurable: true,
});

const BASE = {
  platform: 'darwin',
  supported: true,
  installed: false,
  path: null,
  version: null,
  doctor: { ran: false, ok: false, outcome: 'not-run', checks: [], diagnosticChecks: [], raw: '' },
  mcp: null,
  mcpStatus: null,
  install: {
    command: 'curl -fsSL https://cdn.kimi.com/kimi-computer-use/latest/setup_macos.sh | bash',
    steps: ['install', 'grant-permissions', 'recheck'],
    docsUrl: 'https://example.com/zh',
    docsUrlEn: 'https://example.com/en',
  },
  notes: [],
  checkedAt: 1,
};

const DOCTOR_PASSED = {
  ran: true,
  ok: true,
  outcome: 'passed',
  checks: [{ id: 'accessibility', label: 'Accessibility (AX)', ok: true }],
  diagnosticChecks: [],
  raw: '',
};

const INSTALLED = {
  ...BASE,
  installed: true,
  path: '/Applications/KimiCU.app/Contents/MacOS/kimi-cu',
  version: '0.7.5',
  doctor: DOCTOR_PASSED,
  mcp: { command: '/Applications/KimiCU.app/Contents/Resources/kimi-cu-mcp', args: ['mcp', '-s', 'user'] },
  mcpStatus: { state: 'connected' },
};

const WINDOWS = {
  ...BASE,
  platform: 'win32',
  install: { ...BASE.install, command: 'powershell.exe -File setup_windows.ps1', steps: ['install', 'recheck'] },
};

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
    throw error;
  }
}

async function mount(status, options = {}) {
  fetchBody = status;
  fetchCode = options.httpStatus ?? 200;
  updateBody = options.update ?? DEFAULT_UPDATE;
  updateCode = options.updateStatus ?? 200;
  postResponse = options.postResponse;
  fetchUrl = '';
  fetchMethod = 'GET';
  postController = null;
  postCount = 0;
  operationCount = 0;
  operationBody = options.operation ?? { state: 'idle' };
  const container = document.createElement('div');
  document.body.appendChild(container);
  const reactRoot = createRoot(container);
  await act(async () => {
    reactRoot.render(createElement(card, { t }));
    await new Promise((done) => setTimeout(done, 0));
    await new Promise((done) => setTimeout(done, 0));
  });
  return { container, reactRoot };
}

async function flush() {
  await act(async () => {
    await new Promise((done) => setTimeout(done, 0));
    await new Promise((done) => setTimeout(done, 0));
  });
}

function buttonByText(container, text) {
  return [...container.querySelectorAll('button')].find((button) => (button.textContent ?? '').includes(text));
}

async function recheck(container) {
  const button = buttonByText(container, '重新检测');
  assert.ok(button !== undefined);
  await act(async () => { button.click(); });
  await flush();
}

function checkResult(container, label) {
  const term = [...container.querySelectorAll('dt')].find((node) => node.textContent === label);
  if (term !== undefined) {
    assert.equal(term.nextElementSibling?.tagName, 'DD');
    return [...term.nextElementSibling.childNodes]
      .filter((node) => node.getAttribute?.('aria-hidden') !== 'true')
      .map((node) => node.textContent).join('');
  }
  const item = [...container.querySelectorAll('.dsh-kimi-cu-check-list li')]
    .find((node) => !node.closest('details:not([open])') && node.querySelector('.dsh-kimi-cu-check-name')?.textContent === label);
  assert.ok(item, `应显示检查项「${label}」`);
  return item.querySelector('[role="img"]')?.getAttribute('aria-label');
}

await test('未安装：显示安装命令、复制按钮与步骤', async () => {
  const { container } = await mount(BASE);
  const text = container.textContent ?? '';
  assert.match(text, /未检测到 KimiCU/);
  assert.match(text, /setup_macos\.sh/);
  assert.match(text, /复制命令/);
  assert.match(text, /安装官方 KimiCU 运行时。/);
  assert.ok(buttonByText(container, '复制命令') !== undefined);
});

await test('本机检查通过：显示版本与恢复提示，不再展示安装命令', async () => {
  const { container } = await mount(INSTALLED);
  const text = container.textContent ?? '';
  assert.match(text, /本机检查通过/);
  assert.match(text, /0\.7\.5/);
  assert.match(text, /如果模型看不到/);
  assert.doesNotMatch(text, /setup_macos\.sh|MCP 启动入口|辅助功能/);
});

await test('已安装但本机检查未通过：列出失败项与修复提示', async () => {
  const { container } = await mount({
    ...INSTALLED,
    mcpStatus: null,
    doctor: {
      ...DOCTOR_PASSED,
      ok: false,
      outcome: 'failed',
      checks: [...DOCTOR_PASSED.checks, { id: 'screen-recording', label: 'Screen Recording', ok: false }],
    },
  });
  const text = container.textContent ?? '';
  assert.match(text, /已安装 KimiCU，但本机检查未通过/);
  assert.equal(checkResult(container, '诊断结果'), '未通过');
  assert.equal(checkResult(container, '屏幕录制'), '未通过');
  assert.match(text, /打开系统设置.*为 KimiCU 开启屏幕录制/);
  assert.doesNotMatch(text, /辅助功能/);
  await recheck(container);
  assert.equal(checkResult(container, '辅助功能'), '通过');
  assert.equal(checkResult(container, '屏幕录制'), '未通过');
});

await test('平台不支持：只说明不支持，不展示安装命令', async () => {
  const { container } = await mount({
    ...BASE,
    platform: 'other',
    supported: false,
    install: null,
    mcp: null,
  });
  const text = container.textContent ?? '';
  assert.match(text, /本插件只支持 macOS 与 Windows/);
  assert.doesNotMatch(text, /setup_macos\.sh/);
});

await test('读取失败：显示错误与重试', async () => {
  const { container } = await mount({ error: 'boom' }, { httpStatus: 500 });
  const text = container.textContent ?? '';
  assert.match(text, /读不到 KimiCU 的状态。/);
  assert.ok(buttonByText(container, '重试') !== undefined);
});

await test('复制按钮把安装命令写进剪贴板', async () => {
  const { container } = await mount(BASE);
  copied = '';
  const button = buttonByText(container, '复制命令');
  assert.ok(button !== undefined);
  await act(async () => {
    button.click();
    await new Promise((done) => setTimeout(done, 0));
  });
  assert.equal(copied, BASE.install.command);
});

await test('已找到 Windows 安装但覆盖路径缺失：保留安装状态并优先修配置', async () => {
  const { container } = await mount({
    ...WINDOWS,
    installed: true,
    path: String.raw`C:\Users\test\AppData\Local\Kimi Computer Use\kimi-cu.exe`,
    doctor: { ...DOCTOR_PASSED, checks: [{ id: 'mcp', label: 'MCP', ok: true }] },
    notes: ['mcp-command-missing', 'override-missing'],
  });
  const text = container.textContent ?? '';
  assert.match(text, /KIMI_CU_WINDOWS_EXE 指向的文件不存在/);
  assert.doesNotMatch(text, /未检测到 KimiCU|setup_windows\.ps1|重新安装/);
  await recheck(container);
  assert.equal(checkResult(container, '安装状态'), '已安装');
  assert.equal(checkResult(container, 'MCP 启动入口'), '未找到');
});

await test('LOCALAPPDATA 缺失时无法确认安装和启动入口，显示路径修复方法', async () => {
  const { container } = await mount({ ...WINDOWS, notes: ['localappdata-missing'] });
  await recheck(container);
  assert.match(container.textContent, /未设置 LOCALAPPDATA/);
  assert.doesNotMatch(container.textContent, /未检测到 KimiCU|setup_windows\.ps1/);
  assert.equal(checkResult(container, '安装状态'), '无法确认');
  assert.equal(checkResult(container, 'MCP 启动入口'), '无法确认');
  assert.equal(checkResult(container, '诊断结果'), '未运行');
});

await test('探测错误：显示原因，安装和启动入口为未知', async () => {
  const { container } = await mount({
    ...BASE,
    notes: ['detection-failed'],
    doctor: { ...BASE.doctor, error: 'file probe failed' },
  });
  await recheck(container);
  assert.match(container.textContent, /KimiCU 检测失败/);
  assert.match(container.textContent, /file probe failed/);
  assert.doesNotMatch(container.textContent, /未检测到 KimiCU|setup_macos\.sh/);
  assert.equal(checkResult(container, '安装状态'), '无法确认');
  assert.equal(checkResult(container, 'MCP 启动入口'), '无法确认');
});

await test('MCP 命令缺失：即使 doctor 全绿也显示本机检查未通过', async () => {
  const { container } = await mount({
    ...WINDOWS,
    installed: true,
    path: String.raw`C:\Users\test\AppData\Local\KimiCU\kimi-cu.exe`,
    version: '0.3.13',
    doctor: { ...DOCTOR_PASSED, checks: [{ id: 'mcp', label: 'MCP', ok: true }] },
    notes: ['legacy-install', 'mcp-command-missing'],
  });
  const text = container.textContent ?? '';
  assert.match(text, /已安装 KimiCU，但本机检查未通过/);
  assert.match(text, /检测到旧版 KimiCU 安装目录/);
  assert.match(text, /MCP 启动文件不存在/);
  await recheck(container);
  assert.equal(checkResult(container, 'MCP 启动入口'), '未找到');
  assert.equal(checkResult(container, '诊断结果'), '通过');
  assert.equal(checkResult(container, '连接'), 'MCP 未连接');
});

await test('macOS 启动文件缺失且权限通过时，保留修复指引', async () => {
  const { container } = await mount({
    ...INSTALLED,
    mcp: null,
    mcpStatus: null,
    notes: ['mcp-command-missing'],
  });
  assert.match(container.textContent, /MCP 启动文件不存在/);
  assert.doesNotMatch(container.textContent, /开启辅助功能|屏幕录制/);
});

await test('Windows doctor 的 mcp=false 只标记该项失败', async () => {
  const path = String.raw`C:\Users\test\AppData\Local\Kimi Computer Use\kimi-cu.exe`;
  const { container } = await mount({
    ...WINDOWS,
    installed: true,
    path,
    mcp: { command: path, args: ['mcp'] },
    doctor: { ...DOCTOR_PASSED, ok: false, outcome: 'failed', checks: [{ id: 'mcp', label: 'MCP', ok: false }] },
  });
  await recheck(container);
  assert.equal(checkResult(container, 'MCP 服务'), '未通过');
  assert.equal(checkResult(container, 'MCP 启动入口'), '已找到');
  assert.doesNotMatch(container.textContent, /权限|管理员/);
});

await test('MCP 连接失败时显示原因，即使本机检查通过', async () => {
  const { container } = await mount({ ...INSTALLED, mcpStatus: { state: 'failed', lastError: 'launcher failed' } });
  const text = container.textContent ?? '';
  assert.match(text, /MCP 连接失败/);
  assert.match(text, /launcher failed/);
  assert.match(text, /MCP 尚未就绪/);
  await recheck(container);
  assert.equal(checkResult(container, '连接'), 'MCP 连接失败 · launcher failed');
  assert.equal(container.textContent.match(/launcher failed/g)?.length, 1);
});

await test('本机检查通过但连接未建立时显示实际状态', async () => {
  for (const [mcpStatus, hint] of [
    [null, /MCP 未连接/],
    [{ state: 'connecting' }, /正在连接 MCP/],
    [{ state: 'reconnecting', lastError: 'launcher failed' }, /正在重新连接 MCP.*launcher failed/],
    [{ state: 'conflict', lastError: 'cua-driver-mcp' }, /桌面操作已由其他后端占用.*cua-driver-mcp/],
  ]) {
    const { container, reactRoot } = await mount({ ...INSTALLED, mcpStatus });
    assert.match(container.textContent ?? '', hint);
    assert.doesNotMatch(container.textContent ?? '', /本机检查通过|MCP 连接失败/);
    await act(async () => { reactRoot.unmount(); });
  }
});

await test('重新检测请求带 refresh=1，未安装时也列出各项状态', async () => {
  const { container } = await mount(BASE);
  await recheck(container);
  assert.match(statusUrl, /refresh=1/);
  assert.equal(checkResult(container, '安装状态'), '未找到');
  assert.equal(checkResult(container, 'MCP 启动入口'), '未找到');
  assert.equal(checkResult(container, '诊断结果'), '未运行');
  assert.equal(checkResult(container, '连接'), 'MCP 未连接');
});

await test('重新检测展示通过和仅供排查的检查，连接更新后保留明细', async () => {
  const checked = {
    ...INSTALLED,
    doctor: {
      ...DOCTOR_PASSED,
      checks: [...DOCTOR_PASSED.checks, { id: 'runtime-control', label: 'Runtime control: ready', ok: true }],
      diagnosticChecks: [
        { id: 'accessibility', label: 'Accessibility (AX)', ok: false },
        { id: 'skylight', label: 'SkyLight post-to-pid', ok: null },
      ],
    },
  };
  const { container, reactRoot } = await mount(checked);
  assert.doesNotMatch(container.textContent, /检查明细|辅助功能|仅供排查/);
  fetchBody = { ...checked, mcpStatus: { state: 'connecting' } };
  await recheck(container);
  const service = container.querySelector('section[aria-label="KimiCU 服务"]');
  const diagnostic = container.querySelector('details.dsh-kimi-cu-check-group');
  assert.ok(service);
  assert.ok(diagnostic);
  assert.equal(diagnostic.open, false);
  assert.match(diagnostic.querySelector('summary').textContent, /排查详情/);
  assert.equal(checkResult(container, '安装状态'), '已安装');
  assert.equal(checkResult(container, 'MCP 启动入口'), '已找到');
  assert.equal(diagnostic.querySelector('code').textContent, checked.mcp.command);
  assert.equal(checkResult(container, '诊断结果'), '通过');
  assert.equal(checkResult(service, '辅助功能'), '通过');
  assert.equal(checkResult(service, '运行时控制通道'), '通过');
  assert.equal(service.querySelector('[aria-label="通过"]').textContent, '✅');
  await act(async () => { diagnostic.querySelector('summary').click(); });
  assert.equal(diagnostic.open, true);
  assert.ok(diagnostic.querySelector('section[aria-label="运行检测的进程（仅供排查）"]'));
  assert.equal(checkResult(diagnostic, '辅助功能'), '未通过');
  assert.equal(checkResult(diagnostic, 'SkyLight post-to-pid'), '无法确认');
  assert.equal(diagnostic.querySelector('[aria-label="未通过"]').textContent, '❌');
  assert.equal(diagnostic.querySelector('[aria-label="无法确认"]').textContent, '❔');
  assert.equal(checkResult(container, '连接'), '正在连接 MCP…');
  assert.doesNotMatch(container.textContent, /打开系统设置/);

  fetchBody = checked;
  await act(async () => { await new Promise((done) => setTimeout(done, 1100)); });
  assert.equal(checkResult(container, '连接'), 'MCP 已连接');
  assert.equal(container.querySelector('details.dsh-kimi-cu-check-group').open, true);
  assert.equal(checkResult(container, '辅助功能'), '通过');
  assert.match(container.textContent, /本机检查通过/);
  await act(async () => { reactRoot.unmount(); });
});

await test('doctor 无法确认权限时展示未知和错误原因', async () => {
  const { container } = await mount({
    ...INSTALLED,
    mcpStatus: null,
    doctor: {
      ...DOCTOR_PASSED,
      ok: false,
      outcome: 'unknown',
      checks: [...DOCTOR_PASSED.checks, { id: 'screen-recording', label: 'Screen Recording', ok: null }],
      error: 'doctor timed out',
    },
  });
  assert.match(container.textContent, /本机检查结果无法确认/);
  assert.match(container.textContent, /doctor timed out/);
  assert.doesNotMatch(container.textContent, /打开系统设置|本机检查未通过|辅助功能/);
  await recheck(container);
  assert.equal(checkResult(container, '诊断结果'), '无法确认');
  assert.equal(checkResult(container, '辅助功能'), '通过');
  assert.equal(checkResult(container, '屏幕录制'), '无法确认');
});

await test('旧宿主缺 outcome 和 diagnosticChecks 时仍能完成重新检测', async () => {
  const { container } = await mount({
    ...INSTALLED,
    doctor: { ran: true, ok: true, checks: DOCTOR_PASSED.checks, raw: '' },
  });
  assert.match(container.textContent, /本机检查通过/);
  await recheck(container);
  assert.equal(checkResult(container, '诊断结果'), '通过');
  assert.equal(checkResult(container, '辅助功能'), '通过');
  assert.equal(checkResult(container, '连接'), 'MCP 已连接');
});

const NEWER = { current: '0.7.5', latest: '0.7.6', hasUpdate: true, error: null, checkedAt: 1 };

await test('已安装且有新版：按钮显示「更新到 0.7.6」', async () => {
  const { container } = await mount(INSTALLED, { update: NEWER });
  const button = buttonByText(container, '更新到 0.7.6');
  assert.ok(button !== undefined, '有新版时按钮要带上目标版本');
  assert.equal(button.disabled, false);
});

await test('已是最新：按钮显示「已是最新」且不可点', async () => {
  const { container } = await mount(INSTALLED);
  const button = buttonByText(container, '已是最新');
  assert.ok(button !== undefined);
  assert.equal(button.disabled, true);
});

await test('未安装：卡片上没有更新按钮', async () => {
  const { container } = await mount(BASE);
  assert.equal(buttonByText(container, '更新'), undefined);
});

await test('点更新：发出 POST，阶段文字与完成文案就地更新', async () => {
  const { container } = await mount(INSTALLED, { update: NEWER });
  const button = buttonByText(container, '更新到 0.7.6');
  await act(async () => {
    button.click();
    button.click();
    await new Promise((done) => setTimeout(done, 0));
  });
  assert.equal(postCount, 1);
  assert.equal(fetchMethod, 'POST');
  assert.match(fetchUrl, /\/dsh-kimi-cu\/update$/);
  assert.ok(postController !== null, 'POST 应当开出一条事件流');

  await act(async () => {
    postController.enqueue(new TextEncoder().encode(JSON.stringify({ type: 'stage', stage: 'downloading' }) + '\n'));
    await new Promise((done) => setTimeout(done, 0));
  });
  assert.match(container.textContent ?? '', /正在下载/);
  assert.equal(buttonByText(container, '重新检测').disabled, true, '更新进行中要禁用重新检测');

  await act(async () => {
    postController.enqueue(new TextEncoder().encode(JSON.stringify({
      type: 'done', upToDate: false, version: '0.7.6', reconnect: 'done', raw: '✓ 升级完成',
    }) + '\n'));
    postController.close();
    await new Promise((done) => setTimeout(done, 0));
  });
  await flush();
  assert.match(container.textContent ?? '', /已更新到 0\.7\.6/);
});

await test('重连没发生时不提示重启 DSH', async () => {
  const { container } = await mount(INSTALLED, { update: NEWER });
  const button = buttonByText(container, '更新到 0.7.6');
  await act(async () => {
    button.click();
    await new Promise((done) => setTimeout(done, 0));
  });
  await act(async () => {
    postController.enqueue(new TextEncoder().encode(JSON.stringify({
      type: 'done', upToDate: true, version: '0.7.5', reconnect: 'skipped', raw: '',
    }) + '\n'));
    postController.close();
    await new Promise((done) => setTimeout(done, 0));
  });
  await flush();
  assert.doesNotMatch(container.textContent ?? '', /重启 DSH 后生效/);
});

await test('更新失败：显示分类文案、可展开原始输出与重试', async () => {
  const { container } = await mount(INSTALLED, { update: NEWER });
  const button = buttonByText(container, '更新到 0.7.6');
  await act(async () => {
    button.click();
    await new Promise((done) => setTimeout(done, 0));
  });
  await act(async () => {
    postController.enqueue(new TextEncoder().encode(JSON.stringify({
      type: 'error', kind: 'verify', raw: '✗ 下载包 SHA-256 与版本清单不一致，已中止。',
    }) + '\n'));
    postController.close();
    await new Promise((done) => setTimeout(done, 0));
  });
  await flush();
  const text = container.textContent ?? '';
  assert.match(text, /下载的安装包校验没通过/);
  assert.match(text, /查看原始输出/);
  assert.match(text, /SHA-256/);
  assert.ok(buttonByText(container, '重试') !== undefined);
});

await test('更新请求被拒绝时显示 HTTP 403，并且只在点击重试后再次提交', async () => {
  const { container, reactRoot } = await mount(INSTALLED, {
    update: NEWER,
    postResponse: () => new Response(null, { status: 403 }),
  });
  const button = buttonByText(container, '更新到 0.7.6');
  await act(async () => {
    button.click();
    button.click();
  });
  assert.match(container.textContent, /更新失败/);
  assert.match(container.textContent, /HTTP 403/);
  assert.equal(operationCount, 1);
  assert.equal(postCount, 1);
  await act(async () => { buttonByText(container, '重试').click(); });
  assert.equal(postCount, 2);
  await act(async () => { reactRoot.unmount(); });
});

await test('更新请求结果不明时只查询宿主中的原任务', async () => {
  const responses = [
    () => { throw new TypeError('Failed to fetch'); },
    () => { throw new DOMException('Timed out', 'TimeoutError'); },
    () => new Response(null, { status: 502 }),
  ];
  for (const postResponse of responses) {
    const { container, reactRoot } = await mount(INSTALLED, { update: NEWER, postResponse });
    operationBody = { state: 'running', stage: 'installing', timedOut: false };
    await act(async () => { buttonByText(container, '更新到 0.7.6').click(); });
    assert.match(container.textContent, /正在替换安装/);
    assert.equal(buttonByText(container, '更新中').disabled, true);
    assert.equal(operationCount, 2);
    assert.equal(postCount, 1);
    await act(async () => { reactRoot.unmount(); });
  }
});

await test('更新流提前结束后可以只读重查原任务', async () => {
  const { container, reactRoot } = await mount(INSTALLED, { update: NEWER });
  await act(async () => { buttonByText(container, '更新到 0.7.6').click(); });
  operationBody = null;
  await act(async () => {
    postController.enqueue(new TextEncoder().encode('{"type":"stage","stage":"installing"}\n'));
    postController.close();
  });
  await flush();
  assert.match(container.textContent, /暂时无法确认更新状态/);
  assert.equal(buttonByText(container, '更新到 0.7.6'), undefined);
  operationBody = { state: 'running', stage: 'installing', timedOut: false };
  await act(async () => { buttonByText(container, '重试查询').click(); });
  assert.equal(postCount, 1);
  assert.equal(fetchMethod, 'GET');
  assert.match(container.textContent, /正在替换安装/);
  await act(async () => { reactRoot.unmount(); });
});

await test('连续查询失败时有限退避，手动重查仍可恢复', async () => {
  const realSetTimeout = globalThis.setTimeout;
  const realClearTimeout = globalThis.clearTimeout;
  const timers = new Map();
  globalThis.setTimeout = (callback, delay, ...args) => {
    if (delay < 2000) return realSetTimeout(callback, delay, ...args);
    const id = Symbol();
    timers.set(id, { delay, callback: () => callback(...args) });
    return id;
  };
  globalThis.clearTimeout = (id) => {
    if (typeof id === 'symbol') timers.delete(id);
    else realClearTimeout(id);
  };
  let reactRoot;
  try {
    const view = await mount(INSTALLED, { update: NEWER });
    ({ reactRoot } = view);
    operationBody = null;
    await recheck(view.container);
    assert.equal(operationCount, 2);
    for (const delay of [2000, 4000, 8000, 16000]) {
      assert.equal(timers.size, 1);
      const [[id, timer]] = timers;
      assert.equal(timer.delay, delay);
      timers.delete(id);
      await act(async () => { timer.callback(); });
    }
    assert.equal(operationCount, 6);
    assert.equal(timers.size, 0);
    assert.match(view.container.textContent, /暂时无法确认更新状态/);
    operationBody = { state: 'idle' };
    await act(async () => { buttonByText(view.container, '重试查询').click(); });
    assert.equal(operationCount, 7);
    assert.equal(postCount, 0);
    assert.equal(buttonByText(view.container, '更新到 0.7.6').disabled, false);
  } finally {
    if (reactRoot) await act(async () => { reactRoot.unmount(); });
    globalThis.setTimeout = realSetTimeout;
    globalThis.clearTimeout = realClearTimeout;
  }
});

await test('重新打开卡片读取正在运行的操作，结束后显示结果', async () => {
  const { container, reactRoot } = await mount(INSTALLED, { update: NEWER, operation: { state: 'running', stage: 'installing', timedOut: true } });
  assert.match(container.textContent, /正在替换安装/);
  assert.equal(buttonByText(container, '更新中').disabled, true);
  operationBody = { state: 'finished', event: { type: 'done', upToDate: false, version: '0.7.6', reconnect: 'done', raw: '' } };
  await act(async () => { await new Promise((done) => setTimeout(done, 2100)); });
  assert.match(container.textContent, /已更新到 0\.7\.6/);
  await act(async () => { reactRoot.unmount(); });
});

console.log('\ntest-card: ' + passed + '/' + total + ' 条断言通过');
