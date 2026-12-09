import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { adaptSkill, createMacosSkillProvider } from '../src/server/macos-skill.ts';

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

const LOCAL = [
  '# KimiCU macOS',
  '工作流正文。',
  '### 操作窗口',
  '本地窗口章节（拼接时不取）。',
  '## Chrome 网页',
  '本地浏览器章节（拼接时不取）。',
  '## 恢复',
  '恢复正文。',
  '',
].join('\n');

const OFFICIAL = [
  '# kimi-cu — macOS CodeAct GUI 操作',
  '前言。',
  '## 坐标与目标绑定',
  '桌面参考。',
  '## 浏览器网页',
  '用 cua.createTab(url) 打开标签页，tab.getState() 读取页面。',
  '### 子节',
  '子节内容。',
  '## JS 会话、输出与异常',
  '会话参考。',
  '## Chrome 桌面窗口',
  'Chrome 桌面参考。',
  '## CodeAct 入口迁移与排障',
  '迁移内容（拼接时不取）。',
  '## 服务和权限',
  '权限参考。',
  '### 一键恢复 `fix`',
  'fix 参考。',
  '### WebBridge 端口冲突与地址变更',
  'kimi-webbridge status 确认连接。',
  '',
].join('\n');

await test('拼接保留桌面章节，剔除浏览器章节', () => {
  const composed = adaptSkill(LOCAL, OFFICIAL);
  for (const kept of ['工作流正文。', '桌面参考。', '会话参考。', 'Chrome 桌面参考。', '恢复正文。', '权限参考。', 'fix 参考。']) {
    assert.ok(composed.includes(kept), `缺少保留内容: ${kept}`);
  }
  for (const dropped of ['Chrome 网页', '浏览器网页', 'createTab', 'tab.getState', 'WebBridge', 'kimi-webbridge', '本地浏览器章节', '迁移内容']) {
    assert.ok(!composed.includes(dropped), `不应包含: ${dropped}`);
  }
});

await test('保留章节内嵌浏览器 API 时拼接抛错回退', () => {
  const leaking = OFFICIAL.replace('桌面参考。', '用 cua.createTab(url) 打开页面。');
  assert.throws(() => adaptSkill(LOCAL, leaking), /browser APIs/);
});

await test('技能描述与 frontmatter 单一来源', async () => {
  const provider = createMacosSkillProvider(new AbortController().signal, () => {});
  const [candidate] = await provider.list();
  const text = readFileSync(new URL('../skills/macos/kimi-cu/SKILL.md', import.meta.url), 'utf8');
  const match = /^description:\s*\|\n((?:[ \t]+.*\n?)+?)(?=^---)/m.exec(text);
  assert.ok(match !== null, '未找到 frontmatter 描述');
  const frontmatter = match[1].split('\n').map((line) => line.trim()).filter(Boolean).join(' ');
  assert.equal(candidate.description, frontmatter);
});

await test('随包双平台技能不含浏览器指导', () => {
  const mac = readFileSync(new URL('../skills/macos/kimi-cu/SKILL.md', import.meta.url), 'utf8');
  const win = readFileSync(new URL('../skills/windows/kimi-cu/SKILL.md', import.meta.url), 'utf8');
  for (const text of [mac, win]) {
    for (const banned of ['createTab', 'listBrowserTabs', 'attachTab', 'Browser Use', 'WebBridge']) {
      assert.ok(!text.includes(banned), `技能不应包含: ${banned}`);
    }
  }
  assert.ok(!mac.includes('Chrome 网页'));
  assert.ok(!win.includes('网页、Electron'));
});

console.log(`\n${passed}/${total} passed`);
