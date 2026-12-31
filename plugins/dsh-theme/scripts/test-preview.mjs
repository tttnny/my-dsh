import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import { watchSidebarPreview } from '../src/client/sidebar/preview.ts';

const dom = new JSDOM(`<!doctype html><html><body>
  <div id="frame" data-sidebar-collapsed>
    <div id="column"><button id="toggle" data-sidebar-toggle type="button">toggle</button></div>
    <div data-shell-overlay></div>
  </div>
  <div id="outside"></div>
</body></html>`, { pretendToBeVisual: true });
const { window } = dom;
const { document } = window;

const rect = (left, top, width, height) => ({
  left, top, width, height, right: left + width, bottom: top + height, x: left, y: top,
  toJSON() { return this; },
});

const frame = document.getElementById('frame');
const column = document.getElementById('column');
const toggle = document.getElementById('toggle');
frame.getBoundingClientRect = () => rect(0, 0, 1024, 800);
column.getBoundingClientRect = () => rect(0, 0, 56, 800);
toggle.getBoundingClientRect = () => rect(10, 18, 36, 36);

let hovered = true;
const nativeMatches = toggle.matches.bind(toggle);
toggle.matches = selector => (selector === ':hover' ? hovered : nativeMatches(selector));

Object.defineProperty(window, 'matchMedia', {
  configurable: true,
  value: query => ({
    matches: query === '(any-hover: hover)',
    media: query,
    onchange: null,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent() { return false; },
  }),
});
window.ResizeObserver = class ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
};
window.PointerEvent = class PointerEvent extends window.MouseEvent {
  constructor(type, init = {}) {
    super(type, init);
    this.pointerType = init.pointerType ?? 'mouse';
    this.isPrimary = init.isPrimary ?? true;
  }
};

const label = { getSnapshot: () => '固定左侧边栏', subscribe: () => () => {} };
const hint = { show() {}, hide() {}, setText() {} };
const dispose = watchSidebarPreview(document, () => {}, label, hint, () => {}, () => {}, () => true);

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
const pointer = (target, type, x, y) => target.dispatchEvent(new window.PointerEvent(type, {
  bubbles: true, clientX: x, clientY: y, buttons: 0, pointerType: 'mouse',
}));
const previewOpen = () => frame.hasAttribute('data-sbp-preview');

pointer(toggle, 'pointerover', 28, 36);
pointer(toggle, 'pointermove', 28, 36);
await delay(200);
assert.equal(previewOpen(), true, 'hover opens the sidebar preview');
assert.ok(document.querySelector('[data-sbp-pin]'), 'preview inserts the pin control');

pointer(toggle, 'pointermove', 28, 36);
document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
assert.equal(previewOpen(), false, 'Escape closes the preview');

pointer(column, 'pointermove', 28, 36);
pointer(toggle, 'pointerover', 28, 36);
await delay(200);
assert.equal(previewOpen(), false, 'Escape suppresses hover reopen while the pointer stays on the opener');

pointer(document.getElementById('outside'), 'pointermove', 600, 400);
pointer(toggle, 'pointerover', 28, 36);
pointer(toggle, 'pointermove', 28, 36);
await delay(200);
assert.equal(previewOpen(), true, 'hover opens again after the pointer leaves the opener');

dispose();
assert.equal(previewOpen(), false, 'dispose clears the preview');
assert.equal(document.querySelector('[data-sbp-pin]'), null, 'dispose removes the pin control');
assert.equal(document.querySelector('[data-sbp-drag-guard]'), null, 'dispose removes the drag guard');
window.close();
console.log('test-preview: PASS');
