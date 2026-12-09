import assert from 'node:assert/strict';

import { DEFAULT_ENABLED, enabledFor } from '../src/shared/config.ts';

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

console.log(`${passed}/${total} passed`);
