import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  adaptSkill,
  createMacosSkillProvider,
  MACOS_SKILL_DESCRIPTION,
  stripBrowserSections,
} from '../src/server/macos-skill.ts';

let passed = 0;
let total = 0;
async function test(label, fn) {
  total += 1;
  try {
    await fn();
    passed += 1;
    console.log(`  ok   ${label}`);
  } catch (error) {
    console.error(`  FAIL ${label}: ${error.message}`);
    throw error;
  }
}

const OFFICIAL = [
  '---',
  'name: kimi-cu',
  'description: |',
  '  官方描述。',
  '---',
  '',
  '# kimi-cu — macOS CodeAct GUI 操作',
  '',
  '只通过 CodeAct MCP 的 `js` / `js_reset` 使用 KimiCU。`cua` 已由运行时提供，无需 import；参数细节以 `cua.help()` 和当前工具 schema 为准。默认后台操作，不移动真实光标，不自行激活应用。桌面任务使用下述 App API；浏览器任务使用当前工具描述中的 Browser Use API。控制面板的 CU/BU 开关在现有会话中生效，无需重连 MCP。',
  '',
  '## 基本工作流',
  '',
  '1. 用 `cua.listApps({ running_only: true })` 找到目标。',
  '',
  '## 坐标与目标绑定',
  '',
  '桌面参考。',
  '',
  '## 浏览器网页',
  '',
  '用 cua.createTab(url) 打开标签页，tab.getState() 读取页面。',
  '',
  '## JS 会话、输出与异常',
  '',
  '- `js` 默认 `scope:"persistent"`。',
  '- `js_reset` 用于重建。',
  '',
  '## 安全与结果判断',
  '',
  '安全参考。',
  '',
  '## CodeAct 入口迁移与排障',
  '',
  '旧迁移内容。',
  '',
  '## 服务和权限',
  '',
  '- `stale_window` / `stale_tab` 先重新列举目标。',
  '- `permission_required` 会立即返回。',
  '',
  '### 一键恢复 `fix`',
  '',
  '它验证桌面 CU；浏览器扩展、供应商容量及审批状态仍按各自错误处理。',
  '',
  '### WebBridge 端口冲突与地址变更',
  '',
  'kimi-webbridge status 确认连接。',
  '',
].join('\n');

await test('以官方正文为底，只剔除浏览器章节', () => {
  const adapted = adaptSkill(OFFICIAL);
  for (const kept of ['# kimi-cu — macOS CodeAct GUI 操作', '## 基本工作流', '桌面参考。', '## 坐标与目标绑定', '安全参考。', '## 服务和权限']) {
    assert.ok(adapted.includes(kept), `缺少保留内容: ${kept}`);
  }
  for (const dropped of ['浏览器网页', 'Browser Use', 'createTab', 'tab.getState', 'WebBridge', 'kimi-webbridge', '浏览器扩展', 'stale_tab']) {
    assert.ok(!adapted.includes(dropped), `不应包含: ${dropped}`);
  }
});

await test('DSH 适配替换工具名并保留恢复入口', () => {
  const adapted = adaptSkill(OFFICIAL);
  assert.ok(adapted.includes('`mcp__kimi-cu__js` / `mcp__kimi-cu__js_reset`'));
  assert.ok(adapted.includes('`mcp__kimi-cu__js` 默认 `scope:"persistent"`'));
  assert.ok(adapted.includes('`mcp__kimi-cu__js_reset` 用于重建'));
  assert.ok(adapted.includes('`kimi_cu_status({refresh:true})`'));
  assert.ok(adapted.includes('DSH 的多个会话共用同一条 MCP 连接'));
  assert.ok(adapted.includes('**真实指针和键盘输入只做兜底。**'));
  assert.ok(!adapted.includes('`js_reset` 用于重建'));
});

await test('保留章节内嵌浏览器 API 时拼接抛错回退', () => {
  const leaking = OFFICIAL.replace('桌面参考。', '用 cua.createTab(url) 打开页面。');
  assert.throws(() => adaptSkill(leaking), /browser APIs/);
});

await test('stripBrowserSections 按标题层级删除整节', () => {
  const stripped = stripBrowserSections(OFFICIAL);
  assert.ok(stripped.includes('桌面参考。'));
  assert.ok(!stripped.includes('浏览器网页'));
  assert.ok(!stripped.includes('WebBridge'));
});

await test('技能描述与 frontmatter 单一来源', async () => {
  const provider = createMacosSkillProvider(new AbortController().signal, () => {});
  const [candidate] = await provider.list();
  const text = readFileSync(new URL('../skills/macos/kimi-cu/SKILL.md', import.meta.url), 'utf8');
  const match = /^description:\s*\|\n((?:[ \t]+.*\n?)+?)(?=^---)/m.exec(text);
  assert.ok(match !== null, '未找到 frontmatter 描述');
  const frontmatter = match[1].split('\n').map((line) => line.trim()).filter(Boolean).join(' ');
  assert.equal(frontmatter, MACOS_SKILL_DESCRIPTION);
  assert.equal(candidate.description, MACOS_SKILL_DESCRIPTION);
});

await test('随包技能恢复上游结构且不含浏览器内容', () => {
  const mac = readFileSync(new URL('../skills/macos/kimi-cu/SKILL.md', import.meta.url), 'utf8');
  const win = readFileSync(new URL('../skills/windows/kimi-cu/SKILL.md', import.meta.url), 'utf8');
  for (const text of [mac, win]) {
    for (const banned of ['createTab', 'listBrowserTabs', 'attachTab', 'Browser Use', 'WebBridge', '浏览器']) {
      assert.ok(!text.includes(banned), `技能不应包含: ${banned}`);
    }
  }
  for (const heading of ['## 基本工作流', '## 坐标与目标绑定', '## 输入与编辑', '## 点击、滚动与拖拽', '## JS 会话、输出与异常', '## 安全与结果判断', '## CodeAct 入口迁移与排障', '## 服务和权限']) {
    assert.ok(mac.includes(heading), `macOS 技能缺少上游章节: ${heading}`);
  }
  assert.ok(mac.includes('**真实指针和键盘输入只做兜底。**'), 'macOS 技能缺少真实指针兜底规则');
});

console.log(`\n${passed}/${total} passed`);
