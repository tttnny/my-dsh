
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';

const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
const tokensCss = readFileSync(join(root, 'src/client/styles/tokens.css'), 'utf8');
const markdownCss = readFileSync(join(root, 'src/client/styles/markdown.css'), 'utf8');
const sidebarCss = readFileSync(join(root, 'src/client/styles/sidebar.css'), 'utf8');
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

test('样式表里没有写死任何色值', () => {
  const offenders = [];
  for (const [file, css] of [['tokens.css', tokensCss], ['markdown.css', markdownCss], ['sidebar.css', sidebarCss]]) {
    for (const match of strip(css).matchAll(/(color|background(-color)?|border(-[a-z]+)?-color|outline-color|accent-color)\s*:\s*([^;]+);/g)) {
      const value = match[4].trim();
      if (/^(none|inherit|transparent|currentColor)$/i.test(value)) continue;
      if (/hsla?\(|rgba?\(|#[0-9a-fA-F]{3,8}/.test(value) && !value.includes('var(--')) offenders.push(file + ': ' + value.slice(0, 60));
    }
  }
  assert.deepEqual(offenders, [], '这些颜色没有跟随宿主的令牌：' + offenders.join(' | '));
});

test('标题的六个档位都取 --np-* 变量，不是逐级写色值', () => {
  for (let level = 1; level <= 6; level += 1) {
    assert.match(tokensCss, new RegExp('--np-h' + level + ': '), '缺 --np-h' + level);
    assert.match(
      markdownCss,
      new RegExp(':where\\(h' + level + '\\) \\{ color: var\\(--np-h' + level + '\\)'),
      'h' + level + ' 没用 var(--np-h' + level + ')',
    );
  }
});

test('两套模式的蓝阶端点都是宿主的蓝阶令牌', () => {
  assert.match(tokensCss, /--np-heading-strong: var\(--dsw-static-blue-800\)/);
  assert.match(tokensCss, /--np-heading-soft: var\(--dsw-static-blue-600\)/);
  assert.match(tokensCss, /body\[data-ds-dark-theme\][\s\S]*--np-heading-strong: var\(--dsw-static-blue-300\)/);
  assert.match(tokensCss, /body\[data-ds-dark-theme\][\s\S]*--np-heading-soft: var\(--dsw-static-blue-500\)/);
});

const hostRules = themeRules(themeCss);
const headingRules = themeRules(tokensCss);
const darkBody = 'body[data-ds-dark-theme]';
const plugin = "html[data-native-plus='on'] ";
for (const [label, selectors] of [['浅色', ['body']], ['深色', ['body', darkBody]]]) {
  test(label + '下 h1 与 h6 均达到 4.5:1', () => {
    const host = themeValues(hostRules, selectors);
    const headings = themeValues(headingRules, selectors.map((selector) => plugin + selector));
    const paper = colorOf(host, '--dsw-alias-bg-base');
    const values = new Map([...host, ...headings]);
    for (const level of [1, 6]) {
      const ratio = contrast(colorOf(values, '--np-h' + level), paper);
      assert.ok(ratio >= 4.5, `h${level} 只有 ${ratio.toFixed(2)}:1`);
      console.log(`        ${label} h${level} ${ratio.toFixed(2)}:1`);
    }
  });
}

test('六档的插值步长均匀，逐级之间拉得开', () => {
  const steps = [
    '--np-h1: var(--np-heading-strong)',
    '80%',
    '60%',
    '40%',
    '20%',
    '--np-h6: var(--np-heading-soft)',
  ];
  for (const step of steps) assert.ok(tokensCss.includes(step), '缺插值步长 ' + step);
});

test('正文纸面与线都从宿主令牌出发', () => {
  for (const name of ['--np-tint-weak', '--np-tint-strong', '--np-hairline', '--np-rule', '--np-inline-code-bg']) {
    assert.match(tokensCss, new RegExp(name + ': color-mix\\(in srgb, var\\(--dsw-'), name + ' 不是从宿主令牌混出来的');
  }
  assert.match(tokensCss, /--np-code-block: var\(--dsw-alias-markdown-code-block\)/);
  assert.match(tokensCss, /--np-code-banner: var\(--dsw-alias-markdown-code-block-banner\)/);
});

console.log(passed + '/' + total + ' passed');
