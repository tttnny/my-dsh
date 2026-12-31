import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { applyEntryPatches, parseEntryYaml } from '@deepseek-ai/cordis-plugin-include';

import * as plugin from '../lib/index.js';
import { FONT_SPECS } from '../src/shared/fonts.ts';
import { DEFAULT_THEME_CONFIG, ENHANCEMENT_KEYS } from '../src/shared/config.ts';

const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
const pkgName = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).name;
const assets = join(root, 'assets/fonts');

function response() {
  const state = { status: 0, headers: {}, body: undefined, ended: false };
  return {
    state,
    writeHead(status, headers) {
      state.status = status;
      state.headers = headers ?? {};
    },
    end(body) {
      state.ended = true;
      state.body = body;
    },
  };
}



{
  const reads = [];
  let release;
  const gate = new Promise((resolveGate) => { release = resolveGate; });
  const bodies = new Map(FONT_SPECS.map((spec) => [
    join('/virtual-fonts', spec.file),
    Buffer.from(`virtual-font:${spec.file}`),
  ]));
  const service = plugin.createFontService({
    directory: '/virtual-fonts',
    readFile: async (path) => {
      reads.push(path);
      await gate;
      return bodies.get(path);
    },
  });
  assert.equal(reads.length, 0, 'creating the service reads no font');
  assert.equal('preload' in service, false, 'there is no eager preload API');

  const file = FONT_SPECS[2].file;
  const first = response();
  const pending = service.handler({ method: 'GET', url: `/dsh-theme/fonts/${file}` }, first);
  assert.equal(typeof pending?.then, 'function', 'route handler is async');
  await Promise.resolve();
  assert.equal(reads.length, 1, 'the first request reads only its file');
  assert.equal(first.state.ended, false, 'response waits for the async read instead of blocking sync');
  release();
  await pending;
  assert.equal(first.state.status, 200);
  assert.deepEqual(first.state.body, bodies.get(join('/virtual-fonts', file)));
  assert.equal(reads.length, 1);

  const etag = first.state.headers.etag;
  assert.match(etag, /^"[A-Za-z0-9_-]+"$/);
  assert.equal(first.state.headers['cache-control'], 'private, max-age=31536000, immutable');
  assert.equal(first.state.headers['x-content-type-options'], 'nosniff');

  for (const header of [etag, `W/${etag}`, `"other", ${etag}`, '*']) {
    const notModified = response();
    await service.handler({
      method: 'GET',
      url: `/dsh-theme/fonts/${file}`,
      headers: { 'If-None-Match': header },
    }, notModified);
    assert.equal(notModified.state.status, 304, `If-None-Match ${header}`);
    assert.equal(notModified.state.headers.etag, etag);
    assert.equal(notModified.state.headers['cache-control'], 'private, max-age=31536000, immutable');
    assert.equal('content-length' in notModified.state.headers, false, '304 has no content-length');
    assert.equal(notModified.state.body, undefined);
  }

  const stale = response();
  await service.handler({
    method: 'GET',
    url: `/dsh-theme/fonts/${file}`,
    headers: { 'if-none-match': '"stale"' },
  }, stale);
  assert.equal(stale.state.status, 200);
  assert.deepEqual(stale.state.body, bodies.get(join('/virtual-fonts', file)));
  assert.equal(reads.length, 1, 'subsequent requests reuse the per-file cache');

  const versioned = response();
  await service.handler({ method: 'GET', url: `/dsh-theme/fonts/${file}?v=${etag.slice(1, -1)}` }, versioned);
  assert.equal(versioned.state.status, 200, 'the content-hash query is accepted');
  assert.equal(reads.length, 1, 'versioned URL shares the per-file cache');

  const headNotModified = response();
  await service.handler({
    method: 'HEAD',
    url: `/dsh-theme/fonts/${file}`,
    headers: { 'if-none-match': etag },
  }, headNotModified);
  assert.equal(headNotModified.state.status, 304);
  assert.equal(headNotModified.state.body, undefined);
}

{
  let attempts = 0;
  const service = plugin.createFontService({
    directory: '/missing-fonts',
    readFile: async (path) => {
      if (basename(path) === 'AnthropicMonoWeb.ttf') {
        attempts += 1;
        throw new Error('missing');
      }
      return Buffer.from('ok');
    },
  });
  for (let i = 0; i < 2; i += 1) {
    const missing = response();
    await service.handler({ method: 'GET', url: '/dsh-theme/fonts/AnthropicMonoWeb.ttf' }, missing);
    assert.equal(missing.state.status, 404);
    assert.equal(attempts, i + 1, 'a failed read is not cached');
  }
}

assert.equal(plugin.name, 'dsh-theme');
assert.deepEqual(plugin.inject, []);
assert.equal(typeof plugin.Config, 'function');
const configDefaults = plugin.Config({});
const legacyKeys = [
  'headings', 'images', 'markdown', 'presentedFiles', 'processActivity', 'questionReply',
  'quotes', 'rules', 'settingsNav', 'tables', 'typography',
];
assert.deepEqual(Object.keys(configDefaults).sort(), [...Object.keys(DEFAULT_THEME_CONFIG), ...legacyKeys].sort());
for (const [key, value] of Object.entries(configDefaults)) {
  assert.equal(typeof value.get, 'function', `${key} is a volatile field`);
}
for (const key of legacyKeys) assert.equal(configDefaults[key].get(), undefined, `${key} legacy field has no schema default`);
assert.equal(plugin.Config({ questionReply: false }).questionReply.get(), false);
assert.equal(configDefaults.palette.get(), 'warm');
assert.equal(plugin.Config({ palette: 'green' }).palette.get(), 'green');
assert.equal(configDefaults.fontPreset.get(), 'native');
assert.doesNotThrow(() => plugin.Config({ fontPreset: 'obsidian' }), 'legacy font configs must remain activatable');
assert.doesNotThrow(() => plugin.Config({ cards: true }), 'legacy cards key must not throw schema errors');
assert.equal(plugin.Config({ cards: true }).cards?.get, undefined, 'legacy cards key is not a schema field');
assert.equal(configDefaults.blocks.get(), true);
assert.equal(configDefaults.workspaceActivity.get(), true);
assert.equal(configDefaults.hoverPreview.get(), true);
for (const key of ENHANCEMENT_KEYS) assert.equal(configDefaults[key].get(), DEFAULT_THEME_CONFIG[key], key);

const routes = [];
const warnings = [];
const configured = [];
const effectCleanups = [];
let disposed = false;
let routeDispose;
const fiber = { id: 'dsh-theme-fiber' };
const ctx = {
  fiber,
  inject(names, callback) {
    assert.ok(Array.isArray(names));
    if (names.length === 1 && names[0] === 'webServer') {
      const result = callback({
        webServer: {
          register(route) {
            routes.push(route);
            return () => { disposed = true; };
          },
        },
      });
      routeDispose = result;
      return result;
    }
    if (names.length === 1 && names[0] === 'settings') {
      return callback({
        settings: {
          configure(presentation, owner) {
            configured.push({ presentation, owner });
            return () => {};
          },
        },
        effect(callbackEffect, label) {
          assert.equal(typeof label, 'string');
          effectCleanups.push(callbackEffect());
        },
      });
    }
    throw new Error(`unexpected inject: ${names.join(', ')}`);
  },
  effect(callbackEffect, label) {
    assert.equal(typeof label, 'string');
    effectCleanups.push(callbackEffect());
    return () => {};
  },
  logger: { warn: (message) => warnings.push(message) },
};

plugin.apply(ctx);

assert.equal(routes.length, 1);
assert.equal(routes[0].kind, 'prefix');
assert.equal(routes[0].path, '/dsh-theme');
assert.equal(routes[0].auth, undefined);
assert.equal(typeof routeDispose, 'function');
assert.equal(typeof configured.length, 'number');
assert.equal(configured.length, 1);
assert.deepEqual(configured[0], { presentation: { auto: false }, owner: fiber });
assert.equal(typeof effectCleanups[0], 'function');

const patch = readFileSync(join(root, 'cordis.patch.yml'), 'utf8');
const parsed = parseEntryYaml(patch);
const expectedEntries = [{ id: plugin.name, name: pkgName, config: DEFAULT_THEME_CONFIG }];
assert.deepEqual(parsed, [{ insert: expectedEntries }]);
const base = parseEntryYaml('- id: fixture\n  name: test-plugin\n');
assert.deepEqual(applyEntryPatches(base, parsed).data, [
  { id: 'fixture', name: 'test-plugin' },
  ...expectedEntries,
]);


for (const spec of FONT_SPECS) {
  const request = { method: 'GET', url: `/dsh-theme/fonts/${spec.file}` };
  const answer = response();
  const pending = routes[0].handler(request, answer);
  assert.ok(pending && typeof pending.then === 'function');
  await pending;
  const expected = readFileSync(join(assets, spec.file));
  assert.equal(answer.state.status, 200, spec.file);
  assert.equal(answer.state.headers['content-type'], spec.mime, spec.file);
  assert.equal(answer.state.headers['content-length'], String(expected.byteLength), spec.file);
  assert.equal(answer.state.headers['cache-control'], 'private, max-age=31536000, immutable', spec.file);
  assert.equal(answer.state.headers['x-content-type-options'], 'nosniff', spec.file);
  assert.match(answer.state.headers.etag, /^"[A-Za-z0-9_-]+"$/, spec.file);
  assert.deepEqual(answer.state.body, expected, spec.file);
}

{
  const answer = response();
  await routes[0].handler({ method: 'GET', url: `/dsh-theme/fonts/${FONT_SPECS[0].file}` }, answer);
  const notModified = response();
  await routes[0].handler({
    method: 'GET',
    url: `/dsh-theme/fonts/${FONT_SPECS[0].file}`,
    headers: { 'if-none-match': answer.state.headers.etag },
  }, notModified);
  assert.equal(notModified.state.status, 304);
  assert.equal(notModified.state.body, undefined);
}

const head = response();
await routes[0].handler({ method: 'HEAD', url: '/dsh-theme/fonts/AnthropicMonoWeb.ttf' }, head);
assert.equal(head.state.status, 200);
assert.equal(head.state.body, undefined);

for (const url of [
  '/dsh-theme/fonts/unknown.ttf',
  '/dsh-theme/fonts/NotoSerifSC-Regular.woff2',
  '/dsh-theme/fonts/../package.json',
  '/dsh-theme/fonts/../fonts/AnthropicMonoWeb.ttf',
  '/dsh-theme/assets/icon.svg',
  '/elsewhere/AnthropicMonoWeb.ttf',
]) {
  const missing = response();
  await routes[0].handler({ method: 'GET', url }, missing);
  assert.equal(missing.state.status, 404, url);
}

for (const method of ['POST', 'PUT', 'DELETE']) {
  const refused = response();
  await routes[0].handler({ method, url: '/dsh-theme/fonts/AnthropicMonoWeb.ttf' }, refused);
  assert.equal(refused.state.status, 405);
  assert.equal(refused.state.headers.allow, 'GET, HEAD');
}

routeDispose();
assert.equal(disposed, true);
assert.deepEqual(warnings, []);
console.log('smoke-host: PASS');
