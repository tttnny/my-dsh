import assert from 'node:assert/strict';
import test from 'node:test';
import { inspectRetiredDocRefs } from './retired-doc-refs.mjs';

test('推荐安装或现存能力中引用退役包名被检出', () => {
  const issues = inspectRetiredDocRefs('plugins/dsh-demo/README.md', [
    '安装插件：',
    '```sh',
    'dsh plugin --profile web add @lynn123411/dsh-cot-translation',
    '```',
    '工作流使用 `@deepseek-ai/dsh-workflow-ptc` 执行。',
    '可安装 `@lynn123411/dsh-creator-run-code` 运行代码。',
  ].join('\n'));
  assert.deepEqual(issues.map(i => i.line), [3, 5, 6]);
});

test('明确说明已移除/历史迁移的语句与显式豁免不误报', () => {
  assert.deepEqual(inspectRetiredDocRefs('docs/upgrade.md', [
    '0.4.0 已移除 `@deepseek-ai/dsh-workflow-ptc` 与 `@deepseek-ai/dsh-tool-workflow`，请删除对应 patch 行。',
    '<!-- retired-doc-refs: ignore-next-line -->',
    '详见迁移对照 `@deepseek-ai/dsh-client-ui-workflow-run`',
  ].join('\n')), []);
});

test('普通现存包名不误报', () => {
  assert.deepEqual(inspectRetiredDocRefs('README.md', 'dsh plugin --profile web add @lynn123411/dsh-theme'), []);
});
