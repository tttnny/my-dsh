
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
const tokensCss = readFileSync(join(root, 'src/client/styles/tokens.css'), 'utf8');
const markdownCss = readFileSync(join(root, 'src/client/styles/markdown.css'), 'utf8');
const headerCss = readFileSync(join(root, 'src/client/styles/header.css'), 'utf8');
const require = createRequire(import.meta.url);
const themeCss = readFileSync(process.env.DSH_THEME_CSS ?? require.resolve(
  '@deepseek-ai/dsh-client-ui-theme/src/styles/design-platform.css',
), 'utf8');

let passed = 0;
let total = 0;
function test(label, fn) {
  total += 1;
  try {
    fn();
    passed += 1;
    console.log('  ok   ' + label);
  } catch (error) {
    console.error('  FAIL ' + label + ': ' + error.message);
    process.exitCode = 1;
  }
}

const { document } = new JSDOM().window;

function themeRules(css) {
  const style = document.createElement('style');
  style.textContent = css;
  document.head.append(style);
  const rules = Array.from(style.sheet.cssRules);
  style.remove();
  return rules;
}

function themeValues(rules, selectors) {
  const values = new Map();
  for (const selector of selectors) {
    for (const rule of rules.filter((rule) => rule.selectorText === selector)) {
      for (const name of Array.from(rule.style)) {
        if (name.startsWith('--')) values.set(name, rule.style.getPropertyValue(name).trim());
      }
    }
  }
  return values;
}

function colorOf(values, name) {
  const seen = new Set();
  let token = name;
  while (!seen.has(token)) {
    seen.add(token);
    const value = values.get(token);
    assert.ok(value, '缺少颜色令牌 ' + token);
    const alias = /^var\(\s*(--[\w-]+)\s*\)$/.exec(value);
    if (alias === null) {
      const probe = document.createElement('span');
      probe.style.color = value;
      const rgb = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(probe.style.color);
      assert.ok(rgb, `${token} 需要不透明的 sRGB 颜色，实际为 ${value}`);
      return rgb.slice(1).map(Number);
    }
    token = alias[1];
  }
  assert.fail('颜色令牌循环引用：' + [...seen, token].join(' → '));
}

function luminance([red, green, blue]) {
  const channel = (value) => {
    const v = value / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue);
}

function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function strip(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

const literalColor = /hsla?\(|rgba?\(|#[0-9a-fA-F]{3,8}/;

test('样式表里没有写死任何色值，面板底色是唯一例外', () => {
  const offenders = [];
  let exceptions = 0;
  for (const [file, css] of [['tokens.css', tokensCss], ['markdown.css', markdownCss], ['header.css', headerCss]]) {
    const text = strip(css);
    for (const match of text.matchAll(/(color|background(-color)?|border(-[a-z]+)?-color|outline-color|accent-color)\s*:\s*([^;]+);/g)) {
      const value = match[4].trim();
      if (/^(none|inherit|transparent|currentColor)$/i.test(value)) continue;
      if (literalColor.test(value) && !value.includes('var(--')) offenders.push(file + ': ' + value.slice(0, 60));
    }
    for (const match of text.matchAll(/(--np-[a-z-]+)\s*:\s*([^;]+);/g)) {
      const name = match[1];
      const value = match[2].trim();
      if (name === '--np-panel-fill' && value === '#f4f4f4') {
        exceptions += 1;
        continue;
      }
      if (literalColor.test(value) && !value.includes('var(--')) offenders.push(file + ': ' + name + ': ' + value.slice(0, 60));
    }
  }
  assert.equal(exceptions, 1, '面板底色的例外应当只出现一次');
  assert.deepEqual(offenders, [], '这些颜色没有跟随宿主的令牌：' + offenders.join(' | '));
});

test('标题与列表标记各取一个 --np-* 变量，标题不再分级', () => {
  assert.match(tokensCss, /--np-heading-color: var\(--dsw-alias-link\)/);
  assert.match(tokensCss, /--np-list-marker: var\(--dsw-alias-link\)/);
  assert.ok(markdownCss.includes(':where(h1, h2, h3, h4, h5, h6) {\n  color: var(--np-heading-color);'),
    '六档标题没有共用一个颜色变量');
  assert.ok(markdownCss.includes(':where(li)::marker {\n  color: var(--np-list-marker);'),
    '列表标记没有用颜色变量');
});

test('面板底色是固定的 #F4F4F4，深色下换宿主中性色', () => {
  assert.match(tokensCss, /--np-panel-fill: #f4f4f4/);
  assert.match(tokensCss, /body\[data-ds-dark-theme\][\s\S]*--np-panel-fill: var\(--dsw-static-neutral-850\)/);
  for (const name of ['--np-quote-fill', '--np-table-head', '--np-inline-tint']) {
    assert.match(tokensCss, new RegExp(name + ': var\\(--np-panel-fill\\)'));
  }
});

const hostRules = themeRules(themeCss);
const headingRules = themeRules(tokensCss);
const darkBody = 'body[data-ds-dark-theme]';
const plugin = "html[data-native-plus='on'] ";
for (const [label, selectors, minimum] of [['浅色', ['body'], 4.2], ['深色', ['body', darkBody], 4.5]]) {
  test(label + '下原生蓝的对比度不低于 ' + minimum + ':1', () => {
    const host = themeValues(hostRules, selectors);
    const headings = themeValues(headingRules, selectors.map((selector) => plugin + selector));
    const paper = colorOf(host, '--dsw-alias-bg-base');
    const values = new Map([...host, ...headings]);
    const ratio = contrast(colorOf(values, '--np-heading-color'), paper);
    assert.ok(ratio >= minimum, `标题 ${ratio.toFixed(2)}:1 低于 ${minimum}:1`);
    console.log(`        ${label} 原生蓝 ${ratio.toFixed(2)}:1（下限 ${minimum}:1）`);
  });
}

test('线与代码块条仍从宿主令牌出发', () => {
  for (const name of ['--np-hairline', '--np-rule']) {
    assert.match(tokensCss, new RegExp(name + ': color-mix\\(in srgb, var\\(--dsw-'), name + ' 不是从宿主令牌混出来的');
  }
  assert.match(tokensCss, /--np-code-block: var\(--dsw-alias-markdown-code-block\)/);
  assert.match(tokensCss, /--np-code-banner: var\(--dsw-alias-markdown-code-block-banner\)/);
});

console.log(passed + '/' + total + ' passed');
