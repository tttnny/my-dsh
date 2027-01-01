import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';

import { ENHANCEMENT_THEME, FONT_APPLICATION_CSS, FONT_ATTRIBUTE, FONT_FACE_CSS, THEME_COLOR_CSS, fontTokenOverrides, parseFontList, preloadFiles, resolveFontStacks } from '../src/client/stylesheet.ts';
import { GREEN_DARWIN_THEME_VALUES, GREEN_ENHANCEMENT_VALUES, GREEN_THEME_VALUES, WARM_ENHANCEMENT_VALUES, WARM_THEME_VALUES, greenThemeTokens, warmThemeTokens } from '../src/client/warm-theme.ts';
import { DEFAULT_THEME_CONFIG, FONT_PRESETS, PALETTES, configWriteOps, normalizeThemeConfig } from '../src/shared/config.ts';
import { FONT_FAMILY, FONT_SPECS, FONTS_PATH } from '../src/shared/fonts.ts';

const serif = `'${FONT_FAMILY.serif}'`;
const sans = `'${FONT_FAMILY.sans}'`;
const mono = `'${FONT_FAMILY.mono}'`;
const cjkSerif = `'${FONT_FAMILY.cjkSerif}'`;
const cjkSans = `'${FONT_FAMILY.cjkSans}'`;

assert.deepEqual(FONT_PRESETS, ['native', 'claude']);
assert.deepEqual(DEFAULT_THEME_CONFIG, {
  palette: 'warm', fontPreset: 'native',
  blocks: true, codeBlocks: true, bubbles: true, changedFiles: true,
  headerTabs: true, workspaceActivity: true, hoverPreview: true,
});
assert.deepEqual(normalizeThemeConfig(undefined), DEFAULT_THEME_CONFIG);
assert.deepEqual(normalizeThemeConfig({ fontPreset: 'claude', markdown: false, typography: false, headings: false, rules: false, extra: true }), {
  ...DEFAULT_THEME_CONFIG, fontPreset: 'claude', blocks: false, codeBlocks: false, bubbles: false, changedFiles: false,
});
assert.deepEqual(normalizeThemeConfig({ markdown: false, blocks: true, headerTabs: false }), {
  ...DEFAULT_THEME_CONFIG, blocks: true, headerTabs: false, codeBlocks: false, bubbles: false, changedFiles: false,
}, 'explicit new switches override legacy markdown:false while other chat switches stay off');
assert.equal('typography' in normalizeThemeConfig({ typography: false }), false);
assert.equal('headings' in normalizeThemeConfig({ headings: false }), false);
assert.equal('quotes' in normalizeThemeConfig({ quotes: false }), false);
assert.equal('markdown' in normalizeThemeConfig({ markdown: false }), false);
assert.equal('inlineCode' in normalizeThemeConfig({ inlineCode: true }), false);
assert.equal(normalizeFontSafe('obsidian'), 'native');
function normalizeFontSafe(value) { return normalizeThemeConfig({ fontPreset: value }).fontPreset; }
assert.equal(normalizeFontSafe('bogus'), 'native');
assert.equal(normalizeThemeConfig({ headerTabs: false }).headerTabs, false);
assert.equal(normalizeThemeConfig({ blocks: false }).blocks, false);
assert.equal(normalizeThemeConfig({ tables: false }).blocks, false, 'legacy tables:false disables merged block cards');
assert.equal(normalizeThemeConfig({ images: false, tables: true }).blocks, false, 'any explicit legacy false disables merged block cards');
assert.equal(normalizeThemeConfig({ bubbles: true, questionReply: false }).bubbles, false, 'explicit questionReply:false migrates to merged bubbles:false');
assert.equal(normalizeThemeConfig({ presentedFiles: false }).changedFiles, false, 'explicit presentedFiles:false migrates to merged changedFiles:false');
let migrated = normalizeThemeConfig({ bubbles: true, questionReply: false });
const applied = { bubbles: true, questionReply: false };
for (const op of configWriteOps('bubbles', true)) applied[op.path[0]] = op.value;
assert.equal(normalizeThemeConfig(applied).bubbles, true, 'toggling merged switch writes legacy keys so re-enable wins');
assert.deepEqual(configWriteOps('blocks', false).map((op) => op.path[0]), ['blocks', 'tables', 'images']);
assert.deepEqual(configWriteOps('bubbles', false).map((op) => op.path[0]), ['bubbles', 'questionReply']);
assert.deepEqual(configWriteOps('changedFiles', false).map((op) => op.path[0]), ['changedFiles', 'presentedFiles']);
assert.deepEqual(configWriteOps('codeBlocks', false).map((op) => op.path[0]), ['codeBlocks']);
assert.deepEqual(PALETTES, ['native', 'warm', 'green']);
assert.equal(normalizeThemeConfig({ palette: 'green' }).palette, 'green');
assert.equal(normalizeThemeConfig({ palette: 'bogus' }).palette, 'warm');
assert.equal(DEFAULT_THEME_CONFIG.palette, 'warm');

assert.deepEqual(resolveFontStacks({}), {
  prose: `${serif}, ${cjkSerif}, var(--dsh-font-family-text-default, serif)`,
  ui: `${sans}, var(--dsh-font-family-text-default, sans-serif)`,
  code: `${mono}, var(--dsh-font-family-code-default, monospace)`,
});
for (const value of ['Inter, sans-serif', '"Inter", sans-serif', "'Inter',Sans-Serif"]) {
  const stacks = resolveFontStacks({ text: value });
  const generic = value.includes('Sans-Serif') ? 'Sans-Serif' : 'sans-serif';
  assert.equal(stacks.prose, `'Inter', ${serif}, ${cjkSerif}, ${generic}`, value);
  assert.equal(stacks.ui, `'Inter', ${sans}, ${generic}`, value);
  assert.ok(stacks.ui.indexOf("'Inter'") < stacks.ui.indexOf(sans));
  assert.ok(stacks.ui.indexOf(sans) < stacks.ui.indexOf(generic), 'user generic stays at the tail');
  assert.ok(!stacks.ui.includes(cjkSans), 'UI stack never injects bundled CJK sans');
  assert.ok(!stacks.code.includes(cjkSans), 'code stack never injects bundled CJK sans');
}
assert.equal(parseFontList('"Foo, Bar", serif').specific[0], "'Foo, Bar'");
assert.equal(parseFontList('"Inter", BlinkMacSystemFont').generic[0], 'BlinkMacSystemFont');

const tokens = fontTokenOverrides({ text: 'Inter, sans-serif', code: 'Fira Code, monospace' });
assert.equal(tokens['--dsh-claude-font-prose'].light, `'Inter', ${serif}, ${cjkSerif}, sans-serif`);
assert.equal(tokens['--dsh-claude-font-ui'].dark, tokens['--dsh-claude-font-ui'].light);
assert.equal(tokens['--dsh-claude-font-code'].light, `'Fira Code', ${mono}, monospace`);
assert.equal((FONT_FACE_CSS.match(/@font-face/g) ?? []).length, FONT_SPECS.length);
assert.equal((FONT_FACE_CSS.match(/unicode-range:/g) ?? []).length, 5);
for (const spec of FONT_SPECS) {
  assert.equal(spec.cssWeight, String(spec.osWeight), `${spec.file} cssWeight maps exact static weight`);
  assert.ok(FONT_FACE_CSS.includes(`url('${FONTS_PATH.slice(1)}${spec.file}') format('${spec.format}')`), spec.file);
}
assert.ok(FONT_FACE_CSS.includes(`font-weight: 500;`));
assert.ok(!FONT_FACE_CSS.includes('font-weight: 400 500;'));
assert.ok(!FONT_FACE_CSS.includes('font-weight: 600 900;'));
assert.ok(FONT_APPLICATION_CSS.includes(`html[data-dsh-theme][${FONT_ATTRIBUTE}='on'] body`));
assert.ok(FONT_APPLICATION_CSS.includes('--dsw-font-family: var(--dsh-claude-font-ui);'));
assert.ok(FONT_APPLICATION_CSS.includes('div[class*=\'_markdown\']'));
assert.ok(!FONT_APPLICATION_CSS.includes(':is(.markdown,'));
assert.ok(!FONT_APPLICATION_CSS.includes('@font-face'));

assert.deepEqual(preloadFiles(undefined), []);
assert.deepEqual(preloadFiles({ fontPreset: 'native' }), []);
assert.deepEqual(preloadFiles({ fontPreset: 'claude' }), ['AnthropicSerifWebText.ttf', 'AnthropicSansWebText.ttf', 'AnthropicMonoWeb.ttf']);

assert.equal(WARM_THEME_VALUES['--dsw-alias-bg-base'], '#faf8f5');
assert.equal(WARM_THEME_VALUES['--dsw-alias-brand-primary'], '#1d4bb3');
assert.equal(WARM_THEME_VALUES['--dsw-alias-markdown-inline-code'], '#f0ece5');
assert.equal(GREEN_THEME_VALUES['--dsw-alias-markdown-inline-code'], '#dfe3df');
assert.equal(GREEN_THEME_VALUES['--dsw-focus-ring-color'], '#4176e6');
assert.equal(WARM_ENHANCEMENT_VALUES['--np-quote-bar'], '#1d4bb3');
assert.equal(GREEN_ENHANCEMENT_VALUES['--np-quote-bar'], '#4176e6');
assert.equal(WARM_THEME_VALUES['--dsh-np-selected-fill'], 'rgb(29 75 179 / 11%)');
const warm = warmThemeTokens(undefined);
const green = greenThemeTokens(undefined);
assert.deepEqual(Object.keys(warm).sort(), Object.keys(green).sort(), 'warm and green layers share the same token key set');
assert.equal('--dsh-np-quote-shadow' in warm, false, 'quote card shadow token removed');
assert.equal('--dsh-np-heading-ink' in warm, false, 'heading ink override token removed');
assert.ok(Object.keys(warm).every((name) => name.startsWith('--')));
assert.ok(Object.values(warm).every((pair) => pair.light === pair.dark));
assert.ok(warmThemeTokens('darwin')['--dsw-specific-menu']);
assert.equal(Object.keys(GREEN_DARWIN_THEME_VALUES).length, 5);

assert.ok(!ENHANCEMENT_THEME.includes('body:not('), 'no light-only body gate in enhancement rules');
assert.ok(!ENHANCEMENT_THEME.includes('[data-ds-dark-theme]'), 'enhancement rules work in dark scheme');
assert.ok(!/border-bottom:\s*none/.test(ENHANCEMENT_THEME), 'no dead border-bottom:none killing code banner hairline');
assert.ok(ENHANCEMENT_THEME.includes('border-bottom: var(--dsh-hairline-width, 0.5px) solid var(--np-hairline)'));
for (const attribute of ['data-np-blocks', 'data-np-code', 'data-np-bubbles', 'data-np-changed-files']) {
  assert.ok(ENHANCEMENT_THEME.includes(attribute), attribute);
}
for (const removedAttr of ['data-np-typography', 'data-np-headings', 'data-np-quotes', 'data-np-tables', 'data-np-rules', 'data-np-images', 'data-np-presented-files', 'data-np-question-reply', 'data-np-process-activity', 'data-np-settings-nav', 'data-np-markdown', 'data-np-cards']) {
  assert.ok(!ENHANCEMENT_THEME.includes(removedAttr), `${removedAttr} no longer gates CSS`);
}
assert.ok(!ENHANCEMENT_THEME.includes('blockquote'), 'no blockquote card or geometry override left');
assert.ok(!ENHANCEMENT_THEME.includes('text-autospace') && !ENHANCEMENT_THEME.includes('no-autospace'));
assert.ok(!ENHANCEMENT_THEME.includes('0.15em 0.3em'));
assert.ok(!/\bh[1-6]\b/.test(ENHANCEMENT_THEME), 'heading typography/size/border rules removed');
assert.ok(ENHANCEMENT_THEME.includes("div[class*='_markdown']"));
assert.ok(ENHANCEMENT_THEME.includes("div.md-table-wide:has(> table) { width: fit-content; max-width: 100%; }"),
  'wide table cards hug the natural table width while staying capped by the column');
assert.equal(ENHANCEMENT_THEME.replaceAll("div[class*='_markdown']", '').includes("[class*='_markdown']"), false, 'every _markdown selector is div-scoped');
assert.ok(!ENHANCEMENT_THEME.includes(':is(.markdown'));
assert.ok(ENHANCEMENT_THEME.includes('[data-submission-echo]') && ENHANCEMENT_THEME.includes('[data-pending-steering]') && ENHANCEMENT_THEME.includes('[data-inbox-admitting]'));
assert.match(ENHANCEMENT_THEME, /\[data-submission-echo\][^\n]*\[data-message-bubble\]/);
assert.ok(ENHANCEMENT_THEME.includes("[data-question-reply] > [class*='_bubbleWidth'] > div"));
assert.ok(ENHANCEMENT_THEME.includes("[data-message-bubble]:has(> [class*='_lines'])"), 'fitted bubbles keep the border on the visible surface');
assert.ok(ENHANCEMENT_THEME.includes("border: 0; border-right: 1px solid var(--dsh-np-bubble-border); box-shadow: none;"), 'fitted bubble outer frame only draws the clipped right edge');
assert.ok(ENHANCEMENT_THEME.includes("box-shadow: inset 0 0 0 1px var(--dsh-np-bubble-border), var(--dsh-np-bubble-shadow);"), 'fitted bubble inner surface draws the border and shadow');
for (const line of ENHANCEMENT_THEME.split('\n')) {
  if (/\[class\*='_(row|path|toggle)'\]/.test(line)) {
    assert.ok(line.includes('[data-changed-files]') || line.includes('[data-presented-file]'), 'row/path/toggle selector stays scoped inside file cards: ' + line);
  }
}
assert.ok(ENHANCEMENT_THEME.includes('--dsh-np-bubble-border: var(--dsw-alias-border-l2);'));
assert.ok(!THEME_COLOR_CSS.includes('body:not('), 'theme selection and selected pill tokens work in dark too');
assert.ok(THEME_COLOR_CSS.includes("html[data-dsh-theme][data-np-header-tabs] body [data-conversation-tabs] [role='tab'][aria-selected='true']"));
assert.ok(THEME_COLOR_CSS.includes('background-color: var(--dsh-np-selected-fill);'));
assert.ok(!ENHANCEMENT_THEME.includes('data-np-markdown'));
assert.ok(!ENHANCEMENT_THEME.includes('data-np-process-activity') && !ENHANCEMENT_THEME.includes('data-np-settings-nav'));
assert.ok(ENHANCEMENT_THEME.includes('--dsh-np-process-ink: var(--dsw-alias-label-tertiary);'), 'process rows fall back to native tertiary');
assert.ok(ENHANCEMENT_THEME.includes('html[data-dsh-theme] [data-process-activity] { --dsw-alias-label-tertiary: var(--dsh-np-process-ink); }'));
assert.ok(ENHANCEMENT_THEME.includes('html[data-dsh-theme] [data-chat-flow-kind] [data-disclosure-row] { --dsw-alias-label-tertiary: var(--dsh-np-process-ink); }'));
assert.ok(ENHANCEMENT_THEME.includes(':is([data-process-activity], [data-chat-flow-kind] [data-disclosure-row]):is(:hover, :focus-visible) { --dsw-alias-label-tertiary: var(--dsw-alias-label-secondary); }'));
assert.ok(!ENHANCEMENT_THEME.includes("data-shortcut-modal='settings'"));
assert.ok(ENHANCEMENT_THEME.includes('.dsh-np-preview [data-changed-files] { display: flex;'));
assert.ok(!ENHANCEMENT_THEME.includes('html[data-dsh-theme] [data-changed-files] {'), 'file card geometry scoped to preview only');

const tokensCss = readFileSync(new URL('../src/client/conversation/styles/tokens.css', import.meta.url), 'utf8');
assert.ok(tokensCss.includes('--dsw-alias-markdown-quote-bar: var(--np-quote-bar);'), 'official quote bar token takes plugin palette bar color');
assert.ok(!tokensCss.includes('&'), 'tokens.css is flat without native nesting');
assert.ok(!tokensCss.includes('[data-ds-dark-theme]'));
const headerCss = readFileSync(new URL('../src/client/conversation/styles/header.css', import.meta.url), 'utf8');
assert.ok(!headerCss.includes('&'), 'header.css is flat without native nesting');
assert.ok(headerCss.includes('@container native-plus-conversation (min-width: 520px)'));
assert.ok(headerCss.indexOf('min-height: 28px;') < headerCss.indexOf('@container'), 'pill min-height applies at narrow widths too');
assert.ok(headerCss.indexOf('margin: 0;') < headerCss.indexOf('@container'), 'pill margin reset applies at narrow widths too');
assert.match(headerCss, /button\[role='tab'\]\[aria-selected='true'\]::after \{\s*content: none;/);
assert.ok(!headerCss.includes('data-native-plus'), 'headerTabs header.css stays independent');
for (const order of ['order: 0;', 'order: 1;', 'order: 2;', 'order: 3;', 'order: 4;', 'order: 5;']) assert.ok(headerCss.includes(order), order);
const triggerIdx = headerCss.indexOf('order: 2;');
const tabsIdx = headerCss.indexOf('order: 3;');
const utilIdx = headerCss.indexOf('order: 4;');
assert.ok(triggerIdx > 0 && triggerIdx < tabsIdx && tabsIdx < utilIdx, 'order follows title(1) < contextMenu(2) < tabs(3) < utilities(4)');

const cssErrors = [];
const virtualConsole = new VirtualConsole();
virtualConsole.on('jsdomError', (error) => cssErrors.push(error.message));
const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { virtualConsole });
for (const css of [tokensCss, THEME_COLOR_CSS, ENHANCEMENT_THEME, FONT_FACE_CSS, FONT_APPLICATION_CSS, headerCss]) {
  const style = dom.window.document.createElement('style');
  style.textContent = css;
  dom.window.document.head.append(style);
  assert.ok(style.sheet.cssRules.length > 0);
}
assert.deepEqual(cssErrors, [], 'all theme stylesheets parse cleanly in jsdom without CSS errors');
const allCssText = [...dom.window.document.styleSheets].flatMap((sheet) => [...sheet.cssRules].map((rule) => rule.cssText)).join('\n');
assert.ok(allCssText.includes('--dsw-alias-markdown-quote-bar'), 'quote bar token rule parsed into CSSOM');
assert.ok(allCssText.includes('[data-submission-echo]'), 'submission echo bubble rule parsed into CSSOM');

function luminance(value) {
  const hex = value.match(/^#([a-f0-9]{6})$/)?.[1];
  if (!hex) return null;
  const [r, g, b] = hex.match(/../g).map((pair) => {
    const v = parseInt(pair, 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const all = { ...WARM_THEME_VALUES, ...WARM_ENHANCEMENT_VALUES };
const allGreen = { ...GREEN_THEME_VALUES, ...GREEN_ENHANCEMENT_VALUES };
for (const [palette, values] of [['warm', all], ['green', allGreen]]) {
  assert.ok(luminance(values['--dsh-np-process-ink']) > luminance(values['--dsw-alias-label-tertiary']), `${palette} process ink stays lighter than tertiary`);
}
for (const [ink, min, paper = 'dsw-alias-bg-base'] of [
  ['dsw-alias-label-primary', 17], ['dsw-alias-label-secondary', 10], ['dsw-alias-label-tertiary', 7],
  ['dsw-alias-link', 7], ['dsh-np-bubble-ink', 12, 'dsw-specific-bubble'], ['dsh-np-added-ink', 6, 'dsw-alias-bg-layer-1'],
]) {
  const a = luminance(all[`--${ink}`]);
  const b = luminance(all[`--${paper}`]);
  assert.ok(a !== null && b !== null, `luminance tokens exist for ${ink}`);
  assert.ok((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= min, ink);
}

const bubbleDom = new JSDOM(`<!doctype html>
<html data-dsh-theme data-native-plus="on" data-np-bubbles="on">
  <head></head>
  <body>
    <div data-chat-flow-kind="user"><div data-message-bubble class="x_fitted"><div class="x_lines">fitted</div></div></div>
    <div data-chat-flow-kind="user"><div data-message-bubble>plain</div></div>
    <div data-question-reply><div class="x_bubbleWidth"><div>question plain</div></div></div>
    <div data-question-reply><div class="x_bubbleWidth"><div class="x_qbubble"><div class="q_lines">question fitted</div></div></div></div>
  </body>
</html>`, { virtualConsole });
const bubbleStyle = bubbleDom.window.document.createElement('style');
bubbleStyle.textContent = ENHANCEMENT_THEME;
bubbleDom.window.document.head.append(bubbleStyle);
const fittedBubble = bubbleDom.window.document.querySelector('.x_fitted');
const fittedLines = bubbleDom.window.document.querySelector('.x_lines');
const plainBubble = bubbleDom.window.document.querySelectorAll('[data-message-bubble]')[1];
const questionBubbles = [...bubbleDom.window.document.querySelectorAll('.x_bubbleWidth > div')];
const plainQuestion = questionBubbles[0];
const fittedQuestion = questionBubbles[1];
const fittedQuestionLines = fittedQuestion.firstElementChild;
const fittedSelector = "[data-message-bubble]:has(> [class*='_lines'])";
const questionFittedSelector = "[data-question-reply] > [class*='_bubbleWidth'] > div:has(> [class*='_lines'])";
assert.equal(fittedBubble.matches(fittedSelector), true, 'host fitted bubble matches the inner-surface rule');
assert.equal(plainBubble.matches(fittedSelector), false, 'plain bubble stays on the outer rule');
assert.equal(fittedQuestion.matches(questionFittedSelector), true, 'fitted question reply matches the inner-surface rule');
assert.equal(plainQuestion.matches(questionFittedSelector), false, 'plain question reply stays on the outer rule');
assert.equal(bubbleDom.window.getComputedStyle(fittedBubble).boxShadow, 'none', 'fitted outer frame drops the full shadow');
assert.equal(bubbleDom.window.getComputedStyle(fittedLines).boxShadow, 'inset 0 0 0 1px var(--dsh-np-bubble-border), var(--dsh-np-bubble-shadow)', 'fitted inner surface carries border and shadow');
assert.equal(bubbleDom.window.getComputedStyle(plainBubble).boxShadow, 'var(--dsh-np-bubble-shadow)', 'plain bubble keeps the outer shadow');
assert.equal(bubbleDom.window.getComputedStyle(fittedQuestion).boxShadow, 'none', 'fitted question outer frame drops the full shadow');
assert.equal(bubbleDom.window.getComputedStyle(fittedQuestionLines).boxShadow, 'inset 0 0 0 1px var(--dsh-np-bubble-border), var(--dsh-np-bubble-shadow)', 'fitted question inner surface carries border and shadow');
assert.equal(bubbleDom.window.getComputedStyle(plainQuestion).boxShadow, 'var(--dsh-np-bubble-shadow)', 'plain question reply keeps the outer shadow');

const tableDom = new JSDOM(`<!doctype html>
<html data-dsh-theme data-native-plus="on" data-np-blocks="on">
  <head></head>
  <body>
    <div data-chat-flow-kind="assistant-step"><div class="x_markdown">
      <div class="x_tableScroll md-table-wide"><table><thead><tr><th>a</th></tr></thead><tbody><tr><td>b</td></tr></tbody></table></div>
      <div class="x_tableScroll x_tableFill"><table><thead><tr><th>a</th></tr></thead><tbody><tr><td>b</td></tr></tbody></table></div>
    </div></div>
  </body>
</html>`, { virtualConsole });
const tableStyle = tableDom.window.document.createElement('style');
tableStyle.textContent = ENHANCEMENT_THEME;
tableDom.window.document.head.append(tableStyle);
const wideWrap = tableDom.window.document.querySelector('.md-table-wide');
const fillWrap = tableDom.window.document.querySelector('.x_tableFill');
assert.equal(wideWrap.matches("div.md-table-wide:has(> table)"), true, 'host wide table wrapper matches the fit-content rule');
assert.equal(fillWrap.matches("div.md-table-wide:has(> table)"), false, 'fill table wrapper stays outside the fit-content rule');
assert.equal(tableDom.window.getComputedStyle(wideWrap).width, 'fit-content', 'wide table card hugs the natural table width');
assert.equal(tableDom.window.getComputedStyle(wideWrap).maxWidth, '100%', 'wide table card stays capped by the column');
assert.notEqual(tableDom.window.getComputedStyle(fillWrap).width, 'fit-content', 'fill tables keep their full-width wrapper');
console.log('test-stylesheet: PASS');
