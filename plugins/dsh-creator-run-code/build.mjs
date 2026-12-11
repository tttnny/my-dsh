import assert from 'node:assert/strict';
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { currentKernel, readJson } from '../../tools/lib/repo.mjs';
import { findPresetPatchConfig, presetPlugin } from '../../tools/lib/preset-yaml.mjs';

const manifest = readJson(join(import.meta.dirname, 'package.json'));

function row(rows, id) {
  const matches = rows.filter(item => item.id === id);
  assert.equal(matches.length, 1, `Expected one ${id} in the upstream preset`);
  return matches[0];
}

export function creatorPatch(ptc, creator) {
  assert.equal(ptc.id, 'ptc');
  assert.equal(creator.id, 'cordis');
  const plugins = structuredClone(ptc.plugins);
  const root = row(plugins, 'tool-registry-ptc');
  assert.equal(root.name, '@deepseek-ai/dsh-tool-registry-ptc');
  assert.ok(!root.disabled);
  function adopt(target, source, id) {
    const previous = row(target, id);
    const replacement = row(source, id);
    assert.equal(previous.name, replacement.name);
    target[target.indexOf(previous)] = structuredClone(replacement);
  }
  for (const id of ['persona', 'tool-skill', 'tool-plugin-market']) {
    adopt(plugins, creator.plugins, id);
  }
  const group = row(plugins, 'delegation').config;
  const source = row(creator.plugins, 'delegation').config;
  for (const id of ['workflow-ptc', 'tool-workflow']) {
    adopt(group, source, id);
    assert.ok(!row(group, id).disabled, `${id} is disabled`);
  }
  assert.ok(!plugins.some(item => item.id === 'tool-cordis' || item.name === manifest.name));
  plugins.push(structuredClone(row(creator.plugins, 'tool-cordis')),
    { id: 'creator-run-code', name: manifest.name });
  return [{ id: 'preset-cordis', name: presetPlugin, config: { ...creator, plugins } }];
}

export function kernelAnchor() {
  const install = process.env.DSH_INSTALL_DIR ?? join(currentKernel().dir, 'node_modules/@deepseek-ai/dsh');
  return realpathSync(join(install, 'package.json'));
}

async function build() {
  const anchor = kernelAnchor();
  const require = createRequire(anchor);
  const web = require.resolve('@deepseek-ai/dsh-web-app/package.json');
  const { version } = readJson(web);
  assert.equal(version, readJson(anchor).version, 'DSH and web-app versions differ');
  const { parseEntryYaml, stringifyEntryYaml, applyEntryPatches } = await import(
    pathToFileURL(require.resolve('@deepseek-ai/cordis-plugin-include')).href);
  const upstream = ['ptc', 'cordis'].flatMap(id => parseEntryYaml(
    readFileSync(join(dirname(web), 'presets', `${id}.patch.yml`), 'utf8')));
  const patch = creatorPatch(findPresetPatchConfig(upstream, 'ptc'), findPresetPatchConfig(upstream, 'cordis'));
  const text = stringifyEntryYaml(patch, { lineWidth: -1 });
  const fail = message => assert.fail(message);
  const { data: original } = applyEntryPatches([], upstream, fail);
  const { data: merged } = applyEntryPatches(original, parseEntryYaml(text), fail);
  assert.deepEqual(row(merged, 'preset-ptc'), row(original, 'preset-ptc'));
  assert.deepEqual(row(merged, 'preset-cordis').config, patch[0].config);
  const path = join(import.meta.dirname, 'cordis.patch.yml');
  if (process.argv.includes('--check')) {
    assert.ok(readFileSync(path, 'utf8') === text, 'Preset is stale. Run pnpm build and review the diff.');
  } else {
    writeFileSync(path, text);
  }
  console.log(`Verified DSH ${version}: preset-ptc unchanged, preset-cordis uses native PTC`);
}

if (import.meta.main) await build();
