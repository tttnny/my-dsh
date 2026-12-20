import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { applyEntryPatches, parseEntryYaml } from '@deepseek-ai/cordis-plugin-include';

import * as plugin from '../lib/index.js';

const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
const pkgName = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).name;

assert.equal(plugin.name, 'dsh-cot-translation');
assert.deepEqual(plugin.inject, []);
assert.equal(typeof plugin.Config, 'function');
const configDefaults = plugin.Config({});
assert.deepEqual(Object.keys(configDefaults), ['thirdPartyTranslation']);
assert.equal(typeof configDefaults.thirdPartyTranslation.get, 'function', 'thirdPartyTranslation is a volatile field');
assert.equal(configDefaults.thirdPartyTranslation.get(), true);

const patch = readFileSync(join(root, 'cordis.patch.yml'), 'utf8');
const parsed = parseEntryYaml(patch);
const expectedEntries = [
  { id: plugin.name, name: pkgName },
  { id: 'native-plus-translator', name: `${pkgName}/translator` },
  { id: 'native-plus-cot-translation', name: `${pkgName}/cot-translation` },
];
assert.deepEqual(parsed, [{ insert: expectedEntries }]);
const base = parseEntryYaml('- id: fixture\n  name: test-plugin\n');
assert.deepEqual(applyEntryPatches(base, parsed).data, [
  { id: 'fixture', name: 'test-plugin' },
  ...expectedEntries,
]);

let provided = 0;
let aborted = 0;
let listener;
const cleanups = [];
const configured = [];
const ctx = {
  fiber: { id: 'dsh-cot-translation-fiber' },
  inject(names, callback) {
    assert.deepEqual(names, ['settings']);
    return callback({
      settings: { configure(presentation, owner) { configured.push({ presentation, owner }); return () => {}; } },
      effect(callbackEffect, label) { assert.equal(typeof label, 'string'); cleanups.push(callbackEffect()); },
    });
  },
  effect(callbackEffect, label) { assert.equal(typeof label, 'string'); cleanups.push(callbackEffect()); return () => {}; },
  on(event, cb) { assert.equal(event, 'loader/volatile-update'); listener = cb; return () => {}; },
  provide(service, signal) {
    assert.equal(service, 'nativePlusTranslation');
    assert.ok(signal instanceof AbortSignal);
    provided += 1;
    signal.addEventListener('abort', () => { aborted += 1; });
    return () => {};
  },
};
plugin.apply(ctx, { thirdPartyTranslation: { get: () => true } });
assert.equal(configured.length, 1);
assert.deepEqual(configured[0].presentation, { auto: false });
assert.equal(provided, 1);
listener?.();
assert.equal(provided, 1, 'repeated volatile updates do not provide twice');
for (const cleanup of cleanups) cleanup?.();
assert.equal(aborted, 1, 'cleanup aborts the provided gate service');

console.log('smoke-host: PASS');
