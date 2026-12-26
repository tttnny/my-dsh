import assert from 'node:assert/strict';
import test from 'node:test';
import { loadSnapshot } from './host-package-contract.mjs';
import { inspectSlotUsage } from './slot-contract.mjs';

const snapshot = loadSnapshot();

test('合法 slot 名、平台专属 app-cast.overlay 与合法 openItem/openBundle 通过', () => {
  assert.ok(snapshot.slotMapKeys.includes('app-cast.overlay'));
  assert.deepEqual(inspectSlotUsage('src/client/index.ts', `
    ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({ name: 'plugins.bundle.config', key: pkg }, Page)));
    const HOLE = 'app-cast.overlay';
    ctx.slots.register({ name: HOLE }, Overlay);
    renderSlot('plugins.bundle.config');
    pluginNavigation.openBundle('@lynn123411/dsh-theme');
    pluginNavigation.openItem('models');
  `, snapshot).length, 0);
});

test('拼错或未知的 slot 名被检出（含跨常量引用）', () => {
  const issues = inspectSlotUsage('src/client/index.ts', `
    ctx.slots.register({ name: 'plugins.budnle.config', key: 'x' }, Page);
    ctx.slots.inject('conversation.nonexistent', () => {});
    const BAD = 'plugins.unknown';
    ctx.slots.inject(BAD, () => {});
  `, snapshot);
  assert.equal(issues.length, 3);
  assert.match(issues[0].message, /SlotMap/u);
});

test('openItem 传 @scope 包名或本包名时报错并提示 openBundle', () => {
  const issues = inspectSlotUsage('plugins/dsh-x/src/client/index.ts', `
    nav.openItem('@lynn123411/dsh-x');
    pluginNavigation.openItem('@lynn123411/dsh-theme');
    nav.openItem(ownName);
  `.replace('openItem(ownName)', "openItem('@lynn123411/dsh-x')"), snapshot, { ownPackageName: '@lynn123411/dsh-x' });
  assert.equal(issues.length, 3);
  for (const item of issues) assert.match(item.message, /openBundle/u);
});

test('非 slots 对象的 register 不误当 slot 注册', () => {
  assert.deepEqual(inspectSlotUsage('a.ts', `db.register({ name: 'not.a.slot' });`, snapshot), []);
});
