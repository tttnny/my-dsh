import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Context } from '@deepseek-ai/cordis';

import * as plugin from '../lib/index.js';

const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
const pkgName = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).name;
const { SWITCHES, defaultConfig } = await import('../src/client/schema.ts');

let passed = 0;
let total = 0;
async function test(label, fn) {
  total += 1;
  try {
    await fn();
    passed += 1;
    console.log(`  ok   ${label}`);
  } catch (error) {
    console.error(`  FAIL ${label}: ${error.message}`);
    throw error;
  }
}

function host() {
  const ctx = new Context();
  const calls = [];
  const settings = {
    configure(presentation, owner) { calls.push({ presentation, owner }); return () => {}; },
  };
  ctx.provide('settings', settings);
  return { ctx, calls, settings };
}

await test('导出的行身份与包名一致', () => {
  assert.equal(plugin.name, 'dsh-native-plus');
  assert.equal(pkgName, '@lynn123411/dsh-native-plus');
  assert.deepEqual(plugin.inject, ['settings']);
});

function valueOf(resolved, field) {
  const slot = resolved[field];
  return slot !== null && typeof slot === 'object' && typeof slot.get === 'function' ? slot.get() : slot;
}

await test('Config 保留正文开关和供迁移读取的旧工作区开关', () => {
  const resolved = new plugin.Config({});
  assert.deepEqual(Object.keys(resolved).sort(), [...SWITCHES.map((field) => field.key), 'workspaceActivity'].sort());
  assert.ok(!SWITCHES.some((field) => field.key === 'workspaceActivity'));
  assert.equal(valueOf(resolved, 'workspaceActivity'), true);
  assert.equal(valueOf(new plugin.Config({ workspaceActivity: false }), 'workspaceActivity'), false);
  assert.equal(valueOf(resolved, 'markdown'), true, 'Markdown 总开关应当随字段表生成，默认打开');
});

await test('Config 的默认值与浏览器半边那份出厂配置逐字段一致', () => {
  const resolved = new plugin.Config({});
  const defaults = defaultConfig();
  for (const [key, value] of Object.entries(defaults)) {
    assert.equal(valueOf(resolved, key), value, `${key} 的两份默认值不一致`);
  }
});

await test('每个开关都是 volatile：改值不重挂整条 loader 行', () => {
  const resolved = new plugin.Config({});
  for (const field of SWITCHES) {
    assert.equal(Object.getOwnPropertySymbols(resolved[field.key]).length, 1, `${field.key} 应当带写入符号`);
  }
});

await test('apply 登记「不要自动生成设置页」，并带上自己的 fiber', () => {
  const { ctx, calls } = host();
  plugin.apply(ctx);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].presentation, { auto: false });
  assert.notEqual(calls[0].owner, undefined);
});

await test('没有 settings 服务时 apply 当场失败（守卫仍有牙齿）', () => {
  assert.throws(() => plugin.apply(new Context()), /settings|undefined/i);
});

await test('包内 cordis.patch.yml 只有一条装配行，id 与包名各自独立地对上', () => {
  const patch = readFileSync(join(root, 'cordis.patch.yml'), 'utf8')
    .split('\n')
    .map((line) => line.replace(/(^|\s)#.*$/, ''))
    .filter((line) => line.trim() !== '')
    .join('\n');
  const rows = [...patch.matchAll(/-\s*id:\s*(\S+)\s*\n\s*name:\s*'([^']+)'/g)];
  assert.equal(rows.length, 1, '包内 cordis.patch.yml 应当只有一条装配行');
  assert.equal(rows[0][1], plugin.name);
  assert.equal(rows[0][2], pkgName);
});

console.log(`${passed}/${total} passed`);
