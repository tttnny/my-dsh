import assert from 'node:assert/strict';
import test from 'node:test';
import { inspectPatchYaml } from './patch-contract.mjs';

test('ptc-runtime 废弃配置键与 workflowEngine isolate 检出并给准行号', () => {
  const lines = [
    '- insert:',
    '  - id: ptc-runtime',
    '    config:',
    '      executionMode: persistent-in-memory',
    '  - id: creator',
    '    isolate:',
    '      workflowEngine: true',
  ];
  const issues = inspectPatchYaml('cordis.patch.yml', lines.join('\n'));
  assert.deepEqual(issues.map(i => i.line).sort((a, b) => a - b), [4, 7]);
});

test('已删包在非 name 字段与列表引用中被检出，合法包名不误报', () => {
  const issues = inspectPatchYaml('cordis.patch.yml', [
    '- id: custom',
    '  config:',
    '    fallback: "@deepseek-ai/dsh-tool-ralph"',
    '    plugins:',
    '      - "@deepseek-ai/dsh-workflow-ptc"',
  ].join('\n'));
  assert.equal(issues.length, 2, JSON.stringify(issues));
  assert.deepEqual(inspectPatchYaml('cordis.patch.yml', "- id: llm\n  config:\n    executionMode: normal\n    isolate:\n      compaction: true\n"), []);
});

test('override 行（仅 id + config）与嵌套 config.plugins 同样被检查', () => {
  const issues = inspectPatchYaml('preset.patch.yml', [
    '- id: ptc-runtime',
    '  config:',
    '    scriptPersistence: true',
  ].join('\n'));
  assert.equal(issues.length, 1);
  assert.equal(issues[0].line, 3);
});

test('覆盖已删除的内置 preset-cordis 行被检出，preset-ptc 与自定义行放行', () => {
  const issues = inspectPatchYaml('cordis.patch.yml', [
    '- id: preset-cordis',
    '  config:',
    '    plugins: []',
    '- id: preset-ptc',
    '  config:',
    '    order: 1',
  ].join('\n'));
  assert.equal(issues.length, 1, JSON.stringify(issues));
  assert.equal(issues[0].line, 1);
});
