import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
const pkgName = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).name;

let exported;
const loaded = [];
globalThis.window = {
  __ModuleLoader__: {
    load({ id, factory }) {
      loaded.push(id);
      exported = factory((spec) => {
        throw new Error(`unexpected require: ${spec}`);
      });
    },
  },
};

const styles = [];
const rootAttributes = new Set();
globalThis.document = {
  documentElement: {
    setAttribute(name) {
      rootAttributes.add(name);
    },
    removeAttribute(name) {
      rootAttributes.delete(name);
    },
  },
  head: {
    append(element) {
      styles.push(element);
    },
  },
  createElement() {
    return {
      id: '',
      dataset: {},
      textContent: '',
      remove() {
        const index = styles.indexOf(this);
        if (index !== -1) styles.splice(index, 1);
      },
    };
  },
};

await import(`${pathToFileURL(join(root, 'lib/client.js')).href}?smoke=${Date.now()}`);

assert.equal(loaded[0], pkgName);
assert.equal(exported.name, pkgName);
assert.deepEqual(exported.inject, []);
assert.equal(rootAttributes.size, 0);

const cleanups = [];
const ctx = new Proxy({
  effect(callback) {
    cleanups.push(callback());
    return () => {};
  },
}, {
  get(target, property) {
    if (typeof property === 'symbol' || property === 'then') return undefined;
    if (property in target) return target[property];
    throw new Error(`cannot get property "${String(property)}" without inject`);
  },
});

assert.throws(() => ctx.slots, /cannot get property "slots" without inject/);

exported.apply(ctx);

assert.equal(styles.length, 1);
assert.ok(rootAttributes.has('data-dsh-claude-fonts'));

const css = styles[0].textContent;
assert.equal((css.match(/@font-face/g) ?? []).length, 8);
const files = {
  'AnthropicSerifWebText.ttf': 'truetype',
  'AnthropicSansWebText.ttf': 'truetype',
  'AnthropicMonoWeb.ttf': 'truetype',
  'NotoSerifSC-Medium.woff2': 'woff2',
  'NotoSerifSC-Bold.woff2': 'woff2',
  'NotoSansSC-Regular.woff2': 'woff2',
  'NotoSansSC-Medium.woff2': 'woff2',
  'NotoSansSC-Bold.woff2': 'woff2',
};
for (const [file, format] of Object.entries(files)) {
  assert.ok(css.includes(`url('dsh-claude-fonts/fonts/${file}') format('${format}')`), file);
}
assert.equal((css.match(/unicode-range:/g) ?? []).length, 5);
assert.equal((css.match(/font-weight: 400 500;/g) ?? []).length, 1);
assert.equal((css.match(/font-weight: 500;/g) ?? []).length, 1);
assert.equal((css.match(/font-weight: 600 900;/g) ?? []).length, 2);
assert.ok(css.includes("font-family: 'Noto Serif SC'"));
assert.ok(css.includes("font-family: 'Noto Sans SC'"));
assert.ok(css.includes('--dsw-font-family: var(--dsh-claude-font-ui)'));
assert.ok(css.includes('--ds-font-family-code: var(--dsh-claude-font-code)'));
assert.ok(css.includes('--dsw-font-mono: var(--dsh-claude-font-code)'));
assert.ok(css.includes('--dsh-font-mono: var(--dsh-claude-font-code)'));
assert.ok(css.includes('html[data-dsh-claude-fonts] body :is(h1, h2, h3, h4)'));
assert.ok(css.includes("html[data-dsh-claude-fonts] body [data-chat-flow-kind]:not([data-chat-flow-kind='assistant-step']) :is(h1, h2, h3, h4)"));
assert.ok(css.includes("[class*='_navTitle']"));
assert.ok(css.includes("[class*='_titleCluster'] [class*='_crumbCurrent']"));
assert.ok(css.includes("[data-chat-flow-kind='assistant-step'] [class*='_markdown']"));
assert.ok(css.includes("[data-phase='hero'] [class*='_titleGroup']"));
assert.ok(css.includes('table, th, td'));
assert.ok(!css.includes('-webkit-text-stroke'));
assert.ok(css.includes('html[data-dsh-claude-fonts] body :is(input, textarea, select, [contenteditable])'));
assert.ok(css.includes('[data-queue-dock]'));
assert.match(css, /\[data-chat-flow-kind='assistant-step'\] \[class\*='_markdown'\] \{[^}]*font-family: var\(--dsh-claude-font-prose\)/);

cleanups[0]();
assert.equal(styles.length, 0);
assert.equal(rootAttributes.size, 0);
console.log('smoke-client: PASS');
