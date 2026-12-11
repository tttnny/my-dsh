import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const originalUrl = 'https://cdn.kimi.com/kimi-computer-use/0.7.8/kimi-cu-plugin.zip';
const originalHash = 'e99b845c6d4f6d33f5783d7d4961bbbf333e1db393f4cda4e26eb27fc43416b4';
const fallbackUrl = new URL('../skills/macos/kimi-cu/SKILL.md', import.meta.url);
const run = promisify(execFile);

export const MACOS_SKILL_DESCRIPTION = '使用 KimiCU CodeAct 读取和操作本机 macOS app：查看界面或截图，点击、输入、滚动、拖拽，以及列出应用和窗口。用户需要代为操作桌面界面时使用；仅讨论或修改 app 代码时不需要。';

const BROWSER_HEADING = /^(?:Chrome\s+(?:网页|标签页|Tabs?)\b|浏览器网页|网页标签页|Browser Use\b|WebBridge\b)/;

const BROWSER_API = /createTab|listBrowserTabs|attachTab|tab\.\w+|kimi-webbridge|\bWebBridge\b|浏览器|Browser Use/i;

export function stripBrowserSections(text: string): string {
  const kept: string[] = [];
  let dropLevel: number | undefined;
  for (const line of text.split('\n')) {
    const match = /^(#{1,6})\s+(.*)$/.exec(line);
    if (match !== null) {
      const level = match[1].length;
      if (dropLevel !== undefined && level <= dropLevel) dropLevel = undefined;
      if (dropLevel === undefined && BROWSER_HEADING.test(match[2])) {
        dropLevel = level;
        continue;
      }
    }
    if (dropLevel === undefined) kept.push(line);
  }
  return kept.join('\n');
}

function replaceOnce(text: string, from: string, to: string): string {
  if (!text.includes(from)) throw new Error(`Skill text is missing: ${from}`);
  return text.replace(from, to);
}

const DSH_CODEX_SECTION = `## CodeAct 入口迁移与排障

当前连接没有 \`mcp__kimi-cu__js\` / \`mcp__kimi-cu__js_reset\` 时，按旧 App、旧插件、旧 MCP 入口或旧会话处理。先调用 \`kimi_cu_status({refresh:true})\` 重新检测并尝试补连：缺装时把返回的安装步骤转告用户，由用户完成首次安装和系统授权，再重新检测；已安装时按本机检查和连接状态定位故障，不要只笼统建议重连。

\`kimi_cu_status\` 会报告 App 版本、最低要求和安装步骤。能看到本 Skill 只说明插件已更新，不代表 App 已满足版本要求；必须核对实际 App 版本。

1. **先更新 App。** App 不支持 CodeAct 或缺少运行时时，只更新 skill 不会增加 CodeAct 能力。App 实际版本和安装步骤以 \`kimi_cu_status\` 的返回为准；需要手动安装、升级或完整重装时使用官方流程：

   \`\`\`bash
   curl -fsSL https://cdn.kimi.com/kimi-computer-use/latest/setup_macos.sh | bash
   \`\`\`

2. **重连后再 reset。** 在 DSH 中重连或新建 MCP 会话，然后调用 \`mcp__kimi-cu__js_reset\`。仅 reset 不会替换旧 MCP host；重连后重新观察，不沿用旧 index、snapshot、截图或 App 句柄。曾经加载旧插件时还要新建对话：已经注入当前对话的旧 \`sessionStart\` 说明不会随 MCP 重连或 reset 撤回。
3. **只读验证。** 先运行 \`console.log(cua.help())\` 和 \`console.log(await cua.listApps({ running_only:true }))\`，确认新入口和运行时，再执行实际操作。

`;

const REAL_POINTER_RULE = '- **真实指针和键盘输入只做兜底。** 优先使用后台输入、控件动作等不移动真实指针的方法；确认这些方法无法完成任务后，才使用真实指针或键盘输入作为最后手段。使用前先向用户说明原因、目标和操作范围并取得同意；操作结束后恢复指针、窗口和侧栏状态。不把真实指针用于日常观察、聚焦或未知效果的自动重试。';

function adaptDsh(text: string): string {
  let out = text;
  out = replaceOnce(
    out,
    '只通过 CodeAct MCP 的 `js` / `js_reset` 使用 KimiCU。',
    '只通过 CodeAct MCP 的 `mcp__kimi-cu__js` / `mcp__kimi-cu__js_reset` 使用 KimiCU。',
  );
  out = replaceOnce(
    out,
    '桌面任务使用下述 App API；浏览器任务使用当前工具描述中的 Browser Use API。控制面板的 CU/BU 开关在现有会话中生效，无需重连 MCP。',
    '桌面任务使用下述 App API。控制面板的 CU 开关在现有会话中生效，无需重连 MCP。`mcp__kimi-cu__*` 工具缺失或连接失败时，先调用 `kimi_cu_status`，按返回的安装或修复步骤处理。',
  );
  out = out.replaceAll('`js_reset`', '`mcp__kimi-cu__js_reset`');
  out = out.replaceAll('`js`', '`mcp__kimi-cu__js`');

  const jsStart = out.indexOf('## JS 会话、输出与异常');
  const safetyStart = out.indexOf('## 安全与结果判断', jsStart);
  if (jsStart === -1 || safetyStart === -1) throw new Error('Skill section is missing: ## JS 会话、输出与异常');
  const dshSession = '- DSH 的多个会话共用同一条 MCP 连接及其持久 JS 状态，变量、句柄和 `mcp__kimi-cu__js_reset` 会互相影响。多个会话操作 KimiCU 时必须错开，`scope:"cell"` 也能读取已有持久变量，不能当作隔离。\n\n';
  out = `${out.slice(0, safetyStart).trimEnd()}\n${dshSession}${out.slice(safetyStart)}`;

  const safetyStartAfter = out.indexOf('## 安全与结果判断');
  const codeactStart = out.indexOf('## CodeAct 入口迁移与排障', safetyStartAfter);
  if (safetyStartAfter === -1 || codeactStart === -1) throw new Error('Skill section is missing: ## 安全与结果判断');
  out = `${out.slice(0, codeactStart).trimEnd()}\n${REAL_POINTER_RULE}\n\n${out.slice(codeactStart)}`;

  const codeactStartAfter = out.indexOf('## CodeAct 入口迁移与排障', safetyStartAfter);
  const serviceStart = out.indexOf('## 服务和权限', codeactStartAfter);
  if (codeactStartAfter === -1 || serviceStart === -1) throw new Error('Skill section is missing: ## CodeAct 入口迁移与排障');
  out = out.slice(0, codeactStartAfter) + DSH_CODEX_SECTION + out.slice(serviceStart);

  out = replaceOnce(out, '`stale_window` / `stale_tab`', '`stale_window`');
  out = replaceOnce(
    out,
    '它验证桌面 CU；浏览器扩展、供应商容量及审批状态仍按各自错误处理。',
    '它验证桌面 CU；供应商容量及审批状态仍按各自错误处理。',
  );
  return out;
}

export function adaptSkill(official: string): string {
  const body = official.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n+/, '');
  const adapted = adaptDsh(stripBrowserSections(body));
  if (BROWSER_API.test(adapted)) throw new Error('Adapted KimiCU skill still references browser APIs');
  return adapted;
}

async function loadOfficialSkill(signal: AbortSignal): Promise<string> {
  const response = await fetch(originalUrl, { signal: AbortSignal.any([signal, AbortSignal.timeout(5_000)]) });
  if (!response.ok) throw new Error(`KimiCU skill archive returned HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (createHash('sha256').update(bytes).digest('hex') !== originalHash) {
    throw new Error('KimiCU skill archive did not match the pinned release');
  }
  const dir = await mkdtemp(join(tmpdir(), 'dsh-kimi-cu-skill-'));
  try {
    const archive = join(dir, 'plugin.zip');
    await writeFile(archive, bytes);
    const { stdout } = await run('/usr/bin/unzip', ['-p', archive, 'skills/kimi-cu/SKILL.md'], {
      encoding: 'utf8', maxBuffer: 64 * 1024, signal, timeout: 3_000,
    });
    return stdout;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export function createMacosSkillProvider(signal: AbortSignal, warn: (message: string) => void) {
  const candidate = {
    name: 'kimi-cu',
    description: MACOS_SKILL_DESCRIPTION,
    invocation: { modelInvocable: true, userInvocable: true },
    provider: 'kimi-cu',
    source: 'custom',
    path: fileURLToPath(fallbackUrl),
    rank: 300,
    locator: 'macos',
  };
  let content: Promise<string> | undefined;

  return {
    name: candidate.provider,
    list: async () => [candidate],
    get: async () => {
      content ??= readFile(fallbackUrl, 'utf8').then(async (text) => {
        const local = text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n+/, '');
        try {
          return adaptSkill(await loadOfficialSkill(signal));
        } catch (error) {
          content = undefined;
          if (!signal.aborted) warn(`KimiCU skill: ${String(error)}`);
          return local;
        }
      }).catch((error: unknown) => {
        content = undefined;
        throw error;
      });
      return { ...candidate, content: await content };
    },
  };
}
