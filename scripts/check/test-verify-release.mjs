import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';

import { fetchVerifiedArchive } from '../../tools/verify-release.mjs';

const archive = Buffer.from('fixture archive');
const entry = {
  name: '@fixture/plugin', version: '1.2.3', tag: 'preview',
  sha256: createHash('sha256').update(archive).digest('hex'),
};
const integrity = 'sha512-' + createHash('sha512').update(archive).digest('base64');
const retry = { retryMs: 1, waitMs: 1_500 };

async function registry(t, { tagDelayed = false, tarballDelayed = false, npmIntegrity = integrity } = {}) {
  let packumentReads = 0;
  let tarballReads = 0;
  let url;
  const server = createServer((request, response) => {
    if (decodeURIComponent(request.url) === '/@fixture/plugin') {
      packumentReads += 1;
      if (tagDelayed && packumentReads === 1) {
        response.writeHead(404).end();
        return;
      }
      response.end(JSON.stringify({
        'dist-tags': { preview: tagDelayed && packumentReads === 2 ? '1.2.2' : entry.version },
        versions: { [entry.version]: { dist: { tarball: `${url}/archive.tgz`, integrity: npmIntegrity } } },
      }));
      return;
    }
    assert.equal(request.url, '/archive.tgz');
    tarballReads += 1;
    if (tarballDelayed && tarballReads === 1) response.writeHead(404).end();
    else response.end(archive);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  url = `http://127.0.0.1:${server.address().port}`;
  t.after(() => new Promise((done) => server.close(done)));
  return { url, reads: () => [packumentReads, tarballReads] };
}

test('release verification waits for the published tag and downloadable archive', async (t) => {
  const { url, reads } = await registry(t, { tagDelayed: true, tarballDelayed: true });
  assert.deepEqual(await fetchVerifiedArchive(url, entry, retry), archive);
  assert.deepEqual(reads(), [4, 2]);
});

test('release verification rejects a tarball whose CI hash differs', async (t) => {
  const { url, reads } = await registry(t);
  await assert.rejects(fetchVerifiedArchive(url, { ...entry, sha256: '0'.repeat(64) }, retry), /完整性/u);
  assert.deepEqual(reads(), [1, 1]);
});

test('release verification rejects a tarball whose npm integrity differs', async (t) => {
  const { url, reads } = await registry(t, { npmIntegrity: 'sha512-wrong' });
  await assert.rejects(fetchVerifiedArchive(url, entry, retry), /完整性/u);
  assert.deepEqual(reads(), [1, 1]);
});
