import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { JSDOM } from 'jsdom';

const require = createRequire(import.meta.url);
const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
const PKG = '@lynn123411/dsh-native-plus';

const failures = [];
const check = (label, ok, detail) => {
  if (ok) console.log('  ok   ' + label);
  else {
    console.error('  FAIL ' + label + (detail === undefined ? '' : ' — ' + detail));
    failures.push(label);
  }
};

const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { url: 'http://localhost/' });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.HTMLElement = dom.window.HTMLElement;

const { act, createElement, useSyncExternalStore } = require('react');
const { createRoot } = require('react-dom/client');
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const snapshotStore = (initial) => {
  let value = initial;
  const listeners = new Set();
  return {
    getSnapshot: () => value,
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    set(next) { value = next; for (const fn of listeners) fn(); },
  };
};
const primitivesStub = {
  SettingsForm: ({ children }) => children,
  SettingsValueField: ({ label }) => createElement('label', null, label),
  SettingsSecretField: ({ label }) => createElement('label', null, label),
  settingsTextField: field => ({ field }),
  SettingsFormModel: class {
    constructor(scope) { this.scope = scope; }
    bind(project) { return snapshotStore(project()); }
    shell() { return { writable: true, available: true }; }
    field(name) { return { text: this.scope.getSnapshot().value[name] ?? '' }; }
    actions() { return { discard() {} }; }
    dispose() {}
  },
  __esModule: true,
  Button: ({ size, ...props }) => createElement('button', props),
  Switch: ({ checked, disabled, label, describedBy, onChange }) => createElement('button', {
    'aria-label': label, 'aria-describedby': describedBy, 'aria-checked': checked, role: 'switch', disabled,
    onClick: () => onChange(!checked),
  }),
  MarkdownText: ({ text }) => createElement('div', { 'data-test-markdown': text }),
};

let exported;
const requires = [];
window.__ModuleLoader__ = {
  load: ({ id, factory }) => {
    requires.push(id);
    exported = factory((spec) => {
      if (spec === 'react') return require('react');
      if (spec === 'react/jsx-runtime') return require('react/jsx-runtime');
      if (spec === 'react-dom') return require('react-dom');
      if (spec === '@deepseek-ai/dsh-client-ui-primitives' || spec === '@deepseek-ai/dsh-client-ui-primitives/client') return primitivesStub;
      if (spec === '@deepseek-ai/dsh-client-store') return { createSnapshotStore: snapshotStore };
      if (spec === 'zod') return {};
      throw new Error('module table miss: ' + spec);
    });
  },
};

function fakeForm(initial) {
  let snapshot = { status: 'ready', value: { ...initial }, writable: true, revision: 1 };
  const listeners = new Set();
  const writes = [];
  return {
    writes,
    getSnapshot: () => snapshot,
    subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    async set(field, value) {
      writes.push(['set', field, value]);
      const response = this.responses.shift();
      if (response instanceof Error) throw response;
      if (response === false) return false;
      snapshot = { ...snapshot, value: { ...snapshot.value, [field]: value }, revision: snapshot.revision + 1 };
      for (const listener of listeners) listener();
      return true;
    },
    responses: [],
    async mutate(ops) {
      writes.push(['mutate', ops]);
      const next = { ...snapshot.value };
      for (const entry of ops) {
        if (entry.op === 'set') next[entry.path[0]] = entry.value;
        else delete next[entry.path[0]];
      }
      snapshot = { ...snapshot, value: next, revision: snapshot.revision + 1 };
      for (const listener of listeners) listener();
      return true;
    },
    push(next) {
      snapshot = { ...snapshot, value: { ...snapshot.value, ...next }, revision: snapshot.revision + 1 };
      for (const listener of listeners) listener();
    },
  };
}

const form = fakeForm({});
const served = new Set(['dsh-native-plus', 'native-plus-cot-translation']);
const localeRegistrations = [];
const slotRegistrations = [];
const injectCalls = [];
const paletteLayers = [];
const errors = [];

function services() {
  return {
    configForms: {
      get: () => form,
      whileServed: (names, register) => names.some(name => served.has(name)) ? register(served) : () => {},
    },
    slots: {
      inject: (slot, register) => {
        injectCalls.push(slot);
        try {
          const dispose = register();
          return typeof dispose === 'function' ? dispose : () => {};
        } catch (error) {
          errors.push('slots.inject(' + slot + ') threw: ' + error?.message);
          return () => {};
        }
      },
      register: (options) => { slotRegistrations.push(options); return () => {}; },
    },
    locale: {
      register: (namespace, dictionaries) => {
        localeRegistrations.push({ namespace, dictionaries });
        return () => {};
      },
    },
    theme: {
      overrideTokens: (sourceName, tokens) => {
        paletteLayers.push({ source: sourceName, tokens });
        return () => {};
      },
    },
  };
}

function makeCtx(label, declared = [], effects = []) {
  const table = services();
  const base = {
    label,
    effects,
    effect: (fn) => { const dispose = fn(); if (typeof dispose === 'function') effects.push(dispose); return () => {}; },
    on: () => () => {},
    get: (name) => table[name],
  };
  return new Proxy(base, {
    get(target, prop) {
      if (typeof prop === 'symbol' || prop === 'then') return undefined;
      if (prop in target) return target[prop];
      if (declared.includes(prop)) return table[prop];
      throw new Error('cannot get property "' + prop + '" without inject');
    },
  });
}

await import(join(root, 'lib/client.js') + '?smoke=' + Date.now());

check('bundle 以包 id 自注册', requires[0] === PKG, String(requires[0]));
check('导出 name / apply / inject', exported?.name === PKG && typeof exported?.apply === 'function' && Array.isArray(exported?.inject));
check(
  'inject 写的就是它真正读的服务（不声明 theme）',
  JSON.stringify([...exported.inject].sort()) === '["configForms","locale","slots"]',
  JSON.stringify(exported.inject),
);

try {
  makeCtx('teeth').locale;
  check('守卫拒绝未声明的服务读取', false);
} catch (error) {
  check('守卫拒绝未声明的服务读取', /cannot get property "locale" without inject/.test(error.message));
}

const rootElement = document.documentElement;
const ctx = makeCtx('root', exported.inject ?? []);
try {
  exported.apply(ctx);
  check('apply() 过得了 inject 守卫', true);
} catch (error) {
  check('apply() 过得了 inject 守卫', false, error.message);
}
check('apply 期间没有接线错误', errors.length === 0, errors.join('; '));

const styleKeys = [...document.head.querySelectorAll('style[data-plugin]')].map((tag) => tag.getAttribute('data-plugin-css'));
check('四张样式表都注入了', styleKeys.length === 4, JSON.stringify(styleKeys));
check(
  '样式表的归属键按「包名/文件名」拼',
  ['tokens.css', 'markdown.css', 'header.css', 'card.css'].every((file) => styleKeys.includes(PKG + '/' + file)),
  JSON.stringify(styleKeys),
);
const pluginTags = [...document.head.querySelectorAll('style')].map((tag) => tag.getAttribute('data-plugin'));
check('每张标签都显示包归属', pluginTags.every((value) => value === PKG), JSON.stringify(pluginTags));

check('根元素带上了开启属性', rootElement.getAttribute('data-native-plus') === 'on', String(rootElement.getAttribute('data-native-plus')));
check('头部标签默认打开', rootElement.getAttribute('data-np-header-tabs') === 'on');
check('标题与列表默认关闭', rootElement.getAttribute('data-np-heading-list') === null);
check('文件改动卡片默认打开', rootElement.getAttribute('data-np-changed-files') === 'on');
check('presented 文件卡片默认打开', rootElement.getAttribute('data-np-presented-files') === 'on');
check('图片描边默认打开', rootElement.getAttribute('data-np-images') === 'on');
check('行内代码加深默认打开', rootElement.getAttribute('data-np-inline-tint') === 'on');
check('行内代码描边默认关闭', rootElement.getAttribute('data-np-inline-stroke') === null);

form.push({ headingList: false });
check('关闭标题与列表只撤掉它自己的属性', rootElement.getAttribute('data-np-heading-list') === null
  && rootElement.getAttribute('data-native-plus') === 'on'
  && rootElement.getAttribute('data-np-quotes') === 'on');
form.push({ headingList: true });
check('重新打开标题与列表恢复属性', rootElement.getAttribute('data-np-heading-list') === 'on');

form.push({ inlineCodeStroke: true });
check('打开描边子项', rootElement.getAttribute('data-np-inline-stroke') === 'on');
form.push({ inlineCode: false });
check('关闭行内代码父项后两个子项都撤掉',
  rootElement.getAttribute('data-np-inline-tint') === null
  && rootElement.getAttribute('data-np-inline-stroke') === null);
form.push({ inlineCode: true, inlineCodeStroke: false });
check('重新打开行内代码后加深回来、描边保持关闭',
  rootElement.getAttribute('data-np-inline-tint') === 'on'
  && rootElement.getAttribute('data-np-inline-stroke') === null);

const MARKDOWN_ATTRIBUTES = [
  'data-np-heading-list',
  'data-np-quotes',
  'data-np-tables',
  'data-np-code',
  'data-np-rules',
  'data-np-changed-files',
  'data-np-presented-files',
  'data-np-inline-tint',
  'data-np-inline-stroke',
];
form.push({ markdown: false });
check('关闭 Markdown 总开关后整组属性撤掉，头部布局与根属性留着',
  MARKDOWN_ATTRIBUTES.every((name) => rootElement.getAttribute(name) === null)
  && rootElement.getAttribute('data-np-header-tabs') === 'on'
  && rootElement.getAttribute('data-native-plus') === 'on');
form.push({ markdown: true });
check('重新打开总开关后各组按各自记忆恢复',
  rootElement.getAttribute('data-np-quotes') === 'on'
  && rootElement.getAttribute('data-np-inline-tint') === 'on'
  && rootElement.getAttribute('data-np-inline-stroke') === null);

check('主题通道一次都没被碰过', paletteLayers.length === 0, paletteLayers.length + ' 层');

check('走插件的 plugins.bundle.config 座位', injectCalls.includes('plugins.bundle.config'), JSON.stringify(injectCalls));
check('注册了一项配置卡片', slotRegistrations.length === 1, String(slotRegistrations.length));
check('卡片的 key 是 bundle 的包名', slotRegistrations[0]?.key === PKG, String(slotRegistrations[0]?.key));
check('卡片声明了自己的词典命名空间', slotRegistrations[0]?.locale === 'nativeplus', String(slotRegistrations[0]?.locale));

const dictionary = localeRegistrations.find((entry) => entry.namespace === 'nativeplus')?.dictionaries;
check('字典注册上了', dictionary !== undefined);
const zhKeys = Object.keys(dictionary?.zh ?? {}).sort();
const enKeys = Object.keys(dictionary?.en ?? {}).sort();
check('zh/en 键集一致且非空', zhKeys.length > 0 && JSON.stringify(zhKeys) === JSON.stringify(enKeys));
check('每条文案都非空', enKeys.every((key) => typeof dictionary.en[key] === 'string' && dictionary.en[key].length > 0));

const cardHost = document.body.appendChild(document.createElement('div'));
const cardRoot = createRoot(cardHost);
const { hooks: { configuration }, setField } = slotRegistrations[0].inject();
await act(async () => {
  cardRoot.render(createElement(exported.NativePlusCard, {
    t: (key) => dictionary.en[key],
    useConfiguration: (select) => select(useSyncExternalStore(configuration.subscribe, configuration.getSnapshot)),
    setField,
  }));
});
const preview = cardHost.querySelector('.dsh-np-preview');
const tint = cardHost.querySelector('[aria-label="Darker grey background"]');
const master = cardHost.querySelector('[aria-label="Markdown enhancement master switch"]');
const translation = cardHost.querySelector(`[aria-label="${dictionary.en['field.thirdPartyTranslation']}"]`);
const groups = [...cardHost.querySelectorAll('.dsh-np-group')];
const groupHeads = [...cardHost.querySelectorAll('.dsh-np-group-head')];
const cards = [...cardHost.querySelectorAll('.dsh-np-card')];
check('单项分组使用行标题，Markdown 和预览保留标题', groups.length === 4 && cards.length === 4
  && groupHeads.length === 2 && groups[2].contains(master) && groupHeads[0].contains(master)
  && groups[3].contains(groupHeads[1]) && groups[1].querySelectorAll('[role="switch"]').length === 1
  && groups[0].querySelectorAll('[role="switch"]').length === 1);
const titleKeys = ['field.thirdPartyTranslation', 'field.headerTabs', 'field.markdown', 'preview.title'];
check('翻译分组排在最前，并通过可见标题命名', groups.every((group, index) => {
  const title = group.querySelector('.dsh-np-group-title, .dsh-np-row-title');
  return group.querySelector('.dsh-np-card') === cards[index] && title.id !== ''
    && title.textContent === dictionary.en[titleKeys[index]] && group.getAttribute('aria-labelledby') === title.id;
}));
check('总开关不重复出现在行里', [...cardHost.querySelectorAll('.dsh-np-row-title')]
  .every((title) => title.textContent !== dictionary.en['field.markdown']));
check('预览独占一张卡片', preview.closest('.dsh-np-card') === cards[3]);
check('第三方 API 翻译在独立分组并默认打开', cards[0].contains(translation) && translation.getAttribute('aria-checked') === 'true');
const headerSwitch = cardHost.querySelector(`[aria-label="${dictionary.en['field.headerTabs']}"]`);
check('行说明挂成开关的描述，说明文字只出现在需要的地方',
  headerSwitch.getAttribute('aria-describedby') === 'dsh-np-hint-headerTabs'
  && cardHost.querySelector('#dsh-np-hint-headerTabs')?.textContent === dictionary.en['hint.headerTabs']
  && translation.getAttribute('aria-describedby') === 'dsh-np-hint-thirdPartyTranslation'
  && cardHost.querySelectorAll('.dsh-np-row-hint').length === 2);
check('预览交给宿主的 Markdown 组件渲染', preview.querySelector('[data-test-markdown]')?.dataset.testMarkdown === dictionary.en['preview.markdown']);
check('预览规则使用与正文相同的加深属性', preview.hasAttribute('data-np-inline-tint') && rootElement.hasAttribute('data-np-inline-tint'));
form.responses.push(false, new Error('transport unavailable'));
await act(async () => tint.click());
check('宿主拒绝时保留草稿预览，正文继续使用已确认配置',
  tint.getAttribute('aria-checked') === 'false' && !preview.hasAttribute('data-np-inline-tint')
  && rootElement.hasAttribute('data-np-inline-tint') && cardHost.querySelector('[role="alert"]') !== null);
check('保存失败写在出问题的分组卡片末尾，另一组不受牵连',
  cardHost.querySelector('[role="alert"]').closest('.dsh-np-card') === cards[2]
  && cards[1].querySelector('[role="alert"]') === null);
const retry = () => [...cardHost.querySelectorAll('button')].find((button) => button.textContent === dictionary.en['action.retry']).click();
await act(async () => retry());
check('传输异常后仍可重试并保留草稿', !preview.hasAttribute('data-np-inline-tint')
  && rootElement.hasAttribute('data-np-inline-tint') && cardHost.querySelector('[role="alert"]') !== null);
await act(async () => retry());
check('重试成功后更新正文并清除错误', !rootElement.hasAttribute('data-np-inline-tint')
  && cardHost.querySelector('[role="alert"]') === null
  && JSON.stringify(form.writes) === JSON.stringify(Array.from({ length: 3 }, () => ['set', 'inlineCodeTint', false])));
await act(async () => master.click());
const tablesRow = cardHost.querySelector('[aria-label="Tables"]');
check('卡片上关掉总开关：组内开关置灰、预览撤掉全部装饰',
  tablesRow.disabled === true
  && !preview.hasAttribute('data-np-tables')
  && !preview.hasAttribute('data-np-quotes')
  && preview.hasAttribute('data-native-plus')
  && !rootElement.hasAttribute('data-np-tables'));
check('总开关只写自己那一个字段', JSON.stringify(form.writes.at(-1)) === JSON.stringify(['set', 'markdown', false]));
check('Markdown 关闭时第三方 API 翻译仍可切换', translation.disabled === false);
form.responses.push(false);
await act(async () => translation.click());
check('保存翻译开关失败时仍显示宿主生效的开关状态', translation.getAttribute('aria-checked') === 'true'
  && cards[0].querySelector('[role="alert"]')?.textContent === dictionary.en['state.translationSaveFailed']);
await act(async () => retry());
check('保存翻译开关后只关闭第三方 API 翻译', translation.getAttribute('aria-checked') === 'false'
  && JSON.stringify(form.writes.at(-1)) === JSON.stringify(['set', 'thirdPartyTranslation', false])
  && rootElement.hasAttribute('data-np-header-tabs') && tablesRow.disabled === true);
await act(async () => master.click());
check('重新打开总开关：组内开关复原、预览装饰回来', tablesRow.disabled === false
  && preview.hasAttribute('data-np-tables') && rootElement.hasAttribute('data-np-tables'));
const inline = cardHost.querySelector('[aria-label="Inline code"]');
await act(async () => inline.click());
check('关闭行内代码后收起子项', !cardHost.contains(tint) && !cardHost.querySelector('.dsh-np-subrows'));
await act(async () => inline.click());
check('重新展开后保留子项设置', cardHost.querySelector('.dsh-np-subrows [role="switch"]')?.getAttribute('aria-checked') === 'false');
await act(async () => cardRoot.unmount());
cardHost.remove();

const beforeUnload = ['data-native-plus']
  .filter((name) => rootElement.getAttribute(name) !== null);
check('卸载前确实写满了属性（否则下面那条是空转）', beforeUnload.length === 1, beforeUnload.join('、'));

const existing = document.createElement('style');
existing.dataset.plugin = PKG;
existing.dataset.pluginCss = PKG + '/tokens.css';
existing.textContent = 'body { color: inherit; }';
document.head.append(existing);
for (const dispose of ctx.effects.splice(0)) dispose();
const PROJECTED_ATTRIBUTES = [
  'data-native-plus',
  'data-np-header-tabs',
  'data-np-heading-list',
  'data-np-quotes',
  'data-np-tables',
  'data-np-code',
  'data-np-rules',
  'data-np-changed-files',
  'data-np-presented-files',
  'data-np-inline-tint',
  'data-np-inline-stroke',
];
const leftover = PROJECTED_ATTRIBUTES.filter((name) => rootElement.getAttribute(name) !== null);
check('卸载后根元素不留属性', leftover.length === 0, leftover.join('、'));
const remaining = [...document.head.querySelectorAll('style[data-plugin]')];
check('卸载只清理本次挂载插入的节点', remaining.length === 1 && remaining[0] === existing);
existing.remove();

const restarted = makeCtx('restarted', exported.inject ?? []);
let mounts = 0;
restarted.inject = () => { mounts++; return { dispose() { mounts--; } }; };
exported.apply(restarted);
check('未启用官方翻译时不挂载增强翻译', mounts === 0);
const restartedKeys = [...document.head.querySelectorAll('style[data-plugin]')].map((tag) => tag.getAttribute('data-plugin-css'));
check('重新启用后每张样式表各有一份', JSON.stringify(restartedKeys) === JSON.stringify(styleKeys));
for (const dispose of restarted.effects.splice(0)) dispose();
served.add('cot-translation');
form.push({ thirdPartyTranslation: true });
exported.apply(restarted);
check('官方翻译与增强开关同时启用时挂载一次', mounts === 1);
form.push({ thirdPartyTranslation: false });
check('关闭增强开关卸载翻译', mounts === 0);
form.push({ thirdPartyTranslation: true });
check('重新开启增强开关恢复翻译', mounts === 1);
for (const dispose of restarted.effects.splice(0)) dispose();
check('卸载时移除增强翻译', mounts === 0);

const local = fakeForm({ provider: 'google', openAIBaseUrl: 'https://example.test/v1', openAIModel: 'mock' });
const official = fakeForm({ targetLanguage: 'ja' });
const probes = [];
const translationCtx = {
  ...services(), fiber: { uid: 1 }, on() {}, effect: ctx.effect,
  inject: (_, setup) => setup(translationCtx),
  remote: {
    $mount: async () => () => {}, $on: () => () => {}, credentials: { describe: async () => ({ ok: false }) },
    nativePlusCotTranslation: {
      limits: async () => ({ ok: true, value: { preferences: {}, availableProviders: ['google'], maxTextChars: 1000 } }),
      translate(request, signal) {
        const pending = Promise.withResolvers();
        probes.push({ request, signal, ...pending });
        return pending.promise;
      },
    },
  },
};
translationCtx.locale.bind = () => key => key;
translationCtx.configForms.get = id => id === 'cot-translation' ? official : local;
let selector;
translationCtx.slots.register = (options, component) => {
  if (options.name === 'plugins.bundle.config') selector = { ...options.inject(), component };
  return () => {};
};
let mounting;
restarted.inject = (_, setup) => { mounting = setup(translationCtx); return { dispose() {} }; };
exported.apply(restarted);
await mounting;
const probeRoot = createRoot(cardHost);
const { TranslationPanel } = slotRegistrations.at(-1).inject();
await act(async () => probeRoot.render(createElement(TranslationPanel, { t: key => dictionary.en[key] })));
check('未选择 OpenAI Chat 也可在增强页配置和测试', cardHost.querySelectorAll('label').length === 3 && !cardHost.textContent.includes('targetLanguage') && !cardHost.querySelector('select'));
const testButton = [...cardHost.querySelectorAll('button')].find(button => button.textContent === dictionary.en['translation.test']);
await act(async () => { testButton.click(); testButton.click(); });
check('测试中防止重复请求，且不携带会话', testButton.disabled && probes.length === 1 && probes[0].request.probe && !probes[0].request.sessionId);
await act(async () => probes[0].resolve({ ok: true, value: '你好' }));
check('成功后可以重新测试', !testButton.disabled && cardHost.textContent.includes(dictionary.en['translation.success']));
await act(async () => testButton.click());
await act(async () => probes[1].resolve({ ok: false }));
check('失败时替换成功提示', cardHost.textContent.includes(dictionary.en['translation.failed']) && !cardHost.textContent.includes(dictionary.en['translation.success']));
await act(async () => testButton.click());
await act(async () => probes[2].resolve({ ok: true, value: 'ok' }));
check('兼容宿主成功标记', cardHost.textContent.includes(dictionary.en['translation.success']));
await act(async () => testButton.click());
await act(async () => probes[3].resolve({ ok: true, value: '  ' }));
check('空译文不算成功', cardHost.textContent.includes(dictionary.en['translation.failed']));
await act(async () => testButton.click());
await act(async () => probeRoot.render(createElement(selector.component, {
  ...selector, t: key => key, edit: (field, value) => local.set(field, value), useTranslationForm: () => selector.hooks.translationForm.getSnapshot(), useAvailableProviders: () => ['google'],
})));
check('退出增强配置页取消测试', probes[4].signal.aborted);
const select = cardHost.querySelector('select');
check('下拉框只列出实际翻译服务', JSON.stringify(Array.from(select.options, option => option.value)) === JSON.stringify(['google', 'openai-chat']));
check('官方页保留下拉框和原生目标语言控件', select?.value === 'google' && cardHost.textContent.includes('targetLanguage') && !cardHost.textContent.includes('API Base URL'));
await act(async () => { select.value = 'openai-chat'; select.dispatchEvent(new window.Event('change', { bubbles: true })); });
check('选择服务仅编辑供应商且不改动目标语言', local.getSnapshot().value.provider === 'openai-chat' && official.writes.length === 0);
await act(async () => probeRoot.unmount());
for (const dispose of [...ctx.effects, ...restarted.effects]) if (typeof dispose === 'function') await dispose();

console.log(failures.length === 0 ? '\nsmoke: PASS' : '\nsmoke: FAIL (' + failures.length + ')');
process.exit(failures.length === 0 ? 0 : 1);
