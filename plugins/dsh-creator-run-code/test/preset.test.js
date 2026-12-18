import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { assertBaselineDocument, baselineDocument, bundlePatch, CARRIER_ROW_ID, creatorPatch } from '../build.mjs';

function fixture() {
  const preset = id => ({
    id, order: id === 'ptc' ? 3 : 5,
    plugins: [
      ...['persona', 'tool-skill', 'tool-plugin-market'].map(key => ({ id: key, name: key, config: { source: id } })),
      { id: 'delegation', group: true, config: [
        { id: 'subagent', name: 'subagent' },
        ...['workflow-ptc', 'tool-workflow'].map(key => ({ id: key, name: key, disabled: id === 'ptc' })),
      ] },
    ],
  });
  const ptc = preset('ptc');
  ptc.plugins.push({ id: 'tool-registry-ptc', name: '@deepseek-ai/dsh-tool-registry-ptc' },
    { id: 'tool-document' }, { id: 'future-ptc-tool' });
  const creator = preset('cordis');
  creator.plugins.push({ id: 'tool-cordis', name: '@deepseek-ai/dsh-tool-cordis' });
  return { ptc, creator };
}

test('only overrides cordis, keeps upstream PTC additions and adopts Creator capabilities', () => {
  const { ptc, creator } = fixture();
  const patches = creatorPatch(ptc, creator);
  assert.deepEqual({ ptc, creator }, fixture());
  assert.deepEqual(patches.map(p => p.id), ['preset-cordis']);
  const { id, order, plugins } = patches[0].config;
  assert.equal(id, 'cordis');
  assert.equal(order, 5);
  assert.deepEqual(plugins.slice(0, 3), creator.plugins.slice(0, 3));
  assert.deepEqual(plugins[3].config, [ptc.plugins[3].config[0], ...creator.plugins[3].config.slice(1)]);
  assert.deepEqual(plugins.slice(4, -2), ptc.plugins.slice(4));
  assert.deepEqual(plugins.at(-2), creator.plugins.at(-1));
  assert.equal(plugins.at(-1).name, '@lynn123411/dsh-creator-run-code');
});

test('rejects upstream changes that would lose or duplicate a required tool', () => {
  const { ptc, creator } = fixture();
  creator.plugins[3].config.pop();
  assert.throws(() => creatorPatch(ptc, creator), /tool-workflow/);
  ptc.plugins.push(ptc.plugins[4]);
  assert.throws(() => creatorPatch(ptc, creator), /tool-registry-ptc/);
});

test('rejects a creator-only row that the adoption allowlist does not cover', () => {
  const { ptc, creator } = fixture();
  creator.plugins.push({ id: 'unexpected-tool', name: '@deepseek-ai/dsh-unexpected' });
  assert.throws(() => creatorPatch(ptc, creator), /unadopted creator row: unexpected-tool/);
  const { ptc: ptc2, creator: creator2 } = fixture();
  creator2.plugins.find(item => item.id === 'delegation').config.push({ id: 'unexpected-delegation-tool', name: 'x' });
  assert.throws(() => creatorPatch(ptc2, creator2), /unadopted creator row: delegation\/unexpected-delegation-tool/);
});

test('bundle patch inserts a root carrier row for the browser manifest and keeps the preset override', () => {
  const { ptc, creator } = fixture();
  const patches = bundlePatch(ptc, creator);
  assert.equal(patches.length, 2);
  assert.deepEqual(patches[0], {
    insert: [{
      id: CARRIER_ROW_ID,
      name: '@lynn123411/dsh-creator-run-code',
      config: { carrier: true },
    }],
  });
  assert.deepEqual(patches[1], creatorPatch(ptc, creator)[0]);
});

test('generated preset carries the web-app baseline document and root carrier row', () => {
  const text = readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8');
  const baseline = readFileSync(new URL('../preset-baseline.json', import.meta.url), 'utf8');
  const record = JSON.parse(baseline);
  assert.equal(record.package, '@deepseek-ai/dsh-web-app');
  assert.equal(baselineDocument(record.version), baseline);
  assert.doesNotThrow(() => assertBaselineDocument(baseline, record.version));
  assert.throws(() => assertBaselineDocument(baseline, '0.3.0-rc.1'), /baseline mismatch/);
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  const checkScript = readFileSync(new URL('../scripts/check.mjs', import.meta.url), 'utf8');
  assert.ok(readme.includes(record.version), 'README.md must name the baseline version');
  assert.ok(checkScript.includes('preset-baseline.json') && checkScript.includes('record.version'), 'check.mjs must read the baseline version');
  assert.ok(text.includes('insert:'));
  assert.ok(text.includes(`id: ${CARRIER_ROW_ID}`));
  assert.ok(text.includes(`name: '@lynn123411/dsh-creator-run-code'`));
});
