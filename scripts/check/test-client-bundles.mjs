import assert from 'node:assert/strict';
import test from 'node:test';

import { clientBundleUrls, countBundleMarker } from '../../tools/lib/client-bundles.mjs';

test('客户端清单按完整入口识别包，保留共用地址和 revision', () => {
  const address = 'plugins/??@scope%2fwidget-extra/client.js,@scope/widget/client.js&rev=r';
  const page = `<script>'${address.replace('&', '&amp;')}' '${address}'</script>`
    + '<script src="plugins/??@scope/widget-docs/client.js.map&rev=docs"></script>';
  assert.deepEqual(clientBundleUrls(page), new Map([
    ['@scope/widget-extra', address],
    ['@scope/widget', address],
  ]));
});

test('有单包地址时优先选择较短的地址，同名前缀的其他包不冒充入口', () => {
  const batch = 'plugins/??@scope/widget-extra/client.js,@scope/widget/client.js&rev=r';
  const single = 'plugins/??@scope%2Fwidget/client.js&rev=s';
  const bundles = clientBundleUrls(`<script>'${batch}' '${single}'</script>`);
  assert.equal(bundles.get('@scope/widget'), single);
  assert.equal(bundles.get('@scope/widget-extra'), batch);
  assert.equal(bundles.has('@scope/widget-ex'), false);
});

test('标记匹配构建器的 Unicode 转义，保留双反斜杠', () => {
  assert.equal(countBundleMarker('"新会话默认模式"', '新会话默认模式'), 1);
  assert.equal(countBundleMarker(String.raw`"\u65B0\u4F1A\u8BDD\u9ED8\u8BA4\u6A21\u5F0F"`, '新会话默认模式'), 1);
  assert.equal(countBundleMarker(String.raw`"\u{1f680}\xE9"`, '🚀é'), 1);
  assert.equal(countBundleMarker(String.raw`"\\u8BD5"`, '试'), 0);
});
