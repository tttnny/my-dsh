import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as entry from '../index.js';

const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

test('ships only the host half and leaves Computer Use to DSH', () => {
  assert.equal(entry.name, 'creator-run-code');
  assert.equal(typeof entry.apply, 'function');
  assert.equal(entry.inject, undefined);
  assert.equal(manifest.dsh.client, undefined);
  assert.equal(manifest.exports['./client'], undefined);
  assert.equal(manifest.files.includes('client.js'), false);
});
