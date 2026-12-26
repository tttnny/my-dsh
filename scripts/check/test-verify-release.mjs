import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { test } from 'node:test';

import { fetchVerifiedArchive, prepareRelease, selectReleasedPackages } from '../../tools/verify-release.mjs';
import { bundleLoadErrors } from '../../tools/lib/host-start.mjs';

delete process.env.GITHUB_STEP_SUMMARY;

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

test('environment preparation overlaps downloads and preserves receipt order', async () => {
  const started = [];
  const gate = Promise.withResolvers();
  const work = prepareRelease(['first', 'second'], async () => {
    started.push('kernel');
    await gate.promise;
  }, async (name) => {
    started.push(name);
    if (name === 'first') await gate.promise;
    return name;
  });
  assert.deepEqual(started, ['kernel', 'first', 'second']);
  gate.resolve();
  assert.deepEqual(await work, ['first', 'second']);
});

test('preparation waits for all writers and reports both failures before cleanup', async () => {
  const gate = Promise.withResolvers();
  let finished = false;
  const work = prepareRelease([entry], async () => { throw new Error('kernel failed'); }, async () => {
    await gate.promise;
    throw new Error('download failed');
  }).finally(() => { finished = true; });
  const check = assert.rejects(work, /kernel failed\ndownload failed/u);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(finished, false);
  gate.resolve();
  await check;
});

test('delayed version and tag visibility are recorded once even when the archive needs retrying', async (t) => {
  const { url } = await registry(t, { tagDelayed: true, tarballDelayed: true });
  const milestones = [];
  await fetchVerifiedArchive(url, entry, { ...retry, onVisible: (label) => milestones.push(label) });
  assert.deepEqual(milestones, ['版本首次可见', '版本和标签首次匹配']);
});

test('bundleLoadErrors captures disabling, skipping and startup failure diagnostics', () => {
  const log = [
    'dsh web: http://127.0.0.1:3088/?token=secret',
    'dsh: disabling profile plugin "row-x": incompatible with dsh 0.4.0-rc.1',
    'dsh: skipping profile bundle "foo": Plugin foo is incompatible',
    'dsh: startup failed: 1 required plugin did not activate',
    'some normal info line',
  ].join('\n');
  const hits = bundleLoadErrors(log);
  assert.equal(hits.length, 3);
  assert.ok(hits.some((l) => l.includes('disabling profile plugin')));
  assert.ok(hits.some((l) => l.includes('skipping profile bundle "foo"')));
  assert.ok(hits.some((l) => l.includes('startup failed')));

  const relaxed = bundleLoadErrors(log + '\ndsh: skipping profile bundle "@lynn123411/my-pkg": bad\n', { includeSkippedBundles: false });
  assert.ok(relaxed.some((l) => l.includes('disabling profile plugin')));
  assert.ok(!relaxed.some((l) => l.includes('"foo"')));
  assert.ok(relaxed.some((l) => l.includes('"@lynn123411/my-pkg"')));
});

test('selectReleasedPackages accepts caret engines.dsh and validates missing range clearly', (t) => {
  const tmp = resolve(import.meta.dirname, '../../tmp');
  mkdirSync(tmp, { recursive: true });
  const fixtureRoot = mkdtempSync(join(tmp, 'verify-select-'));
  t.after(() => rmSync(fixtureRoot, { recursive: true, force: true }));
  const pkgDir = join(fixtureRoot, 'plugins', 'dsh-fixture');
  mkdirSync(pkgDir, { recursive: true });
  const basePkg = {
    name: '@fixture/plugin', version: '1.2.3', dsh: { bundle: { patch: './cordis.patch.yml' } },
  };
  writeFileSync(join(pkgDir, 'package.json'), JSON.stringify({ ...basePkg, engines: { dsh: '^0.4.0-rc.1' } }));
  const receipt = [{ name: '@fixture/plugin', version: '1.2.3', tag: 'preview', sha256: entry.sha256 }];

  const caretPlan = selectReleasedPackages(fixtureRoot, receipt);
  assert.equal(caretPlan.length, 1);
  assert.equal(caretPlan[0].dshVersion, '0.4.0-rc.1');

  writeFileSync(join(pkgDir, 'package.json'), JSON.stringify({ ...basePkg, engines: { dsh: '>=0.4.0-rc.1' } }));
  assert.equal(selectReleasedPackages(fixtureRoot, receipt)[0].dshVersion, '0.4.0-rc.1');

  writeFileSync(join(pkgDir, 'package.json'), JSON.stringify(basePkg));
  assert.throws(() => selectReleasedPackages(fixtureRoot, receipt), /--dsh/);
  assert.equal(selectReleasedPackages(fixtureRoot, receipt, { dsh: '0.4.0-rc.1' }).length, 1);
});

function runUpload(t, fail = '') {
  const tmp = resolve(import.meta.dirname, '../../tmp');
  mkdirSync(tmp, { recursive: true });
  const dir = mkdtempSync(join(tmp, 'test-publish-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const archives = ['first', 'second', 'third'].map((name) => {
    const filename = name + '.tgz';
    writeFileSync(join(dir, filename), archive);
    return { name, version: entry.version, filename, sha256: entry.sha256 };
  });
  writeFileSync(join(dir, 'archives.json'), JSON.stringify(archives));
  const output = join(dir, 'output');
  const summary = join(dir, 'summary');
  writeFileSync(join(dir, 'npm'), [
    '#!/bin/sh',
    'echo "$1 ${2##*/}" >> "$LOG"',
    'test "${2##*/}" != "$FAIL"',
  ].join('\n'), { mode: 0o755 });
  const log = join(dir, 'calls');
  const result = spawnSync(process.execPath, [resolve(import.meta.dirname, '../../tools/release-packages.mjs'), 'publish', dir], {
    env: { PATH: dir, LOG: log, FAIL: fail, NODE_AUTH_TOKEN: 'fixture', DIST_TAG: entry.tag, GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary },
    encoding: 'utf8',
  });
  assert.deepEqual(readFileSync(log, 'utf8').trim().split('\n'),
    archives.slice(0, fail ? 2 : 3).map(({ filename }) => `publish ${filename}`));
  return { result, dir, output, summary };
}

test('successful upload finishes without extra npm calls', (t) => {
  const { result, summary } = runUpload(t);
  assert.equal(result.status, 0, result.stderr);
  assert.match(readFileSync(summary, 'utf8'), /上传完成/u);
});

test('a partial npm failure passes only confirmed uploads to the background workflow', (t) => {
  const { result, dir, output, summary } = runUpload(t, 'second.tgz');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /second@1.2.3 发布失败/u);
  assert.equal(readFileSync(output, 'utf8'), 'published=true\n');
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'published.json'), 'utf8')), [{ ...entry, name: 'first' }]);
  const report = readFileSync(summary, 'utf8');
  assert.match(report, /npm publish first@1.2.3 · \d+ ms/u);
  assert.match(report, /未尝试 · third/u);
  assert.doesNotMatch(report, /上传完成/u);
});
