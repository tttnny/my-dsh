import assert from 'node:assert/strict';
import test from 'node:test';
import { creatorPatch } from '../build.mjs';

function fixture() {
  const preset = id => ({
    id, order: id === 'ptc' ? 3 : 5,
    plugins: [
      ...['persona', 'tool-skill', 'tool-plugin-market'].map(key => ({ id: key, name: key, config: { source: id } })),
      { id: 'delegation', group: true, config: [
        { id: 'subagent', name: 'subagent', source: id },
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
