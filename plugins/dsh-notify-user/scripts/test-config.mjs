import assert from 'node:assert/strict';

import { DEFAULT_ENABLED, enabledFor, isSubagent, normalizeSummaryRender, resolveNudgeThreshold } from '../src/shared/config.ts';

let passed = 0;
let total = 0;
function test(label, fn) {
  total += 1;
  try {
    fn();
    passed += 1;
    console.log(`  ok   ${label}`);
  } catch (error) {
    console.error(`  FAIL ${label}: ${error.message}`);
    throw error;
  }
}

test('默认值是关闭', () => {
  assert.equal(DEFAULT_ENABLED, false);
});

test('没有记录时用默认值', () => {
  assert.equal(enabledFor(undefined, true, 's1'), true);
  assert.equal(enabledFor({}, true, 's1'), true);
  assert.equal(enabledFor(undefined, false, 's1'), false);
});

test('有记录时用会话自己的值', () => {
  assert.equal(enabledFor({ s1: false }, true, 's1'), false);
  assert.equal(enabledFor({ s1: true }, false, 's1'), true);
});

test('只看当前会话的记录', () => {
  assert.equal(enabledFor({ s2: false }, true, 's1'), true);
});

test('字典里的脏数据当没写', () => {
  assert.equal(enabledFor({ s1: 'no' }, true, 's1'), true);
  assert.equal(enabledFor({ s1: null }, false, 's1'), false);
});

test('原型上的同名键不算记录', () => {
  assert.equal(enabledFor({}, true, 'constructor'), true);
  assert.equal(enabledFor({}, false, 'toString'), false);
});

test('分别应用默认阈值，0 与小数按既有规则归一化', () => {
  assert.equal(resolveNudgeThreshold('ptc', undefined), 15);
  assert.equal(resolveNudgeThreshold('native', undefined), 20);
  assert.equal(resolveNudgeThreshold('ptc', 0), 0);
  assert.equal(resolveNudgeThreshold('native', 12), 12);
  assert.equal(resolveNudgeThreshold('ptc', 140), 100);
  assert.equal(resolveNudgeThreshold('native', 2.9), 2);
  assert.equal(resolveNudgeThreshold('native', 'x'), 20);
});

test('摘要呈现把旧 blue 与 card 合并成圆点卡片，只保留 card / prose', () => {
  assert.equal(normalizeSummaryRender(undefined), 'card');
  assert.equal(normalizeSummaryRender('card'), 'card');
  assert.equal(normalizeSummaryRender('blue'), 'card');
  assert.equal(normalizeSummaryRender('prose'), 'prose');
  assert.equal(normalizeSummaryRender('nope'), 'card');
});

test('子代理判定：origin、浏览器寻址或委派深度任一成立', () => {
  assert.equal(isSubagent({}), false);
  assert.equal(isSubagent({ origin: 'startup' }), false);
  assert.equal(isSubagent({ origin: 'side' }), false);
  assert.equal(isSubagent({ origin: 'rewind' }), false);
  assert.equal(isSubagent({ origin: 'subagent' }), true);
  assert.equal(isSubagent({ addressedSubagent: true }), true);
  assert.equal(isSubagent({ addressedSubagent: false }), false);
  assert.equal(isSubagent({ delegationDepth: 0 }), false);
  assert.equal(isSubagent({ delegationDepth: 1 }), true);
  assert.equal(isSubagent({ delegationDepth: 2 }), true);
});

console.log(`${passed}/${total} passed`);
