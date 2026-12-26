import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';

import { checkAgentDocs } from './agent-docs.mjs';

const repo = resolve(import.meta.dirname, '../..');

function fixture(t) {
  const tmp = join(repo, 'tmp');
  mkdirSync(tmp, { recursive: true });
  const root = mkdtempSync(join(tmp, 'agent-docs-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const put = (path, content = '') => {
    const target = join(root, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  };
  put('package.json', JSON.stringify({ scripts: { check: 'node tools/check.mjs', test: 'node --test' } }));
  put('plugins/dsh-probe/package.json', JSON.stringify({
    engines: { dsh: '^0.3.0-rc.4' },
    peerDependencies: { '@deepseek-ai/dsh-client-foo': '>=0.9.0' },
  }));
  put('tools/check.mjs', 'export {};\n');
  put('CODING_STANDARDS.md', '# 证据\n');
  put('docs/subsystem/agent-work.md', '# 取证\n\n## 运行时和升级\n');
  put('docs/subsystem/plugin-pages.md', '# 页面\n');
  put('AGENTS.md', [
    '# 约定',
    '[证据](./CODING_STANDARDS.md) [运行时](docs/subsystem/agent-work.md#运行时和升级)',
    '运行 \`node tools/check.mjs\` 和 \`npm run check\`。',
    '当前目标 \`dsh-v0.3.0-rc.4\`。',
    '',
  ].join('\n'));
  return { root, put };
}

test('接受相对链接、中文锚点、命令路径和 ^ 区间内的预发布版本', (t) => {
  const { root, put } = fixture(t);
  put('docs/中文 文档.md', '# 标题 空格\n');
  put('docs/a (b).md', '# 页面\n');
  put('AGENTS.md', [
    '# 约定',
    '[证据](./CODING_STANDARDS.md)',
    '[中文](<docs/中文 文档.md#标题-空格>)',
    '[括号](<docs/a (b).md>)',
    '运行 \`node tools/check.mjs\` 和 \`npm run check\`。',
    '当前目标 \`dsh-v0.3.0-rc.4\`。',
    '',
    '\`\`\`sh',
    'node tools/not-real.mjs',
    '\`\`\`',
    '',
  ].join('\n'));
  assert.deepEqual(checkAgentDocs({ root }).errors, []);
});

test('报告失效链接、锚点、命令、脚本、绝对路径和未声明版本', (t) => {
  const { root, put } = fixture(t);
  put('AGENTS.md', [
    '# 约定',
    '[缺失](missing.md)',
    '[坏锚点](docs/subsystem/agent-work.md#不存在)',
    '\`node tools/missing.mjs\`',
    '\`npm run missing\`',
    '/Users/someone/private/repo',
    '~/Desktop/work/github/deepseek-harness',
    '\`dsh-v0.3.0-rc.3\`',
    '',
  ].join('\n'));
  const { errors } = checkAgentDocs({ root });
  assert.ok(errors.some(error => /链接目标不存在 missing[.]md/u.test(error)), errors.join('\n'));
  assert.ok(errors.some(error => /锚点不存在.*不存在/u.test(error)), errors.join('\n'));
  assert.ok(errors.some(error => /命令路径不存在 tools\/missing[.]mjs/u.test(error)), errors.join('\n'));
  assert.ok(errors.some(error => /脚本不存在 missing/u.test(error)), errors.join('\n'));
  assert.ok(errors.some(error => /绝对路径/u.test(error)), errors.join('\n'));
  assert.ok(errors.some(error => /未声明的 DSH 版本 0[.]3[.]0-rc[.]3/u.test(error)), errors.join('\n'));
});

test('README 裸版本检查识别 ^ range 且 peerDependencies 版本不混入合法版本集', (t) => {
  const { root, put } = fixture(t);
  put('README.md', '适用于 DSH 0.3.0-rc.3。使用 `dsh-v0.9.0`。\n');
  let errors = checkAgentDocs({ root }).errors;
  assert.ok(errors.some(error => /README\.md:1: 未声明的 DSH 版本 0\.3\.0-rc\.3/u.test(error)), errors.join('\n'));
  assert.ok(errors.some(error => /未声明的 DSH 版本 0\.9\.0/u.test(error)), errors.join('\n'));
  put('README.md', '适用于 DSH 0.3.0-rc.4。使用 `dsh-v0.3.0-rc.4`。\n');
  assert.deepEqual(checkAgentDocs({ root }).errors, []);
});

test('显式豁免只覆盖下一行或本行，不掩盖其他行', (t) => {
  const { root, put } = fixture(t);
  put('AGENTS.md', [
    '# 约定',
    '<!-- agent-docs: ignore-next-line -->',
    '/Users/someone/private/repo',
    '<!-- agent-docs: ignore --> /Users/someone/other',
    '\`dsh-v9.9.9\`',
    '',
  ].join('\n'));
  const { errors } = checkAgentDocs({ root });
  assert.equal(errors.length, 1, errors.join('\n'));
  assert.match(errors[0], /9[.]9[.]9/u);
});

test('非法百分号编码单独报错，不回显整行', (t) => {
  const { root, put } = fixture(t);
  put('AGENTS.md', '# 约定\n[坏](%E0%A4%A)\n');
  const { errors } = checkAgentDocs({ root });
  assert.ok(errors.some(error => /编码无效/u.test(error)), errors.join('\n'));
});

test('统一检查插件文档、preset 详情与锚点，跳过行内代码、围栏和 vendored 源', (t) => {
  const { root, put } = fixture(t);
  put('plugins/dsh-probe/docs/DETAIL.md', '# Demo\n![Preview](./missing.svg)\n');
  put('plugins/dsh-probe/skills/local/SKILL.md', '[Local guide](./missing-guide.md)\n');
  put('docs/rules/presets.md', '# Rules\n\n## Install\n');
  put('presets/demo-preset/DETAILS.md', [
    '# Details',
    'See [the install guide](../../docs/rules/presets.md#install).',
    '[Bad anchor](../../docs/rules/presets.md#nope)',
    '`[inline example](./inline-example.md)`',
    '```md',
    '[fenced example](./fenced-example.md)',
    '```',
    '[External](https://example.invalid/guide.md) [Mail](mailto:a@b.c) [External scheme](tel:123)',
  ].join('\n'));
  put('plugins/dsh-probe/upstream/README.md', '[Upstream](./upstream-only.md)\n');
  put('plugins/dsh-probe/skills/vendor/SKILL.md', '[Vendor](./vendor-only.md)\n');
  put('plugins/dsh-probe/upstream-lock.json', JSON.stringify({ vendored: 'skills/vendor' }));
  const { errors } = checkAgentDocs({ root });
  assert.ok(errors.some(e => /plugins\/dsh-probe\/docs\/DETAIL\.md: 链接目标不存在 \.\/missing\.svg/u.test(e)), errors.join('\n'));
  assert.ok(errors.some(e => /plugins\/dsh-probe\/skills\/local\/SKILL\.md: 链接目标不存在 \.\/missing-guide\.md/u.test(e)), errors.join('\n'));
  assert.ok(errors.some(e => /链接锚点不存在 .*#nope/u.test(e)), errors.join('\n'));
  assert.ok(!errors.some(e => /inline-example|fenced-example|upstream-only|vendor-only/.test(e)), errors.join('\n'));
  put('plugins/dsh-probe/docs/ok.md', '# OK\n[Details](../../../presets/demo-preset/DETAILS.md)\n');
  const second = checkAgentDocs({ root }).errors;
  assert.ok(!second.some(e => e.includes('docs/ok.md')), second.join('\n'));
});
