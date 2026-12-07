import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
const directory = join(root, 'assets/fonts');

for (const file of ['AnthropicSerifWebText.ttf', 'AnthropicSansWebText.ttf', 'AnthropicMonoWeb.ttf']) {
  const path = join(directory, file);
  const stats = statSync(path);
  assert.ok(stats.size > 50_000, `${file} is too small`);
  const header = readFileSync(path).subarray(0, 4);
  assert.ok(header.equals(Buffer.from([0, 1, 0, 0])), `${file} is not a TrueType font`);
  const name = readFileSync(path).toString('latin1');
  assert.ok(name.includes('Anthropic'), `${file} has no Anthropic name record`);
}

const cjk = join(directory, 'NotoSerifSC-Regular.woff2');
assert.ok(statSync(cjk).size > 1_000_000, 'Noto Serif SC is too small');
assert.equal(readFileSync(cjk).subarray(0, 4).toString('latin1'), 'wOF2');

const cjkSans = join(directory, 'NotoSansSC-Regular.woff2');
assert.ok(statSync(cjkSans).size > 1_000_000, 'Noto Sans SC is too small');
assert.equal(readFileSync(cjkSans).subarray(0, 4).toString('latin1'), 'wOF2');

console.log('test-fonts: PASS');
