import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { buildStylesheet, parseFontList, preloadFiles, resolveFontStacks, WARM_THEME } from '../src/client/stylesheet.ts';
import { DEFAULT_THEME_CONFIG, normalizeThemeConfig } from '../src/shared/config.ts';
import { FONT_FAMILY, FONT_SPECS, FONTS_PATH } from '../src/shared/fonts.ts';

const serif = `'${FONT_FAMILY.serif}'`;
const sans = `'${FONT_FAMILY.sans}'`;
const mono = `'${FONT_FAMILY.mono}'`;
const cjkSerif = `'${FONT_FAMILY.cjkSerif}'`;
const cjkSans = `'${FONT_FAMILY.cjkSans}'`;


assert.deepEqual(DEFAULT_THEME_CONFIG, { warm: true, fonts: false, serif: true, sans: true, mono: true, preload: true });
assert.deepEqual(normalizeThemeConfig(undefined), DEFAULT_THEME_CONFIG);
assert.deepEqual(normalizeThemeConfig({ serif: false, sans: 'no', extra: true }), {
  warm: true, fonts: false, serif: false, sans: true, mono: true, preload: true,
});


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
  assert.ok(stacks.prose.indexOf("'Inter'") < stacks.prose.indexOf(serif), 'specific before bundled serif');
  assert.ok(stacks.prose.indexOf(cjkSerif) < stacks.prose.indexOf(generic), 'generic after Noto Serif');
  assert.ok(stacks.ui.indexOf(cjkSans) < stacks.ui.indexOf(generic), 'generic after Noto Sans');
}


assert.equal(
  resolveFontStacks({ text: 'sans-serif' }).prose,
  `${serif}, ${cjkSerif}, sans-serif`,
);


assert.equal(
  resolveFontStacks({ text: 'Inter, sans-serif, "Noto Sans"' }).prose,
  `'Inter', 'Noto Sans', ${serif}, ${cjkSerif}, sans-serif`,
);


assert.equal(
  resolveFontStacks({ code: '"Fira Code", monospace' }).code,
  `'Fira Code', ${mono}, ${cjkSans}, monospace`,
);


assert.equal(parseFontList('"Foo, Bar", serif').specific[0], "'Foo, Bar'");
assert.equal(parseFontList('"Inter", BlinkMacSystemFont').generic[0], 'BlinkMacSystemFont');
assert.equal(
  resolveFontStacks({ text: '"Foo, Bar", Inter, Inter, serif' }).prose,
  `'Foo, Bar', 'Inter', ${serif}, ${cjkSerif}, serif`,
);
assert.equal(
  parseFontList('"Inter\\"; body{color:red}", serif').specific[0],
  "'Inter; body{color:red}'",
);
assert.deepEqual(parseFontList(' , , '), { specific: [], generic: [] });

const css = buildStylesheet(undefined, {});
assert.equal((css.match(/@font-face/g) ?? []).length, FONT_SPECS.length);
assert.equal((css.match(/@font-face/g) ?? []).length, 8);
assert.equal((css.match(/unicode-range:/g) ?? []).length, 5);
assert.equal((css.match(/font-weight: 400 500;/g) ?? []).length, 1);
assert.equal((css.match(/font-weight: 500;/g) ?? []).length, 1);
assert.equal((css.match(/font-weight: 600 900;/g) ?? []).length, 2);
for (const spec of FONT_SPECS) {
  assert.ok(css.includes(`url('${FONTS_PATH.slice(1)}${spec.file}') format('${spec.format}')`), spec.file);
}
assert.ok(css.includes(`font-family: '${FONT_FAMILY.cjkSerif}'`));
assert.ok(css.includes(`font-family: '${FONT_FAMILY.cjkSans}'`));
assert.ok(css.includes('--dsh-claude-font-prose: ' + `${serif}, ${cjkSerif}, var(--dsh-font-family-text-default, serif);`));
assert.ok(css.includes('--dsh-claude-font-ui: ' + `${sans}, ${cjkSans}, var(--dsh-font-family-text-default, sans-serif);`));
assert.ok(css.includes('--dsh-claude-font-code: ' + `${mono}, ${cjkSans}, var(--dsh-font-family-code-default, monospace);`));
assert.ok(css.includes('--dsw-font-family: var(--dsh-claude-font-ui);'));
assert.ok(css.includes('--ds-font-family-code: var(--dsh-claude-font-code);'));
assert.ok(css.includes('--dsw-font-mono: var(--dsh-claude-font-code);'));

assert.ok(!css.includes('--dsh-font-mono'));
assert.ok(!css.includes('var(--dsh-font-family-text,'));
assert.ok(!css.includes('var(--dsh-font-family-code,'));
assert.ok(!css.includes('-webkit-text-stroke'));
for (const primary of [serif, sans, mono]) {
  for (const stack of Object.values(resolveFontStacks({}))) {
    if (stack.includes(primary)) {
      assert.equal(stack.split(primary).length - 1, 1, `${primary} appears once in ${stack}`);
    }
  }
}
const scoped = 'html[data-dsh-theme] body';
const markdown = `${scoped} [data-chat-flow-kind='assistant-step'] :is(.markdown, [class*='_markdown'])`;
assert.ok(css.includes(`${markdown},\n${markdown} :is(h1, h2, h3, h4, h5, h6, th, td),`));
assert.ok(css.includes(`${scoped} [data-phase='hero'] :is(.titleGroup, [class*='_titleGroup'])`));
assert.ok(css.includes(`${scoped} [data-composer-input] {\n  font-family: var(--dsh-claude-font-ui);`));


const noSerif = buildStylesheet({ serif: false }, {});
assert.ok(!noSerif.includes(FONT_FAMILY.serif));
assert.ok(!noSerif.includes(FONT_FAMILY.cjkSerif));
assert.ok(!noSerif.includes('--dsh-claude-font-prose'));
assert.ok(!noSerif.includes("[data-phase='hero']"));
assert.ok(!noSerif.includes("[data-chat-flow-kind='assistant-step']"));
assert.equal((noSerif.match(/@font-face/g) ?? []).length, 5);
assert.ok(noSerif.includes(FONT_FAMILY.sans));
assert.ok(noSerif.includes(FONT_FAMILY.mono));

const noSans = buildStylesheet({ sans: false }, {});
assert.ok(!noSans.includes(FONT_FAMILY.sans));
assert.ok(!noSans.includes('--dsh-claude-font-ui'));
assert.ok(!noSans.includes('--dsw-font-family:'));
assert.ok(!noSans.includes('[data-composer-input]'));
assert.ok(noSans.includes(FONT_FAMILY.cjkSans), 'mono still needs Noto Sans SC');
assert.equal((noSans.match(/@font-face/g) ?? []).length, 7);

const noMono = buildStylesheet({ mono: false }, {});
assert.ok(!noMono.includes(FONT_FAMILY.mono));
assert.ok(!noMono.includes('--dsh-claude-font-code'));
assert.ok(!noMono.includes('--ds-font-family-code'));
assert.ok(!noMono.includes('--dsw-font-mono'));
assert.ok(noMono.includes(FONT_FAMILY.cjkSans), 'sans still needs Noto Sans SC');
assert.equal((noMono.match(/@font-face/g) ?? []).length, 7);

const onlySerif = buildStylesheet({ sans: false, mono: false }, {});
assert.ok(!onlySerif.includes(FONT_FAMILY.cjkSans));
assert.equal((onlySerif.match(/@font-face/g) ?? []).length, 3);

assert.equal(buildStylesheet({ serif: false, sans: false, mono: false }, {}), '');


assert.deepEqual(preloadFiles(undefined), [
  'AnthropicSerifWebText.ttf',
  'AnthropicSansWebText.ttf',
  'AnthropicMonoWeb.ttf',
]);
assert.deepEqual(preloadFiles({ preload: false }), []);
assert.deepEqual(preloadFiles({ serif: false }), ['AnthropicSansWebText.ttf', 'AnthropicMonoWeb.ttf']);
assert.deepEqual(preloadFiles({ sans: false }), ['AnthropicSerifWebText.ttf', 'AnthropicMonoWeb.ttf']);
assert.deepEqual(preloadFiles({ mono: false }), ['AnthropicSerifWebText.ttf', 'AnthropicSansWebText.ttf']);
assert.deepEqual(preloadFiles({ serif: false, sans: false, mono: false }), []);

assert.ok(WARM_THEME.includes('html[data-dsh-theme] body:not([data-ds-dark-theme]) {'));
assert.ok(WARM_THEME.includes('--dsw-alias-bg-base: #f9f8f7;'));
assert.ok(WARM_THEME.includes('--dsw-specific-sidebar-fill: #f4f3f1;'));
assert.ok(WARM_THEME.includes('--dsw-alias-bg-layer-1: #fefefd;'));
assert.ok(WARM_THEME.includes('--dsw-alias-bg-layer-2: #f6f5f2;'));
assert.ok(WARM_THEME.includes('--dsw-alias-brand-primary: #3b6fde;'));
assert.ok(WARM_THEME.includes('--dsw-alias-button-primary-fill: #242321;'));
assert.ok(WARM_THEME.includes('--dsw-alias-state-business-primary: #4176e6;'));
assert.ok(WARM_THEME.includes('--dsw-alias-link: #3263d1;'));
assert.ok(WARM_THEME.includes('--dsw-alias-markdown-code-block: #f4f2ee;'));
assert.ok(WARM_THEME.includes('--dsw-alias-markdown-code-block-banner: #ece9e3;'));
assert.ok(WARM_THEME.includes('--dsw-alias-markdown-inline-code: #eeece7;'));
assert.ok(WARM_THEME.includes('--np-panel-fill: #f2f0ec;'));
assert.ok(WARM_THEME.includes('--np-quote-bar: #4176e6;'));
assert.ok(WARM_THEME.includes('--dsw-specific-bubble: #e2ecfc;'));
assert.ok(WARM_THEME.includes("html[data-dsh-theme][data-platform='darwin'] body:not([data-ds-dark-theme])"));
for (const block of WARM_THEME.split('}').map((s) => s.trim()).filter(Boolean)) {
  const selector = block.slice(0, block.indexOf('{')).trim();
  assert.ok(selector.includes('body:not([data-ds-dark-theme])'), `warm rule must exclude dark mode: ${selector}`);
}

const headerCss = readFileSync(new URL('../src/client/conversation/styles/header.css', import.meta.url), 'utf8');
const orderOf = (marker) => {
  const idx = headerCss.indexOf(marker);
  assert.notEqual(idx, -1, `missing header rule: ${marker}`);
  const match = headerCss.slice(idx, headerCss.indexOf('}', idx)).match(/order:\s*(\d+);/);
  assert.ok(match, `missing order in rule: ${marker}`);
  return Number(match[1]);
};
assert.deepEqual([
  orderOf('> div:has(> nav)'),
  orderOf("[data-slot-factory='contextMenu.button'] > [data-context-menu-trigger]"),
  orderOf('> div:has(> [data-conversation-tabs])'),
  orderOf("[data-slot='conversation.session.header.utilities'] > [data-slot-item] > *"),
  orderOf('> div > [data-conversation-header-corner]'),
], [1, 2, 3, 4, 5], 'header order must be title -> more -> tabs -> utilities -> corner');

console.log('test-stylesheet: PASS');
