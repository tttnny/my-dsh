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
assert.equal(new Config({}).workspaceActivity.get(), undefined);
assert.equal(new Config({ workspaceActivity: true }).workspaceActivity.get(), true);
assert.equal(new Config({ workspaceActivity: false }).workspaceActivity.get(), false);
assert.equal(new Config({}).hoverPreview.get(), undefined);
assert.equal(new Config({ hoverPreview: false }).hoverPreview.get(), false);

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
      const config = change(entry.options.config ?? {});
      edits.push(entry.id);
      await entry.update({ config });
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
  assert.deepEqual(edits, [name], 'the legacy opt-out is migrated once into sidebar-plus');
  assert.equal(entry.options.config.workspaceActivity, false);

  await entry.update({ config: { workspaceActivity: true } });
  ctx.emit('app-boot/config-reload');
  assert.deepEqual(edits, [name], 'a current explicit preference wins over the legacy opt-out');
  assert.equal(entry.options.config.workspaceActivity, true);

  await loader.root.update([]);
  assert.equal(presentations.size, 0, 'the settings presentation is disposed with the bundle');
} finally {
  await loaderFiber.dispose();
}

console.log('sidebar-plus: Host bundle composition, load and configuration passed');
