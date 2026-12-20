import assert from 'node:assert/strict';
import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { currentKernel, readJson } from '../../tools/lib/repo.mjs';
import { findPresetPatchConfig, presetPlugin } from '../../tools/lib/preset-yaml.mjs';

const manifest = readJson(join(import.meta.dirname, 'package.json'));
export const CARRIER_ROW_ID = 'creator-run-code-bundle';
export const CARRIER_CONFIG = { carrier: true };
export const BASELINE_NAME = '@deepseek-ai/dsh-web-app';

const CREATOR_ROW_ALLOWLIST = [
  'persona',
  'tool-skill',
  'tool-plugin-market',
  'tool-cordis',
  'delegation/workflow-ptc',
  'delegation/tool-workflow',
].sort();

function changedRowIds(source, target) {
  const targetById = new Map(target.map(item => [item.id, item]));
  const changed = [];
  for (const item of source) {
    const peer = targetById.get(item.id);
    if (peer === undefined) {
      changed.push(item.id);
      continue;
    }
    if (item.group === true && peer.group === true) {
      for (const id of changedRowIds(item.config ?? [], peer.config ?? [])) {
        changed.push(`${item.id}/${id}`);
      }
      continue;
    }
    if (!isDeepStrictEqual(item, peer)) changed.push(item.id);
  }
  return changed.sort();
}

function assertAdoptedCreatorRows(creator, ptc) {
  const changed = changedRowIds(creator.plugins, ptc.plugins);
  for (const id of changed) {
    if (!CREATOR_ROW_ALLOWLIST.includes(id)) assert.fail(`unadopted creator row: ${id}`);
  }
  const missing = CREATOR_ROW_ALLOWLIST.filter(id => !changed.includes(id));
  if (missing.length > 0) assert.fail(`creator row missing from the adoption allowlist: ${missing.join(', ')}`);
}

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
  assertAdoptedCreatorRows(creator, ptc);
  plugins.push(structuredClone(row(creator.plugins, 'tool-cordis')),
    { id: 'creator-run-code', name: manifest.name });
  return [{ id: 'preset-cordis', name: presetPlugin, config: { ...creator, plugins } }];
}

export function bundlePatch(ptc, creator) {
  return [
    { insert: [{ id: CARRIER_ROW_ID, name: manifest.name, config: { ...CARRIER_CONFIG } }] },
    ...creatorPatch(ptc, creator),
  ];
}

export const BASELINE_FILE = 'preset-baseline.json';

export function baselineDocument(version) {
  return `${JSON.stringify({ package: BASELINE_NAME, version }, null, 2)}\n`;
}

export function assertBaselineDocument(text, version) {
  const record = JSON.parse(text);
  assert.equal(record.package, BASELINE_NAME);
  assert.equal(record.version, version, `baseline mismatch: expected ${version}, got ${record.version}. Rebuild with DSH ${version} and review the diff.`);
}

export function kernelAnchor() {
  const install = process.env.DSH_INSTALL_DIR ?? join(currentKernel().dir, 'node_modules/@deepseek-ai/dsh');
  return realpathSync(join(install, 'package.json'));
}

async function buildPreset({ check, expectedVersion }) {
  const anchor = kernelAnchor();
  const require = createRequire(anchor);
  const web = require.resolve('@deepseek-ai/dsh-web-app/package.json');
  const { version } = readJson(web);
  assert.equal(version, readJson(anchor).version, 'DSH and web-app versions differ');
  if (expectedVersion !== undefined) {
    assert.equal(version, expectedVersion, `Kernel is DSH ${version}, expected ${expectedVersion}`);
  }
  const { parseEntryYaml, stringifyEntryYaml, applyEntryPatches } = await import(
    pathToFileURL(require.resolve('@deepseek-ai/cordis-plugin-include')).href);
  const upstream = ['ptc', 'cordis'].flatMap(id => parseEntryYaml(
    readFileSync(join(dirname(web), 'presets', `${id}.patch.yml`), 'utf8')));
  const patches = bundlePatch(findPresetPatchConfig(upstream, 'ptc'), findPresetPatchConfig(upstream, 'cordis'));
  const text = stringifyEntryYaml(patches, { lineWidth: -1 });
  const fail = message => assert.fail(message);
  const { data: original } = applyEntryPatches([], upstream, fail);
  const { data: merged } = applyEntryPatches(original, parseEntryYaml(text), fail);
  assert.deepEqual(row(merged, 'preset-ptc'), row(original, 'preset-ptc'));
  const presetPatch = patches.find(item => item.id === 'preset-cordis');
  assert.deepEqual(row(merged, 'preset-cordis').config, presetPatch.config);
  const carrier = row(merged, CARRIER_ROW_ID);
  assert.equal(carrier.name, manifest.name);
  assert.deepEqual(carrier.config, CARRIER_CONFIG);
  const path = join(import.meta.dirname, 'cordis.patch.yml');
  const baselinePath = join(import.meta.dirname, BASELINE_FILE);
  if (check) {
    const existing = readFileSync(path, 'utf8');
    assertBaselineDocument(readFileSync(baselinePath, 'utf8'), version);
    assert.ok(existing === text, 'Preset is stale. Run pnpm build and review the diff.');
  } else {
    writeFileSync(path, text);
    writeFileSync(baselinePath, baselineDocument(version));
  }
  console.log(`Verified DSH ${version}: preset-ptc unchanged, preset-cordis uses native PTC, baseline marked`);
}

function optionValue(flag) {
  const index = process.argv.indexOf(flag);
  if (index === -1) return undefined;
  const value = process.argv[index + 1];
  assert.ok(value !== undefined && !value.startsWith('--'), `${flag} requires a version`);
  return value;
}

async function main() {
  const check = process.argv.includes('--check');
  const expectedVersion = optionValue('--dsh-version');
  await buildPreset({ check, expectedVersion });
}

if (import.meta.main) await main();
