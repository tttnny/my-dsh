import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { ENHANCEMENT_THEME, FONT_APPLICATION_CSS, FONT_ATTRIBUTE, FONT_FACE_CSS, OBSIDIAN_FONT_STACKS, THEME_COLOR_CSS, fontTokenOverrides, obsidianFontTokenOverrides, parseFontList, preloadFiles, resolveFontStacks } from '../src/client/stylesheet.ts';
import { WARM_ENHANCEMENT_VALUES, WARM_THEME_VALUES, warmThemeTokens } from '../src/client/warm-theme.ts';
import { DEFAULT_THEME_CONFIG, normalizeThemeConfig } from '../src/shared/config.ts';
import { FONT_FAMILY, FONT_SPECS, FONTS_PATH } from '../src/shared/fonts.ts';

const serif = `'${FONT_FAMILY.serif}'`;
const sans = `'${FONT_FAMILY.sans}'`;
const mono = `'${FONT_FAMILY.mono}'`;
const cjkSerif = `'${FONT_FAMILY.cjkSerif}'`;
const cjkSans = `'${FONT_FAMILY.cjkSans}'`;

assert.deepEqual(DEFAULT_THEME_CONFIG, {
  palette: 'warm', fontPreset: 'obsidian', markdown: true, typography: true,
  headings: true, quotes: true, tables: true, codeBlocks: true,
  rules: true, images: true, changedFiles: true, presentedFiles: true,
  bubbles: true, questionReply: true, processActivity: true, cards: true,
  headerTabs: true, settingsNav: true,
  workspaceActivity: true, hoverPreview: true,
});
assert.deepEqual(normalizeThemeConfig(undefined), DEFAULT_THEME_CONFIG);
assert.deepEqual(normalizeThemeConfig({ fontPreset: 'claude', markdown: 'no', extra: true }), { ...DEFAULT_THEME_CONFIG, fontPreset: 'claude' });
assert.equal(normalizeThemeConfig({ fontPreset: 'obsidian', fonts: true }).fontPreset, 'obsidian');
assert.equal(normalizeThemeConfig({ fontPreset: 'native' }).fontPreset, 'native');
assert.equal(normalizeThemeConfig({ fontPreset: 'bogus' }).fontPreset, 'obsidian');
assert.equal(normalizeThemeConfig({ headings: false }).headings, false);
assert.equal(normalizeThemeConfig({ headerTabs: false }).headerTabs, false);
assert.equal(normalizeThemeConfig({ headings: 'no' }).headings, true);
assert.equal('inlineCode' in normalizeThemeConfig({ inlineCode: true }), false, 'removed field stays out of the config');
assert.equal(normalizeThemeConfig({ palette: 'native' }).palette, 'native');
assert.equal(normalizeThemeConfig({ palette: 'bogus' }).palette, 'warm');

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
const obsidianTokens = obsidianFontTokenOverrides();
assert.equal(obsidianTokens['--dsh-claude-font-prose'].light, OBSIDIAN_FONT_STACKS.prose);
assert.equal(obsidianTokens['--dsh-claude-font-code'].dark, OBSIDIAN_FONT_STACKS.code);
assert.ok(OBSIDIAN_FONT_STACKS.prose.startsWith('ui-sans-serif, -apple-system'));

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
assert.deepEqual(preloadFiles({ fontPreset: 'obsidian' }), []);
assert.deepEqual(preloadFiles({ fontPreset: 'claude' }), ['AnthropicSerifWebText.ttf', 'AnthropicSansWebText.ttf', 'AnthropicMonoWeb.ttf']);

assert.equal(WARM_THEME_VALUES['--dsw-alias-bg-base'], '#faf9f6');
assert.equal(WARM_THEME_VALUES['--dsw-alias-brand-primary'], '#1d4bb3');
assert.equal(WARM_THEME_VALUES['--dsw-alias-button-primary-fill'], '#242321');
assert.equal(WARM_ENHANCEMENT_VALUES['--dsh-np-bubble-ink'], '#14294e');
assert.equal(WARM_THEME_VALUES['--dsh-np-selected-fill'], 'rgb(29 75 179 / 11%)');
assert.equal(WARM_THEME_VALUES['--dsh-np-selection-fill'], '#c5d7fb');
const warm = warmThemeTokens(undefined);
assert.deepEqual(warm['--dsw-alias-bg-base'], { light: '#faf9f6', dark: '#faf9f6' });
assert.equal(Object.keys(warm).length, 177, 'one token per unique key after dedupe');
assert.equal(warm['--dsh-np-body-fill'].light, '#faf9f6');
assert.equal(warmThemeTokens('darwin')['--dsw-specific-menu'].light, 'rgb(252 252 250 / 95%)');
assert.equal(warmThemeTokens(undefined)['--dsw-specific-menu'].light, 'var(--dsw-menu-surface-fill)');
assert.ok(Object.keys(warm).every((name) => name.startsWith('--')));
assert.ok(Object.values(warm).every((pair) => pair.light === pair.dark));

assert.ok(ENHANCEMENT_THEME.includes('border-bottom: none;'));
assert.ok(ENHANCEMENT_THEME.includes("[data-native-plus='on'][data-np-headings]"));
assert.ok(ENHANCEMENT_THEME.includes("[data-native-plus='on'][data-np-tables]"));
for (const attribute of ['data-np-bubbles', 'data-np-question-reply', 'data-np-process-activity', 'data-np-cards', 'data-np-settings-nav']) {
  assert.ok(ENHANCEMENT_THEME.includes(attribute), attribute);
}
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
assert.ok(ENHANCEMENT_THEME.includes("html[data-dsh-theme] [role='switch'][aria-checked='true'] { background-color: #000000;}"));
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