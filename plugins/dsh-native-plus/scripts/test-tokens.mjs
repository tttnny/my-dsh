
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { flattenRules, splitTopLevel } from './css-rules.mjs';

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

function evaluateColor(values, raw, seen) {
  const value = raw.trim();
  const alias = /^var\(\s*(--[\w-]+)\s*\)$/.exec(value);
  if (alias !== null) return colorOf(values, alias[1], new Set(seen));
  const mix = /^color-mix\(\s*in srgb\s*,([\s\S]*)\)$/.exec(value);
  if (mix !== null) {
    const parts = splitTopLevel(mix[1]);
    assert.equal(parts.length, 2, 'color-mix 需要两个颜色：' + value);
    const read = (part) => {
      const percent = /^(.*?)\s+(\d+(?:\.\d+)?)%$/.exec(part.trim());
      return {
        color: evaluateColor(values, (percent ? percent[1] : part).trim(), seen),
        percent: percent ? Number(percent[2]) : undefined,
      };
    };
    const first = read(parts[0]);
    const second = read(parts[1]);
    const firstWeight = first.percent ?? (second.percent === undefined ? 50 : 100 - second.percent);
    const secondWeight = second.percent ?? 100 - firstWeight;
    const total = firstWeight + secondWeight;
    assert.ok(total > 0, 'color-mix 百分比无效：' + value);
    return first.color.map((channel, index) => (channel * firstWeight + second.color[index] * secondWeight) / total);
  }
  const probe = document.createElement('span');
  probe.style.color = value;
  const rgb = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(probe.style.color);
  assert.ok(rgb, `${value} 需要不透明的 sRGB 颜色`);
  return rgb.slice(1).map(Number);
}

function colorOf(values, name, seen = new Set()) {
  if (seen.has(name)) assert.fail('颜色令牌循环引用：' + [...seen, name].join(' → '));
  seen.add(name);
  const value = values.get(name);
  assert.ok(value, '缺少颜色令牌 ' + name);
  return evaluateColor(values, value, seen);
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

test('标题与列表标记各取一个 --np-* 变量，浅色混色、深色保留宿主链接蓝', () => {
  assert.match(tokensCss, /--np-heading-color: color-mix\(in srgb, var\(--dsw-alias-link\) 85%, var\(--dsw-alias-label-primary\)\)/);
  assert.match(tokensCss, /--np-list-marker: color-mix\(in srgb, var\(--dsw-alias-link\) 85%, var\(--dsw-alias-label-primary\)\)/);
  assert.match(tokensCss, /body\[data-ds-dark-theme\][\s\S]*--np-heading-color: var\(--dsw-alias-link\)/);
  assert.match(tokensCss, /body\[data-ds-dark-theme\][\s\S]*--np-list-marker: var\(--dsw-alias-link\)/);
  const markdown = flattenRules(markdownCss);
  assert.ok(markdown.some((rule) => rule.selector.endsWith(':where(h1, h2, h3, h4, h5, h6)')
    && rule.body.includes('color: var(--np-heading-color);')), '六档标题没有共用一个颜色变量');
  assert.ok(markdown.some((rule) => rule.selector.endsWith(':where(li)::marker')
    && rule.body.includes('color: var(--np-list-marker);')), '列表标记没有用颜色变量');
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
for (const [label, selectors, minimum] of [['浅色', ['body'], 4.5], ['深色', ['body', darkBody], 4.5]]) {
  test(label + '下标题与列表标记的对比度不低于 ' + minimum + ':1', () => {
    const host = themeValues(hostRules, selectors);
    const overrides = themeValues(headingRules, selectors.map((selector) => plugin + selector));
    const paper = colorOf(host, '--dsw-alias-bg-base');
    const values = new Map([...host, ...overrides]);
    for (const token of ['--np-heading-color', '--np-list-marker']) {
      const ratio = contrast(colorOf(values, token), paper);
      assert.ok(ratio >= minimum, `${token} ${ratio.toFixed(2)}:1 低于 ${minimum}:1`);
      console.log(`        ${label} ${token} ${ratio.toFixed(2)}:1（下限 ${minimum}:1）`);
    }
  });
}

test('浅色混色确实把低于 4.5:1 的宿主原生链接蓝抬到下限以上', () => {
  const host = themeValues(hostRules, ['body']);
  const overrides = themeValues(headingRules, [plugin + 'body']);
  const paper = colorOf(host, '--dsw-alias-bg-base');
  const native = contrast(colorOf(host, '--dsw-alias-link'), paper);
  const mixed = contrast(colorOf(new Map([...host, ...overrides]), '--np-heading-color'), paper);
  assert.ok(native < 4.5, `宿主原生链接蓝已达 4.5:1（${native.toFixed(2)}），需要重新评估混色`);
  assert.ok(mixed > native, '混色没有让颜色变深');
  assert.ok(mixed >= 4.5, `混色 ${mixed.toFixed(2)}:1 低于 4.5:1`);
});

test('forced-colors 下只用阴影表现的装饰都有可视线边框', () => {
  const forced = flattenRules(markdownCss).filter((rule) => rule.atRules.some((at) => at.includes('forced-colors')));
  assert.ok(forced.length >= 7, 'forced-colors 回退规则不足：' + forced.length);
  for (const rule of forced) {
    assert.match(rule.body, /border:\s*1px solid CanvasText/, rule.selector + ' 缺少 CanvasText 边框');
  }
  for (const suffix of [
    ':where(blockquote)', ':where(div):has(> table)', ':where(.md-code-block)', ':where(img)',
    ':not(pre) > code', '[data-changed-files]', '[data-presented-file]',
  ]) {
    assert.ok(forced.some((rule) => rule.selector.endsWith(suffix)), 'forced-colors 缺少 ' + suffix + ' 的回退');
  }
});

test('线与代码块条仍从宿主令牌出发', () => {
  for (const name of ['--np-hairline', '--np-rule']) {
    assert.match(tokensCss, new RegExp(name + ': color-mix\\(in srgb, var\\(--dsw-'), name + ' 不是从宿主令牌混出来的');
  }
  assert.match(tokensCss, /--np-code-block: var\(--dsw-alias-markdown-code-block\)/);
  assert.match(tokensCss, /--np-code-banner: var\(--dsw-alias-markdown-code-block-banner\)/);
});

console.log(passed + '/' + total + ' passed');
