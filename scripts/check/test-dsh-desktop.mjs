import assert from 'node:assert/strict';
import { test } from 'node:test';

import { pickTarget } from '../../tools/dsh-desktop.mjs';

const page = (id, extra = {}) => ({ id, type: 'page', title: id, url: `http://dsh/${id}`, webSocketDebuggerUrl: `ws://dsh/${id}`, ...extra });

test('picks the only page target', () => {
  const targets = [{ id: 'browser', type: 'browser' }, { id: 'worker', type: 'service_worker' }, page('one')];
  assert.equal(pickTarget(targets).id, 'one');
});

test('filters by title, url or id', () => {
  const targets = [page('alpha', { title: '会话' }), page('beta', { url: 'http://dsh/beta' })];
  assert.equal(pickTarget(targets, '会话').id, 'alpha');
  assert.equal(pickTarget(targets, 'beta').id, 'beta');
  assert.equal(pickTarget(targets, 'alpha').id, 'alpha');
});

test('rejects no match and ambiguous match', () => {
  const targets = [page('alpha'), page('beta')];
  assert.throws(() => pickTarget(targets, 'gamma'), /没有匹配/);
  assert.throws(() => pickTarget(targets), /匹配到 2 个/);
  assert.throws(() => pickTarget([{ id: 'browser', type: 'browser' }]), /没有匹配/);
});
