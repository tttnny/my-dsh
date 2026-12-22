import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

const root = resolve(import.meta.dirname, '../..');
const paths = {
  page: 'tools/ui/config-page.tsx',
  card: 'plugins/dsh-theme/src/client/card.tsx',
  css: 'plugins/dsh-theme/src/client/card-css.ts',
};

const read = (path) => readFileSync(resolve(root, path), 'utf8');

function ruleBody(source, selector) {
  const start = source.indexOf(`${selector} {`);
  if (start < 0) return undefined;
  const open = source.indexOf('{', start);
  const close = source.indexOf('}', open);
  return source.slice(open + 1, close);
}

function fluidColumns(body) {
  return body !== undefined
    && /grid-template-columns:\s*repeat\(\s*auto-fit\s*,\s*minmax\(\s*min\([^)]*,\s*100%\),\s*1fr\s*\)\s*\)/.test(body)
    && !/grid-template-columns:\s*repeat\(\s*\d/.test(body);
}

export function inspectLayout(files) {
  const errors = [];
  const page = files[paths.page] ?? '';
  const card = files[paths.card] ?? '';
  const css = files[paths.css] ?? '';
  const wide = ruleBody(page, '.my-dsh-config-form-wide');
  if (wide === undefined || !/max-width:\s*(?:none|100%)/.test(wide)) {
    errors.push('ConfigPage 的 wide 形态需要 max-width: none 解除 680px 上限');
  }
  if (!page.includes('my-dsh-config-form my-dsh-config-form-wide')) {
    errors.push('ConfigPage 的 wide 形态需要把 my-dsh-config-form-wide 挂到表单根节点');
  }
  if (!/<ConfigPage\b[^>]*\bwide\b/.test(card)) {
    errors.push('dsh-theme 配置页需要 <ConfigPage wide> 才能占满宿主 960px 内容列');
  }
  const grid = ruleBody(css, '.dsh-cf-enhance-grid');
  if (!fluidColumns(grid)) errors.push('.dsh-cf-enhance-grid 的列数需要 repeat(auto-fit, minmax(...)) 随宽度自适应');
  const sample = ruleBody(css, '.dsh-cf-sample');
  if (!fluidColumns(sample)) errors.push('.dsh-cf-sample 的列数需要 repeat(auto-fit, minmax(...)) 随宽度自适应');
  if (!/\[data-enhance-group="chat"\][^{]*>\s*\.my-dsh-config-row:last-child\s*\{[^}]*grid-column:\s*1\s*\/\s*-1/.test(css)) {
    errors.push('聊天区域最后一个开关需要铺满整行，不能在宽版栅格里留下空格');
  }
  return errors;
}

const current = () => ({
  [paths.page]: read(paths.page),
  [paths.card]: read(paths.card),
  [paths.css]: read(paths.css),
});

test('插件配置页的宽版布局不回退', () => {
  assert.deepEqual(inspectLayout(current()), []);
});

test('布局检查能识别被改窄的配置页', () => {
  const narrow = current();
  narrow[paths.card] = narrow[paths.card].replace('<ConfigPage wide>', '<ConfigPage>');
  narrow[paths.page] = narrow[paths.page].replace('max-width: none;', 'max-width: 680px;');
  narrow[paths.css] = narrow[paths.css].replaceAll('repeat(auto-fit, minmax(min(260px, 100%), 1fr))', 'repeat(3, 1fr)');
  const errors = inspectLayout(narrow);
  assert.equal(errors.length, 4, errors.join('\n'));
  assert.match(errors[0], /ConfigPage 的 wide 形态/u);
  assert.match(errors[1], /<ConfigPage wide>/u);
  assert.match(errors[2], /dsh-cf-enhance-grid/u);
  assert.match(errors[3], /dsh-cf-sample/u);
});
