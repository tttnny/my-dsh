import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import { ENABLED_ATTRIBUTES, FEATURE_ATTRIBUTES, ROOT_ATTRIBUTE, applyProjection, clearProjection, projectSettings } from '../src/client/conversation/settings.ts';
import { bindProjection } from '../src/client/conversation/binding.ts';
import { DEFAULT_THEME_CONFIG } from '../src/shared/config.ts';

assert.deepEqual(Object.keys(FEATURE_ATTRIBUTES), ['blocks', 'codeBlocks', 'bubbles', 'changedFiles', 'headerTabs']);
for (const key of Object.keys(FEATURE_ATTRIBUTES)) {
  assert.equal(typeof DEFAULT_THEME_CONFIG[key], 'boolean', `${key} has a default`);
}

const enabled = projectSettings();
assert.equal(enabled.attributes[ROOT_ATTRIBUTE], 'on');
assert.equal(enabled.attributes['data-np-blocks'], 'on');
assert.equal(enabled.attributes['data-np-header-tabs'], 'on');
assert.equal(enabled.attributes['data-np-bubbles'], 'on');
assert.equal(enabled.attributes['data-np-changed-files'], 'on');
assert.equal(enabled.attributes['data-np-code'], 'on');
for (const removed of ['data-np-markdown', 'data-np-typography', 'data-np-headings', 'data-np-quotes', 'data-np-tables', 'data-np-question-reply', 'data-np-settings-nav', 'data-np-process-activity']) {
  assert.equal(removed in enabled.attributes, false, `${removed} is no longer projected`);
  assert.equal(ENABLED_ATTRIBUTES.includes(removed), false);
}
assert.equal(Object.keys(enabled.attributes).length, ENABLED_ATTRIBUTES.length);

assert.equal(projectSettings({ blocks: false }).attributes['data-np-blocks'], null);
assert.equal(projectSettings({ blocks: false }).attributes['data-np-code'], 'on');
assert.equal(projectSettings({ headerTabs: false }).attributes['data-np-header-tabs'], null);
assert.equal(projectSettings({ bubbles: false }).attributes['data-np-bubbles'], null);
assert.equal(projectSettings({ changedFiles: false }).attributes['data-np-changed-files'], null);

const dom = new JSDOM('<!doctype html><html><body></body></html>');
const root = dom.window.document.documentElement;
applyProjection(root, enabled);
assert.equal(root.getAttribute('data-native-plus'), 'on');
assert.equal(root.getAttribute('data-np-blocks'), 'on');
clearProjection(root);
for (const attribute of ENABLED_ATTRIBUTES) assert.equal(root.hasAttribute(attribute), false);

let value = {};
const listeners = new Set();
const form = {
  getSnapshot: () => ({ status: 'ready', value }),
  subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
};
const dispose = bindProjection(root, form);
assert.equal(root.getAttribute('data-native-plus'), 'on');
assert.equal(root.getAttribute('data-np-blocks'), 'on');
value = { blocks: false, headerTabs: false, questionReply: false };
for (const fn of listeners) fn();
assert.equal(root.hasAttribute('data-np-blocks'), false);
assert.equal(root.hasAttribute('data-np-bubbles'), false, 'legacy questionReply:false projects merged bubbles off');
assert.equal(root.hasAttribute('data-np-header-tabs'), false);
assert.equal(root.getAttribute('data-np-code'), 'on');
dispose();
for (const attribute of ENABLED_ATTRIBUTES) assert.equal(root.hasAttribute(attribute), false);
assert.equal(listeners.size, 0);
console.log('test-projection: PASS');
