import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as entry from '../index.js';

const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

test('exports the host entry and declares the browser bundle', () => {
  assert.equal(entry.name, 'creator-run-code');
  assert.equal(typeof entry.apply, 'function');
  assert.equal(manifest.dsh.bundle.patch, './cordis.patch.yml');
  assert.equal(manifest.dsh.client.platform, 'web');
  assert.equal(manifest.exports['./client'], './client.js');
  assert.equal(manifest.files.includes('client.js'), true);
  assert.equal(manifest.files.includes('build.mjs'), false);
  assert.equal(manifest.files.some((file) => file.startsWith('scripts')), false);
  assert.match(readFileSync(new URL('../README.md', import.meta.url), 'utf8'), /只在源码仓库的插件目录中可用/);
});
