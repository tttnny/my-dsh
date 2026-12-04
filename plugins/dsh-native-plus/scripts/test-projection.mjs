import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import {
  ACTIVITY_ROOT_ATTRIBUTE, DEFAULT_SETTINGS, FEATURE_ATTRIBUTES,
  INLINE_STROKE_ATTRIBUTE, INLINE_TINT_ATTRIBUTE, PROJECTED_ATTRIBUTES, ROOT_ATTRIBUTE,
  applyProjection, clearProjection, normalizeSettings, projectSettings,
} from '../src/client/settings.ts';
import { SWITCHES, defaultConfig } from '../src/client/schema.ts';

let passed = 0;
let total = 0;
function test(label, fn) {
  total += 1;
  try {
    fn();
    passed += 1;
    console.log('  ok   ' + label);
  } catch (error) {
    console.error('  FAIL ' + label + ': ' + error.message);
    throw error;
  }
}

test('空配置落到出厂值', () => {
  assert.deepEqual(normalizeSettings(undefined), defaultConfig());
  assert.deepEqual(normalizeSettings({}), defaultConfig());
});

test('不是布尔值的脏值退回出厂值', () => {
  const dirty = normalizeSettings({ headings: 'false', inlineCodeStroke: null });
  assert.equal(dirty.headings, DEFAULT_SETTINGS.headings);
  assert.equal(dirty.inlineCodeStroke, DEFAULT_SETTINGS.inlineCodeStroke);
});

test('关掉的开关原样保留', () => {
  const off = normalizeSettings({ tables: false, inlineCode: false });
  assert.equal(off.tables, false);
  assert.equal(off.inlineCode, false);
});

test('投影写的就是那一组根属性，没有别的', () => {
  const projection = projectSettings(normalizeSettings({}));
  assert.deepEqual(Object.keys(projection).sort(), ['attributes']);
  assert.deepEqual(Object.keys(projection.attributes).sort(), [...PROJECTED_ATTRIBUTES].sort());
  assert.equal(projection.attributes[ROOT_ATTRIBUTE], 'on');
  for (const attribute of Object.values(FEATURE_ATTRIBUTES)) {
    assert.equal(projection.attributes[attribute], 'on', attribute + ' 默认应当打开');
  }
  assert.equal(projection.attributes[INLINE_TINT_ATTRIBUTE], 'on');
  assert.equal(projection.attributes[INLINE_STROKE_ATTRIBUTE], null);
  assert.equal(projection.attributes[ACTIVITY_ROOT_ATTRIBUTE], 'on');
});

test('每项装饰都能单独关掉，互不影响', () => {
  for (const [key, attribute] of Object.entries(FEATURE_ATTRIBUTES)) {
    const projection = projectSettings(normalizeSettings({ [key]: false }));
    assert.equal(projection.attributes[attribute], null, key + ' 关掉后属性还在');
    assert.equal(projection.attributes[ROOT_ATTRIBUTE], 'on', key + ' 关掉后根属性没了');
    for (const [otherKey, otherAttribute] of Object.entries(FEATURE_ATTRIBUTES)) {
      if (otherKey === key) continue;
      assert.equal(projection.attributes[otherAttribute], 'on', key + ' 关掉把 ' + otherKey + ' 也关了');
    }
  }
});

test('行内代码的两个子项都受父开关约束', () => {
  const strokeOn = projectSettings(normalizeSettings({ inlineCodeStroke: true }));
  assert.equal(strokeOn.attributes[INLINE_STROKE_ATTRIBUTE], 'on');
  assert.equal(strokeOn.attributes[INLINE_TINT_ATTRIBUTE], 'on');

  const tintOff = projectSettings(normalizeSettings({ inlineCodeTint: false }));
  assert.equal(tintOff.attributes[INLINE_TINT_ATTRIBUTE], null);
  assert.equal(tintOff.attributes[INLINE_STROKE_ATTRIBUTE], null);

  const parentOff = projectSettings(normalizeSettings({
    inlineCode: false, inlineCodeTint: true, inlineCodeStroke: true,
  }));
  assert.equal(parentOff.attributes[INLINE_TINT_ATTRIBUTE], null);
  assert.equal(parentOff.attributes[INLINE_STROKE_ATTRIBUTE], null);
});

test('侧边栏标记是另一件事', () => {
  const off = projectSettings(normalizeSettings({ workspaceActivity: false }));
  assert.equal(off.attributes[ACTIVITY_ROOT_ATTRIBUTE], null);
  assert.equal(off.attributes[ROOT_ATTRIBUTE], 'on');
  assert.equal(off.attributes[FEATURE_ATTRIBUTES.headings], 'on');
});

test('整体停用时不留任何生效痕迹', () => {
  const projection = projectSettings(normalizeSettings({}), false);
  assert.ok(Object.values(projection.attributes).every((value) => value === null));
});

test('写到真 DOM 上再撤掉，元素上不留东西', () => {
  const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>');
  const root = dom.window.document.documentElement;
  applyProjection(root, projectSettings(normalizeSettings({})));
  assert.equal(root.getAttribute(ROOT_ATTRIBUTE), 'on');
  assert.equal(root.getAttribute(FEATURE_ATTRIBUTES.tables), 'on');
  clearProjection(root);
  for (const attribute of PROJECTED_ATTRIBUTES) {
    assert.equal(root.getAttribute(attribute), null, attribute + ' 没撤掉');
  }
});

test('重复投影是幂等的，不会叠出第二份', () => {
  const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>');
  const root = dom.window.document.documentElement;
  const projection = projectSettings(normalizeSettings({}));
  applyProjection(root, projection);
  applyProjection(root, projection);
  assert.equal(root.getAttribute(ROOT_ATTRIBUTE), 'on');
  assert.equal(root.getAttribute(FEATURE_ATTRIBUTES.lists), 'on');
});

test('配置项保持精简：开关数在预期内', () => {
  assert.equal(SWITCHES.length, 10, `开关表长到了 ${SWITCHES.length} 条`);
});

console.log(`${passed}/${total} passed`);
