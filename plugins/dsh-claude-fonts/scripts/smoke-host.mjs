import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as plugin from '../lib/index.js';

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

const routes = [];
const warnings = [];
const ctx = {
  inject(names, callback) {
    assert.deepEqual(names, ['webServer']);
    return callback({
      webServer: {
        register(route) {
          routes.push(route);
          return () => {};
        },
      },
    });
  },
  logger: { warn: (message) => warnings.push(message) },
};

plugin.apply(ctx);

assert.equal(plugin.name, 'dsh-claude-fonts');
assert.deepEqual(plugin.inject, []);
assert.equal(routes.length, 1);
assert.equal(routes[0].kind, 'prefix');
assert.equal(routes[0].path, '/dsh-claude-fonts');

const patch = readFileSync(join(root, 'cordis.patch.yml'), 'utf8');
const rows = [...patch.matchAll(/-\s*id:\s*(\S+)\s*\n\s*name:\s*'([^']+)'/g)];
assert.equal(rows.length, 1);
assert.equal(rows[0][1], plugin.name);
assert.equal(rows[0][2], pkgName);

const files = {
  'AnthropicSerifWebText.ttf': 'font/ttf',
  'AnthropicSansWebText.ttf': 'font/ttf',
  'AnthropicMonoWeb.ttf': 'font/ttf',
  'NotoSerifSC-Regular.woff2': 'font/woff2',
  'NotoSansSC-Regular.woff2': 'font/woff2',
};

for (const [file, type] of Object.entries(files)) {
  const request = { method: 'GET', url: `/dsh-claude-fonts/fonts/${file}` };
  const answer = response();
  routes[0].handler(request, answer);
  const expected = readFileSync(join(assets, file));
  assert.equal(answer.state.status, 200);
  assert.equal(answer.state.headers['content-type'], type);
  assert.equal(answer.state.headers['content-length'], String(expected.byteLength));
  assert.equal(answer.state.headers['cache-control'], 'public, max-age=86400');
  assert.deepEqual(answer.state.body, expected);
}

const head = response();
routes[0].handler({ method: 'HEAD', url: '/dsh-claude-fonts/fonts/AnthropicMonoWeb.ttf' }, head);
assert.equal(head.state.status, 200);
assert.equal(head.state.body, undefined);

for (const url of [
  '/dsh-claude-fonts/fonts/unknown.ttf',
  '/dsh-claude-fonts/fonts/../package.json',
  '/dsh-claude-fonts/assets/icon.svg',
  '/elsewhere/AnthropicMonoWeb.ttf',
]) {
  const missing = response();
  routes[0].handler({ method: 'GET', url }, missing);
  assert.equal(missing.state.status, 404, url);
}

for (const method of ['POST', 'PUT', 'DELETE']) {
  const refused = response();
  routes[0].handler({ method, url: '/dsh-claude-fonts/fonts/AnthropicMonoWeb.ttf' }, refused);
  assert.equal(refused.state.status, 405);
  assert.equal(refused.state.headers.allow, 'GET, HEAD');
}

assert.deepEqual(warnings, []);
console.log('smoke-host: PASS');
