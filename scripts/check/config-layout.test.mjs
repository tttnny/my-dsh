import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';

const root = resolve(import.meta.dirname, '../..');
export const layoutScope = 'dsh-theme';
const paths = {
  page: 'tools/ui/config-page.tsx',
  card: 'plugins/dsh-theme/src/client/card.tsx',
  css: 'plugins/dsh-theme/src/client/card-css.ts',
};

const read = (path) => readFileSync(resolve(root, path), 'utf8');

function ruleBody(source, selector) {
  const clean = source.replace(/\/\*[\s\S]*?\*\//g, '');
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(?:^|[{},])\\s*(?:[^{},]+,\\s*)*${escaped}(?=\\s*[,{])`, 'gm');
  const match = re.exec(clean);
  if (!match) return undefined;
  const open = clean.indexOf('{', match.index + match[0].length);
  if (open < 0) return undefined;
  let depth = 0;
  for (let i = open; i < clean.length; i += 1) {
    if (clean[i] === '{') depth += 1;
    else if (clean[i] === '}' && --depth === 0) return clean.slice(open + 1, i);
  }
  return undefined;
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
  if (!fluidColumns(grid)) errors.push('dsh-theme .dsh-cf-enhance-grid 的列数需要 repeat(auto-fit, minmax(...)) 随宽度自适应');
  const sample = ruleBody(css, '.dsh-cf-sample');
  if (!fluidColumns(sample)) errors.push('dsh-theme .dsh-cf-sample 的列数需要 repeat(auto-fit, minmax(...)) 随宽度自适应');
  if (!/\[data-enhance-group="chat"\][^{]*>\s*\.my-dsh-config-row:last-child\s*\{[^}]*grid-column:\s*1\s*\/\s*-1/.test(css)) {
    errors.push('dsh-theme 聊天区域最后一个开关需要铺满整行，不能在宽版栅格里留下空格');
  }
  return errors;
}

const current = () => ({
  [paths.page]: read(paths.page),
  [paths.card]: read(paths.card),
  [paths.css]: read(paths.css),
});

test('dsh-theme 宽版配置页布局不回退', () => {
  assert.deepEqual(inspectLayout(current()), []);
});

test('布局检查能识别被改窄的 dsh-theme 配置页并确认反例替换命中', () => {
  const narrow = current();
  const replacements = [
    [paths.card, /<ConfigPage\s+wide>/, '<ConfigPage>'],
    [paths.page, /max-width:\s*none;/, 'max-width: 680px;'],
  ];
  for (const [key, from, to] of replacements) {
    const before = narrow[key];
    narrow[key] = before.replace(from, to);
    assert.notEqual(narrow[key], before, `反例夹具未命中待替换文本：${String(from)}`);
  }
  const gridBefore = narrow[paths.css];
  narrow[paths.css] = gridBefore.replaceAll('repeat(auto-fit, minmax(min(260px, 100%), 1fr))', 'repeat(3, 1fr)');
  assert.notEqual(narrow[paths.css], gridBefore, '反例 grid 替换未命中源码');
  const errors = inspectLayout(narrow);
  assert.equal(errors.length, 4, errors.join('\n'));
  assert.match(errors[0], /ConfigPage 的 wide 形态/u);
  assert.match(errors[1], /<ConfigPage wide>/u);
  assert.match(errors[2], /dsh-cf-enhance-grid/u);
  assert.match(errors[3], /dsh-cf-sample/u);
});

test('ruleBody 支持选择器组、紧凑花括号与 @media 嵌套', () => {
  const sample = '.other,.foo{margin:0}\n@media (min-width: 600px) { .wrap { .target { max-width: none; } } }';
  assert.match(ruleBody(sample, '.target'), /max-width: none;/u);
  assert.equal(ruleBody('/* .target { max-width: bad; } */\n.a, .target{max-width: good}', '.target')?.trim(), 'max-width: good');
  assert.equal(ruleBody('.a{}', '.missing'), undefined);
});
