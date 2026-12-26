import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { ENHANCEMENT_THEME, FONT_APPLICATION_CSS, FONT_ATTRIBUTE, FONT_FACE_CSS, THEME_COLOR_CSS, fontTokenOverrides, parseFontList, preloadFiles, resolveFontStacks } from '../src/client/stylesheet.ts';
import { GREEN_DARWIN_THEME_VALUES, GREEN_ENHANCEMENT_VALUES, GREEN_THEME_VALUES, WARM_ENHANCEMENT_VALUES, WARM_THEME_VALUES, greenThemeTokens, warmThemeTokens } from '../src/client/warm-theme.ts';
import { DEFAULT_THEME_CONFIG, FONT_PRESETS, PALETTES, normalizeThemeConfig } from '../src/shared/config.ts';
import { FONT_FAMILY, FONT_SPECS, FONTS_PATH } from '../src/shared/fonts.ts';

const serif = `'${FONT_FAMILY.serif}'`;
const sans = `'${FONT_FAMILY.sans}'`;
const mono = `'${FONT_FAMILY.mono}'`;
const cjkSerif = `'${FONT_FAMILY.cjkSerif}'`;
const cjkSans = `'${FONT_FAMILY.cjkSans}'`;

assert.deepEqual(FONT_PRESETS, ['native', 'claude']);
assert.deepEqual(DEFAULT_THEME_CONFIG, {
  palette: 'warm', fontPreset: 'native', markdown: true, typography: true,
  headings: true, quotes: true, tables: true, codeBlocks: true,
  rules: true, images: true, changedFiles: true, presentedFiles: true,
  bubbles: true, questionReply: true, processActivity: true,
  headerTabs: true, settingsNav: true,
  workspaceActivity: true, hoverPreview: true,
});
assert.deepEqual(normalizeThemeConfig(undefined), DEFAULT_THEME_CONFIG);
assert.deepEqual(normalizeThemeConfig({ fontPreset: 'claude', markdown: 'no', extra: true }), { ...DEFAULT_THEME_CONFIG, fontPreset: 'claude' });
assert.equal(normalizeThemeConfig({ fontPreset: 'native' }).fontPreset, 'native');
assert.equal(normalizeThemeConfig({ fontPreset: 'obsidian' }).fontPreset, 'native');
assert.equal(normalizeThemeConfig({ fontPreset: 'bogus' }).fontPreset, 'native');
assert.equal(normalizeThemeConfig({ headings: false }).headings, false);
assert.equal(normalizeThemeConfig({ headerTabs: false }).headerTabs, false);
assert.equal(normalizeThemeConfig({ headings: 'no' }).headings, true);
assert.equal('inlineCode' in normalizeThemeConfig({ inlineCode: true }), false, 'removed field stays out of the config');
assert.equal('cards' in normalizeThemeConfig({ cards: true }), false, 'removed cards field stays out of the config');
assert.equal(normalizeThemeConfig({ palette: 'native' }).palette, 'native');
assert.equal(normalizeThemeConfig({ palette: 'bogus' }).palette, 'warm');
assert.deepEqual(PALETTES, ['native', 'warm', 'green']);
assert.equal(normalizeThemeConfig({ palette: 'green' }).palette, 'green');
assert.equal(DEFAULT_THEME_CONFIG.palette, 'warm');

assert.deepEqual(resolveFontStacks({}), {
  prose: `${serif}, ${cjkSerif}, var(--dsh-font-family-text-default, serif)`,
  ui: `${sans}, ${cjkSans}, var(--dsh-font-family-text-default, sans-serif)`,
  code: `${mono}, ${cjkSans}, var(--dsh-font-family-code-default, monospace)`,
});
for (const value of ['Inter, sans-serif', '"Inter", sans-serif', "'Inter',Sans-Serif"]) {
  const stacks = resolveFontStacks({ text: value });
  const generic = value.includes('Sans-Serif') ? 'Sans-Serif' : 'sans-serif';
  assert.equal(stacks.prose, `'Inter', ${serif}, ${cjkSerif}, ${generic}`, value);
  assert.equal(stacks.ui, `'Inter', ${sans}, ${cjkSans}, ${generic}`, value);
  assert.ok(stacks.prose.indexOf("'Inter'") < stacks.prose.indexOf(serif));
  assert.ok(stacks.prose.indexOf(cjkSerif) < stacks.prose.indexOf(generic));
}
assert.equal(parseFontList('"Foo, Bar", serif').specific[0], "'Foo, Bar'");
assert.equal(parseFontList('"Inter", BlinkMacSystemFont').generic[0], 'BlinkMacSystemFont');
assert.equal(parseFontList('Inter, serif').specific[0], "'Inter'");

const tokens = fontTokenOverrides({ text: 'Inter, sans-serif', code: 'Fira Code, monospace' });
assert.equal(tokens['--dsh-claude-font-prose'].light, `'Inter', ${serif}, ${cjkSerif}, sans-serif`);
assert.equal(tokens['--dsh-claude-font-ui'].dark, tokens['--dsh-claude-font-ui'].light);
assert.equal(tokens['--dsh-claude-font-code'].light, `'Fira Code', ${mono}, ${cjkSans}, monospace`);
assert.equal((FONT_FACE_CSS.match(/@font-face/g) ?? []).length, FONT_SPECS.length);
assert.equal((FONT_FACE_CSS.match(/unicode-range:/g) ?? []).length, 5);
for (const spec of FONT_SPECS) {
  assert.ok(FONT_FACE_CSS.includes(`url('${FONTS_PATH.slice(1)}${spec.file}') format('${spec.format}')`), spec.file);
}
assert.ok(FONT_FACE_CSS.includes(`font-family: '${FONT_FAMILY.cjkSerif}'`));
assert.ok(FONT_FACE_CSS.includes(`font-family: '${FONT_FAMILY.cjkSans}'`));
assert.ok(!FONT_FACE_CSS.includes('--dsh-claude-font-prose:'));
assert.ok(FONT_APPLICATION_CSS.includes(`html[data-dsh-theme][${FONT_ATTRIBUTE}='on'] body`));
assert.ok(FONT_APPLICATION_CSS.includes('--dsw-font-family: var(--dsh-claude-font-ui);'));
assert.ok(FONT_APPLICATION_CSS.includes('--ds-font-family-code: var(--dsh-claude-font-code);'));
assert.ok(FONT_APPLICATION_CSS.includes('--dsw-font-mono: var(--dsh-claude-font-code);'));
assert.ok(FONT_APPLICATION_CSS.includes('[data-composer-input]'));
assert.ok(FONT_APPLICATION_CSS.includes("[data-phase='hero']"));
assert.ok(!FONT_APPLICATION_CSS.includes('@font-face'));

assert.deepEqual(preloadFiles(undefined), []);
assert.deepEqual(preloadFiles({ fontPreset: 'native' }), []);
assert.deepEqual(preloadFiles({ fontPreset: 'bogus' }), []);
assert.deepEqual(preloadFiles({ fontPreset: 'claude' }), ['AnthropicSerifWebText.ttf', 'AnthropicSansWebText.ttf', 'AnthropicMonoWeb.ttf']);

assert.equal(WARM_THEME_VALUES['--dsw-alias-bg-base'], '#faf8f5');
assert.equal(WARM_THEME_VALUES['--dsw-alias-brand-primary'], '#1d4bb3');
assert.equal(WARM_THEME_VALUES['--dsw-alias-button-primary-fill'], '#242321');
assert.equal(WARM_THEME_VALUES['--dsw-specific-bubble'], '#e9e5dd');
assert.equal(WARM_THEME_VALUES['--dsw-specific-bubble-highlight'], '#ddd8ce');
assert.equal(WARM_ENHANCEMENT_VALUES['--dsh-np-bubble-ink'], '#17150f');
assert.equal(WARM_ENHANCEMENT_VALUES['--dsh-np-bubble-muted'], '#59554d');
assert.equal(WARM_ENHANCEMENT_VALUES['--dsh-np-bubble-border'], 'rgb(94 75 51 / 20%)');
assert.equal(WARM_ENHANCEMENT_VALUES['--dsh-np-bubble-shadow'], '0 1px 2px rgb(42 38 32 / 6%)');
assert.equal(WARM_THEME_VALUES['--dsh-np-selected-fill'], 'rgb(29 75 179 / 11%)');
assert.equal(WARM_THEME_VALUES['--dsh-np-selection-fill'], '#c5d7fb');
const warm = warmThemeTokens(undefined);
assert.deepEqual(warm['--dsw-alias-bg-base'], { light: '#faf8f5', dark: '#faf8f5' });
assert.equal(Object.keys(warm).length, 177, 'one token per unique key after dedupe');
assert.equal(warm['--dsh-np-body-fill'].light, '#faf8f5');
assert.equal(warmThemeTokens('darwin')['--dsw-specific-menu'].light, 'rgb(252 252 250 / 95%)');
assert.equal(warmThemeTokens(undefined)['--dsw-specific-menu'].light, 'var(--dsw-menu-surface-fill)');
assert.ok(Object.keys(warm).every((name) => name.startsWith('--')));
assert.ok(Object.values(warm).every((pair) => pair.light === pair.dark));
const GREEN_NATIVE_ACCENTS = {
  "--dsw-alias-brand-primary": "#0f1115",
  "--dsw-alias-brand-primary-invert": "#0f1115",
  "--dsw-alias-brand-primary-new-colorprimary-new-color": "#4176e6",
  "--dsw-alias-brand-text": "#0f1115",
  "--dsw-alias-link": "#4176e6",
  "--dsw-alias-state-business-primary": "#4176e6",
  "--dsw-alias-state-business-tertiary": "#e4edfd",
  "--dsw-alias-trajectory-accent": "#3b82f6",
  "--dsw-specific-sidebar-right-flash": "#4176e6",
  "--dsw-alias-bg-document-selection": "color-mix(in srgb, #3b82f6 40%, transparent)",
  "--dsw-alias-button-info-fill": "#4176e6",
  "--dsw-alias-button-info-hover": "#7aaaff",
  "--dsw-alias-button-ghost-active-fill": "#ebeef2",
  "--dsw-alias-button-ghost-active-hover": "#e9ecf2",
  "--dsw-alias-button-ghost-active-border": "#979da6",
  "--dsw-alias-appearance-selected-fill": "#ebeef2",
  "--dsw-alias-appearance-selected-border": "#61666b",
  "--dsw-alias-border-selected": "#adb2b8",
  "--dsw-specific-sidebar-nav-item-active": "#ebeef2",
  "--dsw-specific-sidebar-nav-item-active-accent": "#e4edfd",
  "--dsw-alias-interactive-bg-hover-accent": "#26314824",
  "--dsw-alias-label-primary-bluish": "#0e3074",
  "--dsw-alias-label-deep-diving": "color-mix(in srgb, #4176e6 70%, #172554)",
  "--dsw-alias-label-deep-diving-shimmer": "color-mix(in srgb, #4176e6 30%, #172554)",
  "--dsw-alias-markdown-citation": "#ebeef2",
  "--dsw-alias-chart-messages": "#4d93f8",
  "--dsw-alias-chart-tools": "#a78bfa",
  "--dsw-alias-toast-action": "#7aaaff",
  "--dsw-alias-illustration-backing": "#cad2db",
  "--dsw-alias-illustration-detail": "#cad2db",
  "--shiki-token-function": "#6741d9",
  "--shiki-token-link": "#1971c2",
  "--dsh-np-selected-fill": "#26314824",
  "--dsh-np-selection-fill": "color-mix(in srgb, #3b82f6 40%, transparent)",
  "--dsh-np-selection-ink": "#0f1115",
  "--np-quote-bar": "#4176e6",
  "--np-hairline": "color-mix(in srgb, #4176e6 22%, transparent)",
  "--np-rule": "color-mix(in srgb, #4176e6 30%, transparent)",
  "--dsh-np-changed-tile-border": "color-mix(in srgb, #4176e6 26%, transparent)",
  "--dsh-np-question-divider": "#0000000a",
  "--dsw-alias-illustration-surface": "#edf0f4",
};
for (const [name, value] of Object.entries(GREEN_NATIVE_ACCENTS)) {
  const actual = name in GREEN_THEME_VALUES ? GREEN_THEME_VALUES[name] : GREEN_ENHANCEMENT_VALUES[name];
  assert.equal(actual, value, name);
}

assert.equal(GREEN_THEME_VALUES['--dsw-alias-bg-base'], '#e7ece7');
assert.equal(GREEN_THEME_VALUES['--dsw-alias-bg-layer-1'], '#eeeeee');
assert.equal(GREEN_THEME_VALUES['--dsw-alias-bg-layer-2'], '#e1eae1');
assert.equal(GREEN_THEME_VALUES['--dsw-specific-sidebar-fill'], '#dde8de');
assert.equal(GREEN_THEME_VALUES['--dsw-alias-card-fill'], '#dce7db');
assert.equal(GREEN_THEME_VALUES['--dsw-alias-settings-card-fill'], '#eeeeee');
assert.equal(GREEN_THEME_VALUES['--dsw-specific-input-major'], '#eeeeee');
assert.equal(GREEN_THEME_VALUES['--dsw-alias-border-l2'], '#c8dac8');
assert.equal(GREEN_THEME_VALUES['--dsw-alias-label-primary'], '#0d180e');
assert.equal(GREEN_THEME_VALUES['--dsw-alias-brand-primary'], '#0f1115');
assert.equal(GREEN_THEME_VALUES['--dsw-alias-brand-primary-invert'], '#0f1115');
assert.equal(GREEN_THEME_VALUES['--dsw-alias-brand-primary-new-colorprimary-new-color'], '#4176e6');
assert.equal(GREEN_THEME_VALUES['--dsw-alias-link'], '#4176e6');
assert.equal(GREEN_THEME_VALUES['--dsw-alias-state-business-primary'], '#4176e6');
assert.equal(GREEN_THEME_VALUES['--dsw-specific-bubble'], '#d3e2d3');
assert.equal(GREEN_THEME_VALUES['--dsw-specific-bubble-highlight'], '#c8dac8');
assert.equal(GREEN_THEME_VALUES['--dsw-alias-button-info-fill'], '#4176e6');
assert.equal(GREEN_THEME_VALUES['--dsw-alias-button-info-hover'], '#7aaaff');
assert.equal(GREEN_THEME_VALUES['--dsw-alias-button-ghost-active-fill'], '#ebeef2');
assert.equal(GREEN_THEME_VALUES['--dsw-alias-appearance-selected-fill'], '#ebeef2');
assert.equal(GREEN_THEME_VALUES['--dsw-alias-border-selected'], '#adb2b8');
assert.equal(GREEN_THEME_VALUES['--dsw-alias-bg-document-selection'], 'color-mix(in srgb, #3b82f6 40%, transparent)');
assert.equal(GREEN_THEME_VALUES['--dsw-alias-label-deep-diving'], 'color-mix(in srgb, #4176e6 70%, #172554)');
assert.equal(GREEN_THEME_VALUES['--dsw-alias-chart-messages'], '#4d93f8');
assert.equal(GREEN_THEME_VALUES['--dsw-alias-chart-tools'], '#a78bfa');
assert.equal(GREEN_THEME_VALUES['--dsw-alias-toast-action'], '#7aaaff');
assert.equal(GREEN_THEME_VALUES['--dsw-alias-illustration-surface'], '#edf0f4');
assert.equal(GREEN_THEME_VALUES['--shiki-token-function'], '#6741d9');
assert.equal(GREEN_THEME_VALUES['--shiki-token-link'], '#1971c2');
assert.equal(GREEN_THEME_VALUES['--dsh-np-selected-fill'], '#26314824');
assert.equal(GREEN_THEME_VALUES['--dsh-np-selection-fill'], 'color-mix(in srgb, #3b82f6 40%, transparent)');
assert.equal(GREEN_THEME_VALUES['--dsh-np-selection-ink'], '#0f1115');
assert.equal(GREEN_ENHANCEMENT_VALUES['--np-quote-bar'], '#4176e6');
assert.equal(GREEN_ENHANCEMENT_VALUES['--np-hairline'], 'color-mix(in srgb, #4176e6 22%, transparent)');
assert.equal(GREEN_ENHANCEMENT_VALUES['--np-rule'], 'color-mix(in srgb, #4176e6 30%, transparent)');
assert.equal(GREEN_ENHANCEMENT_VALUES['--dsh-np-changed-tile-border'], 'color-mix(in srgb, #4176e6 26%, transparent)');
assert.equal(GREEN_ENHANCEMENT_VALUES['--dsh-np-bubble-ink'], '#0d180e');
assert.equal(GREEN_ENHANCEMENT_VALUES['--dsh-np-bubble-muted'], '#4b5a4b');
assert.equal(GREEN_ENHANCEMENT_VALUES['--dsh-np-bubble-border'], 'rgb(47 94 51 / 20%)');
assert.equal(GREEN_ENHANCEMENT_VALUES['--dsh-np-bubble-shadow'], '0 1px 2px rgb(31 42 30 / 6%)');
assert.equal(GREEN_ENHANCEMENT_VALUES['--dsh-np-question-divider'], '#0000000a');
assert.equal(GREEN_THEME_VALUES['--dsw-alias-markdown-code-block'], '#dce7db');
assert.equal(GREEN_THEME_VALUES['--dsw-alias-markdown-inline-code'], '#dfe3df');
assert.equal(GREEN_THEME_VALUES['--dsw-alias-state-error-primary'], '#b3261e');
assert.equal(GREEN_THEME_VALUES['--dsw-alias-state-warn-primary'], '#c27414');
assert.equal(GREEN_THEME_VALUES['--dsw-alias-state-success-primary'], '#0d7a41');
assert.equal(GREEN_ENHANCEMENT_VALUES['--np-panel-fill'], '#dce7db');
assert.equal('--dsw-alias-markdown-inline-code' in WARM_THEME_VALUES, false, 'warm keeps its original inline-code value');
assert.equal('--dsw-focus-ring-color' in GREEN_THEME_VALUES, false, 'native has no focus-ring token to restore');
for (const name of ['--dsw-specific-sidebar-tint', '--dsw-specific-sidebar-wash-top', '--dsw-specific-sidebar-wash-top-clear']) {
  assert.equal(name in GREEN_DARWIN_THEME_VALUES, false, name);
}
assert.equal(Object.keys(GREEN_THEME_VALUES).length, 149);
assert.equal(Object.keys(GREEN_ENHANCEMENT_VALUES).length, 28);
assert.equal(Object.keys(GREEN_DARWIN_THEME_VALUES).length, 5);
const green = greenThemeTokens(undefined);
assert.deepEqual(green['--dsw-alias-bg-base'], { light: '#e7ece7', dark: '#e7ece7' });
assert.equal(Object.keys(green).length, 177, 'green keeps the warm token count after accent deletion');
assert.equal(green['--dsh-np-body-fill'].light, '#e7ece7');
assert.equal(greenThemeTokens('darwin')['--dsw-specific-menu'].light, 'rgb(233 237 234 / 95%)');
assert.equal(greenThemeTokens(undefined)['--dsw-specific-menu'].light, 'var(--dsw-menu-surface-fill)');
assert.ok(Object.keys(green).every((name) => name.startsWith('--')));
assert.ok(Object.values(green).every((pair) => pair.light === pair.dark));
assert.equal(green['--dsw-alias-bg-base'].light, '#e7ece7');
assert.equal(green['--dsw-alias-bg-layer-1'].light, '#eeeeee');

assert.ok(ENHANCEMENT_THEME.includes('border-bottom: none;'));
assert.ok(ENHANCEMENT_THEME.includes("[data-native-plus='on'][data-np-headings]"));
assert.ok(ENHANCEMENT_THEME.includes("[data-native-plus='on'][data-np-tables]"));
for (const attribute of ['data-np-bubbles', 'data-np-question-reply', 'data-np-process-activity', 'data-np-settings-nav']) {
  assert.ok(ENHANCEMENT_THEME.includes(attribute), attribute);
}
assert.ok(!ENHANCEMENT_THEME.includes('data-np-cards'));
assert.ok(!ENHANCEMENT_THEME.includes('data-np-focus-ring'));
assert.ok(!ENHANCEMENT_THEME.includes('--dsh-np-focus-ring'));
assert.ok(!ENHANCEMENT_THEME.includes('data-np-selected-state'));
assert.ok(!ENHANCEMENT_THEME.includes('data-np-selection'));
assert.ok(!ENHANCEMENT_THEME.includes('::selection'));
assert.ok(THEME_COLOR_CSS.includes('html[data-dsh-theme] body:not([data-ds-dark-theme])::selection'));
assert.ok(THEME_COLOR_CSS.includes('[data-row-key][role=\'treeitem\'][aria-selected=\'true\']'));
assert.ok(THEME_COLOR_CSS.includes('[data-conversation-tabs] [role=\'tab\'][aria-selected=\'true\']'));
assert.ok(THEME_COLOR_CSS.includes("html[data-dsh-theme][data-np-header-tabs] body:not([data-ds-dark-theme]) [data-conversation-tabs] [role='tab'][aria-selected='true']"));
assert.equal(THEME_COLOR_CSS.includes("html[data-dsh-theme] body:not([data-ds-dark-theme]) [data-conversation-tabs]"), false);
assert.ok(THEME_COLOR_CSS.includes('--dsh-np-selected-fill: var(--dsw-alias-interactive-bg-hover-accent);'));
assert.ok(THEME_COLOR_CSS.includes('--dsh-np-selection-fill: var(--dsw-alias-bg-document-selection);'));
assert.ok(THEME_COLOR_CSS.includes('--dsh-np-selection-ink: var(--dsw-alias-label-primary);'));
assert.ok(!('--dsh-np-selected-fill' in WARM_ENHANCEMENT_VALUES), 'native fallback stays outside the warm-only token set');
assert.ok(!THEME_COLOR_CSS.includes('data-native-plus'));
assert.ok(!THEME_COLOR_CSS.includes('data-np-selected-state'));
assert.ok(!ENHANCEMENT_THEME.includes('data-np-markdown'));
assert.ok(!ENHANCEMENT_THEME.includes("[role='switch']"), 'global role=switch override must stay removed');
for (const deadHash of ['.ve6bba_', '.hz8-rW_', '.Cv2Uha_', '.uV2eYG_']) {
  assert.ok(!ENHANCEMENT_THEME.includes(deadHash), `dead hash selector removed: ${deadHash}`);
}
assert.ok(ENHANCEMENT_THEME.includes(':is([data-message-bubble], [data-question-reply] > [class*=\'_bubbleWidth\'] > div)'));
assert.ok(ENHANCEMENT_THEME.includes("[class*='_header'] [class*='_title']:not([class*='_titles'])"));
assert.ok(ENHANCEMENT_THEME.includes(":is([class*='_row'], [class*='_path']) { color: var(--dsh-np-changed-ink);}"));
assert.ok(ENHANCEMENT_THEME.includes("[class*='_row']:hover { background-color: var(--dsh-np-changed-hover);}"));
assert.ok(ENHANCEMENT_THEME.includes("[class*='_tile'] { border-color: var(--dsh-np-changed-tile-border);"));
assert.ok(ENHANCEMENT_THEME.includes("[class*='_added'] { color: var(--dsh-np-added-ink);}"));
assert.ok(ENHANCEMENT_THEME.includes("[class*='_toggle']:hover { color: var(--dsw-alias-link);}"));
assert.ok(ENHANCEMENT_THEME.includes("[data-code-block-banner] :is([data-text-interaction-exclude], [class*='_language']) { color: inherit;}"));
assert.ok(ENHANCEMENT_THEME.includes('border: 0; background-color: var(--dsh-np-body-fill, var(--dsw-alias-bg-layer-1));}'));
assert.ok(!ENHANCEMENT_THEME.includes("data-native-plus='on'] body:not([data-ds-dark-theme]) [role='switch']"));
assert.ok(ENHANCEMENT_THEME.includes('--dsh-np-bubble-ink: var(--dsw-alias-label-primary);'));
assert.ok(!ENHANCEMENT_THEME.includes('--dsh-warm-'));
assert.ok(!ENHANCEMENT_THEME.includes('data-np-inline-'));
assert.ok(!ENHANCEMENT_THEME.includes('--dsh-np-inline-'));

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
for (const [ink, min, paper = 'dsw-alias-bg-base'] of [
  ['dsw-alias-label-primary', 17], ['dsw-alias-label-secondary', 10], ['dsw-alias-label-tertiary', 7],
  ['dsw-alias-link', 7], ['dsh-np-bubble-ink', 12, 'dsw-specific-bubble'], ['dsh-np-added-ink', 6, 'dsw-alias-bg-layer-1'],
]) {
  const a = luminance(all[`--${ink}`]);
  const b = luminance(all[`--${paper}`]);
  assert.notEqual(a, null, `missing luminance for ${ink}`);
  assert.notEqual(b, null, `missing luminance for ${paper}`);
  assert.ok((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= min, ink);
}
const greenAll = { ...GREEN_THEME_VALUES, ...GREEN_ENHANCEMENT_VALUES };
for (const [ink, min, paper = 'dsw-alias-bg-base'] of [
  ['dsw-alias-label-primary', 15], ['dsw-alias-label-secondary', 8.5], ['dsw-alias-label-tertiary', 6],
  ['dsw-alias-brand-primary', 5],
  ['dsw-alias-label-primary-foreground', 6, 'dsw-alias-button-primary-fill'],
  ['dsh-np-bubble-ink', 12, 'dsw-specific-bubble'],
]) {
  const a = luminance(greenAll[`--${ink}`]);
  const b = luminance(greenAll[`--${paper}`]);
  assert.notEqual(a, null, `missing luminance for ${ink}`);
  assert.notEqual(b, null, `missing luminance for ${paper}`);
  assert.ok((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) >= min, ink);
}
const headerCss = readFileSync(new URL('../src/client/conversation/styles/header.css', import.meta.url), 'utf8');
assert.ok(headerCss.includes('@container native-plus-conversation (min-width: 520px)'));
assert.ok(headerCss.includes('html[data-dsh-theme][data-np-header-tabs]'));
assert.equal(headerCss.includes('data-native-plus'), false);
const markdownCss = readFileSync(new URL('../src/client/conversation/styles/markdown.css', import.meta.url), 'utf8');
assert.match(markdownCss, /:has\(> table\) \{[^}]*background: var\(--np-table-head\);/);
assert.match(markdownCss, /& :where\(tbody\) \{[^}]*background: var\(--dsh-np-body-fill, var\(--dsw-alias-bg-layer-1\)\);/);
const typographyCss = readFileSync(new URL('../src/client/conversation/styles/typography.css', import.meta.url), 'utf8');
assert.ok(typographyCss.includes("[data-native-plus='on'][data-np-typography]"));
assert.ok(typographyCss.includes('line-height: 1.8;'));
assert.ok(typographyCss.includes('font-size: calc(var(--dsh-content-font-size, 14px) * 1.6)'));
assert.ok(typographyCss.includes('--dsh-np-typography-unit: calc(var(--dsh-content-font-size, 14px) / 14)'));
assert.ok(typographyCss.includes('margin-inline-start: calc(20 * var(--dsh-np-typography-unit))'));
assert.equal(typographyCss.includes('margin-inline-start: calc(30 * var(--dsh-np-typography-unit))'), false);
assert.ok(typographyCss.includes('font-weight: 600;'));
assert.equal(typographyCss.includes('--dsh-chat-user-width'), false);
assert.equal(typographyCss.includes('font-family: ui-sans-serif, -apple-system'), false);
assert.ok(typographyCss.includes('text-autospace: no-autospace;'));
assert.ok(typographyCss.includes('display: inline;'));
assert.ok(typographyCss.includes('font-family: var(--dsh-claude-font-code, var(--ds-font-family-code, ui-monospace'));
assert.ok(typographyCss.includes('padding: 0.15em 0.3em;'));
console.log('test-stylesheet: PASS');
