import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Context } from '@deepseek-ai/cordis';
import { applyEntryPatches, parseEntryYaml } from '@deepseek-ai/cordis-plugin-include';
import { Loader } from '@deepseek-ai/cordis-plugin-loader';
import { Config, inject, name } from '../lib/index.js';

const packageDir = new URL('../', import.meta.url);
const pkg = JSON.parse(readFileSync(new URL('package.json', packageDir), 'utf8'));
const patch = readFileSync(new URL(pkg.dsh.bundle.patch, packageDir), 'utf8');
const rootPatch = [{ insert: [{ id: name, name: pkg.name }] }];
function assertRootPatch(source) {
  const parsed = parseEntryYaml(source);
  assert.deepEqual(parsed, rootPatch, 'sidebar-plus must have one unconditional root Loader entry');
  return parsed;
}

const patches = assertRootPatch(patch);
const base = parseEntryYaml(`
- id: fixtures
  name: cordis:group
  group: true
  config:
    - id: guarded
      name: test-plugin
      disabled: !!js 'false'
`);
assert.deepEqual(applyEntryPatches(base, patches).data, [
  { id: 'fixtures', name: 'cordis:group', group: true, config: [
    { id: 'guarded', name: 'test-plugin', disabled: { __jsExpr: 'false' } },
  ] },
  { id: name, name: pkg.name },
]);
assert.throws(() => assertRootPatch(`
- id: fixtures
  insert:
    - id: ${name}
      name: '${pkg.name}'
      disabled: !!js 'true'
`), /one unconditional root Loader entry/);

assert.deepEqual(inject, ['settings']);
const empty = new Config({});
assert.equal(empty.workspaceActivity.get(), undefined);
assert.equal(new Config({ workspaceActivity: true }).workspaceActivity.get(), true);
assert.equal(new Config({ workspaceActivity: false }).workspaceActivity.get(), false);
assert.equal(new Config({}).hoverPreview.get(), undefined);
assert.equal(new Config({ hoverPreview: false }).hoverPreview.get(), false);
assert.equal(empty.rememberCollapsed.get(), true, 'collapse memory defaults on');
assert.equal(new Config({ rememberCollapsed: false }).rememberCollapsed.get(), false);
assert.equal(empty.hoverOpenDelayMs.get(), 80, 'hover open delay defaults to 80ms');
assert.equal(empty.hoverCloseDelayMs.get(), 220, 'hover close delay defaults to 220ms');
assert.equal(new Config({ hoverOpenDelayMs: 0 }).hoverOpenDelayMs.get(), 0, '0ms is a valid hover delay');
assert.equal(new Config({ hoverOpenDelayMs: 1000 }).hoverOpenDelayMs.get(), 1000, '1000ms is a valid hover delay');
assert.equal(new Config({ hoverCloseDelayMs: 0 }).hoverCloseDelayMs.get(), 0);
assert.equal(new Config({ hoverCloseDelayMs: 1000 }).hoverCloseDelayMs.get(), 1000);
assert.throws(() => new Config({ hoverOpenDelayMs: -1 }), /hoverOpenDelayMs|min|greater|range/i);
assert.throws(() => new Config({ hoverOpenDelayMs: 1001 }), /hoverOpenDelayMs|max|less|range/i);
assert.throws(() => new Config({ hoverCloseDelayMs: 1.5 }), /hoverCloseDelayMs|step|multiple|integer/i);

const ctx = new Context();
const presentations = new Map();
ctx.provide('settings', {
  configure(presentation, owner) {
    presentations.set(owner, presentation);
    return () => presentations.delete(owner);
  },
});
const loaderFiber = ctx.plugin(Loader, { baseUrl: packageDir.href });
try {
  await loaderFiber;
  const loader = ctx.loader;
  const edits = [];

  ctx.provide('configEditor', {
    entries: () => [...loader.entries()],
    async edit(entry, change) {
      edits.push(entry.id);
      await entry.update({ config: change(entry.options.config ?? {}) });
    },
  });
  const legacy = parseEntryYaml(`
- id: dsh-native-plus
  name: '@lynn123411/dsh-native-plus'
  disabled: !!js 'true'
  config: { workspaceActivity: false }
`);
  const composed = applyEntryPatches(legacy, patches).data;
  await loader.root.update(composed);
  await loader.await();

  const entry = loader.resolve(name);
  assert.deepEqual([...presentations].map(([owner, presentation]) => [owner.entry?.id, presentation]), [
    [name, { auto: false }],
  ]);
  assert.equal(loader.resolve('dsh-native-plus').disabled, true);
  assert.equal(loader.resolve('dsh-native-plus').fiber, undefined);
  assert.deepEqual(edits, [], 'sidebar-plus no longer migrates or edits the legacy workspaceActivity key');
  assert.equal(entry.options.config?.workspaceActivity, undefined);

  await entry.update({ config: { workspaceActivity: true, hoverPreview: false, hoverOpenDelayMs: 120 } });
  ctx.emit('app-boot/config-reload');
  await Promise.resolve();
  assert.deepEqual(edits, [], 'config reload does not resurrect legacy migration');
  assert.deepEqual(entry.options.config, { workspaceActivity: true, hoverPreview: false, hoverOpenDelayMs: 120 });

  await loader.root.update([]);
  assert.equal(presentations.size, 0, 'the settings presentation is disposed with the bundle');
} finally {
  await loaderFiber.dispose();
}

console.log('sidebar-plus: Host bundle composition, load and configuration passed');
