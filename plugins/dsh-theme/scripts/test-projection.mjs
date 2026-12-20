import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import { ENABLED_ATTRIBUTES, FEATURE_ATTRIBUTES, ROOT_ATTRIBUTE, applyProjection, clearProjection, projectSettings } from '../src/client/conversation/settings.ts';
import { bindProjection } from '../src/client/conversation/binding.ts';
import { DEFAULT_THEME_CONFIG } from '../src/shared/config.ts';

for (const key of Object.keys(FEATURE_ATTRIBUTES)) {
  assert.equal(typeof DEFAULT_THEME_CONFIG[key], 'boolean', `${key} has a default`);
}

const enabled = projectSettings();
assert.equal(enabled.attributes[ROOT_ATTRIBUTE], 'on');
assert.equal(enabled.attributes['data-np-headings'], 'on');
assert.equal(enabled.attributes['data-np-header-tabs'], 'on');
assert.equal(enabled.attributes['data-np-bubbles'], 'on');
for (const removed of ['data-np-markdown', 'data-np-selected-state', 'data-np-selection', 'data-np-focus-ring', 'data-np-inline-code', 'data-np-inline-stroke', 'data-np-inline-tint']) {
  assert.equal(removed in enabled.attributes, false, `${removed} is no longer projected`);
  assert.equal(ENABLED_ATTRIBUTES.includes(removed), false);
}
assert.equal(Object.keys(enabled.attributes).length, ENABLED_ATTRIBUTES.length);
assert.equal(Object.values(enabled.attributes).filter((value) => value === 'on').length, ENABLED_ATTRIBUTES.length);
const markdownOff = projectSettings({ markdown: false });
assert.equal(markdownOff.attributes[ROOT_ATTRIBUTE], null);
assert.equal(markdownOff.attributes['data-np-headings'], null);
assert.equal(markdownOff.attributes['data-np-header-tabs'], 'on');
assert.equal(markdownOff.attributes['data-np-settings-nav'], null);
assert.equal(projectSettings({ markdown: false, headerTabs: false }).attributes['data-np-header-tabs'], null);

const withoutHeadings = projectSettings({ headings: false });
assert.equal(withoutHeadings.attributes['data-np-headings'], null);
assert.equal(withoutHeadings.attributes['data-np-tables'], 'on');
assert.equal(withoutHeadings.attributes['data-native-plus'], 'on');

const withoutHeaderTabs = projectSettings({ headerTabs: false });
assert.equal(withoutHeaderTabs.attributes['data-np-header-tabs'], null);
assert.equal(withoutHeaderTabs.attributes['data-np-headings'], 'on');

const withoutBubbles = projectSettings({ bubbles: false });
assert.equal(withoutBubbles.attributes['data-np-bubbles'], null);
assert.equal(withoutBubbles.attributes['data-np-question-reply'], 'on');
assert.equal(projectSettings({ questionReply: false }).attributes['data-np-question-reply'], null);
assert.equal(projectSettings({ processActivity: false }).attributes['data-np-process-activity'], null);
assert.equal(projectSettings({ cards: false }).attributes['data-np-cards'], null);
assert.equal(projectSettings({ settingsNav: false }).attributes['data-np-settings-nav'], null);
assert.equal(projectSettings({ typography: false }).attributes['data-np-typography'], null);
assert.equal(projectSettings({ typography: false }).attributes['data-np-headings'], 'on');

const dom = new JSDOM('<!doctype html><html><body></body></html>');
const root = dom.window.document.documentElement;
applyProjection(root, enabled);
assert.equal(root.getAttribute('data-native-plus'), 'on');
assert.equal(root.getAttribute('data-np-headings'), 'on');
clearProjection(root);
assert.equal(root.hasAttribute('data-native-plus'), false);
assert.equal(root.hasAttribute('data-np-headings'), false);

let value = { markdown: true };
const listeners = new Set();
const form = {
  getSnapshot: () => ({ status: 'ready', value }),
  subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn); },
};
const dispose = bindProjection(root, form);
assert.equal(root.getAttribute('data-native-plus'), 'on');
assert.equal(root.getAttribute('data-np-headings'), 'on');
value = { markdown: true, headings: false, headerTabs: false };
for (const fn of listeners) fn();
assert.equal(root.hasAttribute('data-np-headings'), false, 'a sub-switch removes only its own attribute');
assert.equal(root.getAttribute('data-np-tables'), 'on');
assert.equal(root.hasAttribute('data-np-header-tabs'), false);
value = { markdown: false, headings: true, headerTabs: true };
for (const fn of listeners) fn();
assert.equal(root.hasAttribute('data-native-plus'), false);
assert.equal(root.hasAttribute('data-np-headings'), false);
assert.equal(root.getAttribute('data-np-header-tabs'), 'on');
value = { markdown: true };
for (const fn of listeners) fn();
assert.equal(root.getAttribute('data-native-plus'), 'on');
assert.equal(root.getAttribute('data-np-headings'), 'on');
assert.equal(root.getAttribute('data-np-header-tabs'), 'on');
dispose();
assert.equal(root.hasAttribute('data-native-plus'), false);
assert.equal(listeners.size, 0);
console.log('test-projection: PASS');
