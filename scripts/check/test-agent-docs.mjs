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
  put('plugins/dsh-probe/package.json', JSON.stringify({ engines: { dsh: '>=0.3.0-rc.4' } }));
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

test('接受相对链接、中文锚点、命令路径和预发布版本', (t) => {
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
    '\`dsh-v0.3.0-rc.99\`',
    '',
  ].join('\n'));
  const { errors } = checkAgentDocs({ root });
  assert.ok(errors.some(error => /链接目标不存在 missing[.]md/u.test(error)), errors.join('\n'));
  assert.ok(errors.some(error => /锚点不存在.*不存在/u.test(error)), errors.join('\n'));
  assert.ok(errors.some(error => /命令路径不存在 tools\/missing[.]mjs/u.test(error)), errors.join('\n'));
  assert.ok(errors.some(error => /脚本不存在 missing/u.test(error)), errors.join('\n'));
  assert.ok(errors.some(error => /绝对路径/u.test(error)), errors.join('\n'));
  assert.ok(errors.some(error => /未声明的 DSH 版本 0[.]3[.]0-rc[.]99/u.test(error)), errors.join('\n'));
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
