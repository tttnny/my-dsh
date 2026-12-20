import assert from 'node:assert/strict';

import { formatClock, parseUpdate, titleOf } from '../src/client/row-model.ts';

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

test('meta 保留标题与正文，空白标题当没有', () => {
  assert.deepEqual(parseUpdate({ title: 'M', message: 'meta 正文' }), { title: 'M', message: 'meta 正文' });
  assert.deepEqual(parseUpdate({ message: '只有正文' }), { message: '只有正文' });
  assert.deepEqual(parseUpdate({ title: '', message: '正文' }), { message: '正文' });
  assert.deepEqual(parseUpdate({ title: '   ', message: '正文' }), { message: '正文' });
  assert.equal(parseUpdate({ title: '   ' }), null);
  assert.deepEqual(parseUpdate({ title: '  标题  ', message: '正文' }), { title: '标题', message: '正文' });
});

test('标题优先，其次正文首行，最后兜底', () => {
  assert.equal(titleOf({ title: '模型给的', message: '正文首行\n第二行' }, '更新'), '模型给的');
  assert.equal(titleOf({ title: '  模型给的  ', message: '' }, '更新'), '模型给的');
  assert.equal(titleOf({ title: '   ', message: '正文首行\n第二行' }, '更新'), '正文首行');
  assert.equal(titleOf({ message: '\n  正文首行  \n第二行' }, '更新'), '正文首行');
  assert.equal(titleOf({ title: '   ', message: '   ' }, '更新'), '更新');
  assert.equal(titleOf({ message: '   ' }, '更新'), '更新');
});

test('正文首行过长时按码点截断到 60 字以内且不拆代理对', () => {
  const long = '一'.repeat(200);
  const title = titleOf({ message: long }, '更新');
  assert.ok([...title].length <= 60);
  assert.ok(title.endsWith('…'));
  const emoji35 = '🚀'.repeat(35);
  assert.equal(titleOf({ message: emoji35 }, '更新'), emoji35);
  const emoji65 = '🚀'.repeat(65);
  const clipped = titleOf({ message: emoji65 }, '更新');
  assert.equal([...clipped].length, 60);
  assert.equal(clipped, `${'🚀'.repeat(59)}…`);
  assert.equal(clipped.isWellFormed(), true);
});

test('时间格式是 MM-DD HH:mm，缺省给 null', () => {
  const stamp = new Date(2026, 9, 28, 18, 47).getTime();
  assert.equal(formatClock(stamp), '10-28 18:47');
  assert.equal(formatClock(undefined), null);
  assert.equal(formatClock('x'), null);
});

console.log(`${passed}/${total} passed`);
