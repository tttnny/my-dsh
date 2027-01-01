import assert from 'node:assert/strict';
import test from 'node:test';
import { requireParser } from './comments.mjs';
import { inspectCordisSource, inspectCordisYaml } from './cordis-contract.mjs';

const ts = requireParser()('typescript');
const inspect = (path, code) => inspectCordisSource(path, code, ts).map(item => item.message);

test('合法冒号键、std:timer 注入、对象 prepend 与属性访问不误报', () => {
  assert.deepEqual(inspect('src/index.ts', `
    export const inject = ['connection:authentication', 'std:timer'];
    ctx.inject(['remote:models'], s => s.remote.models);
    ctx.on('session/event', fn, { prepend: true });
    ctx.timeout(() => {}, 10);
  `), []);
  assert.deepEqual(inspect('src/timer.mjs', `export const inject = ['std:timer']; ctx.timeout(() => {}, 5);`), []);
});

test('点号关联键、裸 timer、ctx.timer、布尔 prepend 与缺 std:timer 全部拦截', () => {
  assert.equal(inspect('a.ts', `ctx.get('remote.models')`).length, 1);
  assert.equal(inspect('a.ts', `ctx.inject(['connection.authentication'], fn)`).length, 1);
  assert.equal(inspect('a.ts', `const mocks = { 'remote.credentials': svc }`).length, 1);
  assert.equal(inspect('a.ts', `import x from '@deepseek-ai/pkg.with.dots'`).length, 0);
  assert.equal(inspect('a.ts', `export const inject = ['timer'];`).length, 1);
  assert.ok(inspect('a.ts', `ctx.timer.setTimeout(fn, 0)`)[0].includes('ctx.timer'));
  assert.ok(inspect('test/runtime.mjs', `ctx.on('ev', fn, true);`)[0].includes('prepend: true'));
  assert.ok(inspect('test/runtime.mjs', `ctx.once('ev', fn, false);`)[0].includes('第三参'));
  assert.ok(inspect('a.mjs', `export const inject = []; ctx.timeout(fn, 10);`)[0].includes(`'std:timer'`));
});

test('YAML isolate/intercept 中的旧关联键与 timer 被检出并给准行号', () => {
  const issues = inspectCordisYaml('cordis.patch.yml', [
    '- isolate:',
    '    connection.authentication: true',
    '  intercept:',
    '    timer: true',
  ].join('\n'));
  assert.equal(issues.length, 2);
  assert.deepEqual(issues.map(i => i.line), [2, 4]);
});

test('0.4.1 Cordis 移除的 isBailed、CordisError 与 INACTIVE_EFFECT 被检出且新写法通过', () => {
  const bad = inspect('a.ts', `
    import { isBailed, CordisError } from '@deepseek-ai/cordis';
    const code = 'INACTIVE_EFFECT';
  `);
  assert.equal(bad.length, 3, bad.join('\n'));
  assert.deepEqual(inspect('a.ts', `
    import { FiberError } from '@deepseek-ai/cordis';
    import { isNullable } from '@deepseek-ai/cosmokit';
    const bad = FiberError.is(e) ? 'NOT_LIVE' : 'DISPOSED';
  `), []);
});

test('0.4.1-alpha.2 的 fiber.inject 写入被拦截，setInject 与只读访问通过', () => {
  const bad = inspect('src/index.ts', `
    fiber.inject = next;
    fiber.inject.foo = null;
    Object.assign(fiber.inject, { foo: null });
    const other = { inject: 1 };
    other.inject = 2;
  `);
  assert.equal(bad.length, 3, bad.join('\n'));
  assert.ok(bad.every(message => message.includes('fiber.setInject')));
  assert.deepEqual(inspect('src/index.ts', `
    const deps = fiber.inject;
    fiber.setInject({ ...fiber.inject, foo: null });
  `), []);
});

test('0.4.1-alpha.2 的 Cordis 旧导入、ctx.get 二参、fiber.await 与废弃别名被检出', () => {
  const bad = inspect('src/index.ts', `
    import { isConstructor, Plugin } from '@deepseek-ai/cordis';
    const svc = ctx.get('svc', false);
    await fiber.await();
    ctx.reflect.get('svc');
    ctx.registry.list();
  `);
  assert.equal(bad.length, 6, bad.join('\n'));
  for (const hint of ['isConstructor', 'Component', 'strict', 'fiber.settle', 'Context.services', 'Context.components']) {
    assert.ok(bad.some(message => message.includes(hint)), `缺少提示：${hint}`);
  }
  assert.deepEqual(inspect('src/index.ts', `
    import type { Component } from '@deepseek-ai/cordis';
    const svc = ctx.get('svc');
    await fiber;
    await fiber.settle();
    ctx[Context.services].get('svc');
    ctx[Context.components].list();
  `), []);
});
