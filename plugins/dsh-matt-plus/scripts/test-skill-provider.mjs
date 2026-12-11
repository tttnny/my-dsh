import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  SKILL_NAMES,
  SKILL_PROVIDER_NAME,
  SKILL_RANK,
  SKILL_SOURCE,
  createSkillProvider,
  loadSkills,
  parseSkillMarkdown,
} from '../src/skill-provider.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

let passed = 0;
const failures = [];
async function test(name, fn) {
  try {
    await fn();
    console.log('  ✓ [PASS] ' + name);
    passed++;
  } catch (err) {
    console.error('  ✗ [FAIL] ' + name + ': ' + err.message);
    failures.push(name);
  }
}

function frontmatter(fields) {
  return '---\n' + fields + '\n---\n\nbody line\n';
}

await test('解析：双引号转义按 YAML 读取，正文去掉 frontmatter', () => {
  const parsed = parseSkillMarkdown(frontmatter('name: demo\ndescription: "a \\"quoted\\" value"'), 'demo/SKILL.md');
  assert.equal(parsed.name, 'demo');
  assert.equal(parsed.description, 'a "quoted" value');
  assert.equal(parsed.content, 'body line');
  assert.deepEqual(parsed.invocation, { modelInvocable: true, userInvocable: true });
});

await test('解析：不带引号的 description 取整行，单引号不影响', () => {
  const parsed = parseSkillMarkdown(frontmatter("name: demo\ndescription: plain text with 'quotes'"), 'demo/SKILL.md');
  assert.equal(parsed.description, "plain text with 'quotes'");
});

await test('解析：折叠描述、单引号标量和行尾注释按 YAML 读取', () => {
  const path = 'demo/SKILL.md';
  const folded = parseSkillMarkdown(frontmatter("name: 'demo' # 名字\ndescription: >- # 描述\n  This is a valid YAML description.\n  More detail."), path);
  assert.equal(folded.name, 'demo');
  assert.equal(folded.description, 'This is a valid YAML description. More detail.');
  assert.equal(folded.content, 'body line');
  const quoted = parseSkillMarkdown(frontmatter("name: demo\ndescription: 'it''s # text' # 注释\ndisable-model-invocation: 'on'\nuser-invocable: false # 注释"), path);
  assert.equal(quoted.description, "it's # text");
  assert.deepEqual(quoted.invocation, { modelInvocable: false, userInvocable: false });
});

await test('解析：CRLF 与空行都认', () => {
  const parsed = parseSkillMarkdown('---\r\nname: demo\r\ndescription: "x"\r\n\r\n---\r\n\r\nbody\r\n', 'demo/SKILL.md');
  assert.equal(parsed.name, 'demo');
  assert.equal(parsed.content, 'body');
});

await test('解析：disable-model-invocation 认 true 与 yes，user-invocable 认 false', () => {
  assert.equal(parseSkillMarkdown(frontmatter('name: demo\ndescription: x\ndisable-model-invocation: true'), 'x').invocation.modelInvocable, false);
  assert.equal(parseSkillMarkdown(frontmatter('name: demo\ndescription: x\ndisable-model-invocation: yes'), 'x').invocation.modelInvocable, false);
  assert.equal(parseSkillMarkdown(frontmatter('name: demo\ndescription: x\nuser-invocable: false'), 'x').invocation.userInvocable, false);
});

await test('解析：缺 frontmatter、缺 description、非法 name 各自抛错', () => {
  assert.throws(() => parseSkillMarkdown('no frontmatter', 'x/SKILL.md'), /missing YAML frontmatter/);
  assert.throws(() => parseSkillMarkdown('---\nname: demo\n---\nbody', 'x/SKILL.md'), /requires a description/);
  assert.throws(() => parseSkillMarkdown(frontmatter('name: Demo\ndescription: x'), 'x/SKILL.md'), /kebab-case/);
  assert.throws(() => parseSkillMarkdown(frontmatter('name: demo\ndescription: x\ndisable-model-invocation: maybe'), 'x/SKILL.md'), /must be a boolean/);
});

await test('解析：YAML 语法和字段错误会报告源文件', () => {
  const parse = (fields) => parseSkillMarkdown(frontmatter(fields), 'fixtures/SKILL.md');
  assert.throws(() => parse('name: demo\ndescription: [invalid'), /fixtures\/SKILL\.md: invalid YAML frontmatter/);
  assert.throws(() => parse('name: 42\ndescription: x'), /fixtures\/SKILL\.md: .*kebab-case/);
  assert.throws(() => parse('name: demo\ndescription: [invalid]'), /fixtures\/SKILL\.md: .*requires a description/);
  assert.throws(() => parse('name: demo\ndescription: x\nuser-invocable: null'), /fixtures\/SKILL\.md: .*"user-invocable" must be a boolean/);
});

const definitions = loadSkills();

await test('随包技能都在，名字、来源、资源目录与路径都对', () => {
  assert.deepEqual([...definitions.keys()], SKILL_NAMES);
  for (const name of SKILL_NAMES) {
    const definition = definitions.get(name);
    assert.equal(definition.name, name);
    assert.ok(definition.description.length > 0);
    assert.equal(definition.provider, SKILL_PROVIDER_NAME);
    assert.equal(definition.source, SKILL_SOURCE);
    assert.equal(definition.resourceBase.kind, 'directory');
    assert.equal(definition.resourceBase.path, join(root, 'skills', name));
    assert.equal(definition.path, join(definition.resourceBase.path, 'SKILL.md'));
    assert.ok(existsSync(definition.path));
    assert.equal(definition.content.includes('---\nname:'), false);
    assert.equal(definition.content, definition.content.trim());
  }
});

await test('调用策略照 frontmatter：implement-spec 与 retro 只给用户调', () => {
  assert.equal(definitions.get('implement-spec').invocation.modelInvocable, false);
  assert.equal(definitions.get('implement-spec').invocation.userInvocable, true);
  assert.equal(definitions.get('grilling').invocation.modelInvocable, true);
  assert.equal(definitions.get('code-review').invocation.modelInvocable, true);
  const retro = definitions.get('retro');
  assert.deepEqual(retro.invocation, { modelInvocable: false, userInvocable: true });
  assert.match(retro.content, /\(SESSION-EVIDENCE\.md\)/);
  for (const file of ['SESSION-EVIDENCE.md', 'session-index.mjs']) {
    assert.ok(existsSync(join(retro.resourceBase.path, file)));
  }
});

await test('正文带着适配与增强：grilling 的表单轮与收工条件', () => {
  const content = definitions.get('grilling').content;
  assert.match(content, /每轮只调用一次 `grilling_form`/);
  assert.match(content, /有独立 schema 时直接调用/);
  assert.match(content, /有 SDK 绑定时在 `run_code` 里单独调用 `tools\.grilling_form`/);
  assert.match(content, /两种入口都缺席时，用普通对话/);
  assert.match(content, /工具拒绝输入时，.*重调 `grilling_form`/);
  assert.match(content, /本次会话派出的所有子代理都已回报/);
});

await test('正文带着适配与增强：implement-spec 按解锁数分派，在集成工作树依次合并', () => {
  const content = definitions.get('implement-spec').content;
  assert.match(content, /subagent_fork/);
  assert.match(content, /将 `cwd` 设为该工作树的绝对路径/);
  assert.match(content, /interrupt_agent/);
  assert.match(content, /分派工单时，从集成分支当时的最新提交/);
  assert.match(content, /等探索子代理回报并确认探索笔记路径/);
  assert.match(content, /按每张工单合并后能立即让多少其他工单进入可开工集合，从多到少分派/);
  assert.match(content, /把 `cwd` 设为第 3 步记录的集成工作树绝对路径/);
  assert.match(content, /用 `send_message` 交给同一个专职合并子代理依次合并/);
});

await test('正文带着适配与增强：code-review 的命名、等待回报、纠偏与两处只读约束', () => {
  const content = definitions.get('code-review').content;
  assert.match(content, /standards-review.*spec-review/);
  assert.match(content, /用 `wait_agent` 等待所有已启动的审查子代理回报/);
  assert.match(content, /interrupt_agent/);
  assert.equal(content.match(/只做审查，不修改工作树，不创建提交。/g)?.length, 2);
});

await test('provider：每个候选的 rank 为 SKILL_RANK，get 取回同一份定义', async () => {
  const provider = createSkillProvider(definitions);
  assert.equal(provider.name, SKILL_PROVIDER_NAME);
  const candidates = await provider.list();
  assert.equal(candidates.length, 4);
  for (const [index, candidate] of candidates.entries()) {
    assert.equal(candidate.name, SKILL_NAMES[index]);
    assert.equal(candidate.rank, SKILL_RANK);
    assert.equal(candidate.provider, SKILL_PROVIDER_NAME);
    assert.equal(candidate.source, SKILL_SOURCE);
    assert.equal(candidate.locator, candidate.name);
    assert.equal(await provider.get(candidate), definitions.get(candidate.name));
  }
  assert.equal(await provider.get({ locator: 'nope' }), undefined);
});

console.log(passed + '/' + (passed + failures.length) + ' passed');
process.exitCode = failures.length === 0 ? 0 : 1;
