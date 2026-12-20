import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const hosts = ['lib/translator', 'lib/cot-translation'];

for (const host of hosts) {
  const directory = join(root, host);
  const manifestPath = join(directory, 'package.json');
  assert.ok(existsSync(manifestPath), `${host}/package.json 缺失：子入口会认领包根的清单`);
  assert.ok(existsSync(join(directory, 'index.js')), `${host}/ 缺少构建产物 index.js`);
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  assert.equal(manifest.type, 'module', `${host}/ 的清单必须声明 type: module`);
  assert.notEqual(manifest.name, pkg.name, `${host}/ 不能与包根同名，否则会被算作本包的第二个客户端来源`);
  assert.equal(manifest.dsh, undefined, `${host}/ 不能声明 dsh 字段，客户端半边只由包根提供`);
}

console.log(`assert-host-manifests: ok（${hosts.length} 个宿主子入口各自认领清单，包根仍是唯一的客户端来源）`);
