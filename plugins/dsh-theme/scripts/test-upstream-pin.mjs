import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  PINNED_UPSTREAM_VERSION, UPSTREAM_SOURCE_HASHES, readUpstreamFingerprint, verifyUpstream,
} from './build-translation.mjs';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const names = [
  '@deepseek-ai/dsh-experimental-translator',
  '@deepseek-ai/dsh-experimental-client-ui-cot-translation',
];
for (const name of names) {
  assert.equal(pkg.devDependencies[name], PINNED_UPSTREAM_VERSION, name + ' 没有精确锁定版本');
}
const fingerprint = readUpstreamFingerprint();
for (const name of names) assert.equal(fingerprint.versions[name], PINNED_UPSTREAM_VERSION);
assert.deepEqual(Object.keys(fingerprint.files).sort(), Object.keys(UPSTREAM_SOURCE_HASHES).sort());
verifyUpstream(fingerprint);

const wrongVersion = { ...fingerprint, versions: { ...fingerprint.versions, [names[0]]: '9.9.9' } };
assert.throws(() => verifyUpstream(wrongVersion), (error) => (
  error.message.includes('upstream version changed') && error.message.includes(names[0])
  && error.message.includes(PINNED_UPSTREAM_VERSION) && error.message.includes('9.9.9')
));
const key = Object.keys(fingerprint.files)[0];
const tampered = { ...fingerprint, files: { ...fingerprint.files, [key]: fingerprint.files[key] + '\n// tampered' } };
assert.throws(() => verifyUpstream(tampered), (error) => (
  error.message.includes('Official translation source changed') && error.message.includes(key)
  && error.message.includes('sha256')
));
const missing = { ...fingerprint, files: { ...fingerprint.files } };
delete missing.files[key];
assert.throws(() => verifyUpstream(missing), /missing from the compatibility patch set/);
const unlisted = { ...fingerprint, files: { ...fingerprint.files, '@deepseek-ai/dsh-experimental-translator/src/new-input.ts': '// newly added upstream input' } };
assert.throws(() => verifyUpstream(unlisted), (error) => (
  error.message.includes('not listed in UPSTREAM_SOURCE_HASHES')
  && error.message.includes('@deepseek-ai/dsh-experimental-translator/src/new-input.ts')
));
console.log('upstream-pin: PASS');
