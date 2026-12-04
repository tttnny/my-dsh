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

const primitivesStub = new Proxy({}, { get: (_target, key) => (key === '__esModule' ? true : () => null) });

let exported;
const requires = [];
window.__ModuleLoader__ = {
  load: ({ id, factory }) => {
    requires.push(id);
    exported = factory((spec) => {
      if (spec === 'react') return require('react');
      if (spec === 'react/jsx-runtime') return require('react/jsx-runtime');
      if (spec === 'react-dom') return require('react-dom');
      if (spec === '@deepseek-ai/dsh-client-ui-primitives') return primitivesStub;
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
      snapshot = { ...snapshot, value: { ...snapshot.value, [field]: value }, revision: snapshot.revision + 1 };
      for (const listener of listeners) listener();
      return true;
    },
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

function snapshotStore(initial) {
  let value = initial;
  const listeners = new Set();
  return {
    getSnapshot: () => value,
    subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    push(next) {
      value = next;
      for (const listener of listeners) listener();
    },
  };
}

const workspaceStore = snapshotStore({
  items: [
    { workspaceId: 'ws-running', sessionIds: ['s-running', 's-second'] },
    { workspaceId: 'ws-idle', sessionIds: ['s-idle'] },
  ],
});
function sessionsWith(running) {
  return {
    ids: ['s-running', 's-second', 's-idle', 's-loose'],
    byId: {
      's-second': { running: running.includes('s-second') },
      's-running': { running: running.includes('s-running') },
      's-idle': { running: running.includes('s-idle') },
      's-loose': { running: running.includes('s-loose') },
      's-sub': { running: running.includes('s-sub') },
    },
    projectionsBySession: { 's-running': { values: { subagentCatalog: [{ id: 's-sub' }] } } },
  };
}
const sessionStore = snapshotStore(sessionsWith([]));
const statusStore = snapshotStore(new Map());

const form = fakeForm({});
const localeRegistrations = [];
const slotRegistrations = [];
const injectCalls = [];
const paletteLayers = [];
const errors = [];
let activityText = '有会话正在运行';
const localeListeners = new Set();

function services() {
  return {
    configForms: {
      get: () => form,
      whileServed: (_namespaces, register) => register(new Set(['dsh-native-plus'])),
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
      bind: () => () => activityText,
      subscribe: (listener) => { localeListeners.add(listener); return () => localeListeners.delete(listener); },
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
    workspaces: { list: workspaceStore },
    sessions: { list: sessionStore },
    uiSession: { sessionStatus: statusStore },
  };
}

function makeCtx(label, declared = [], effects = []) {
  const table = services();
  const base = {
    label,
    effects,
    effect: (fn) => { const dispose = fn(); if (typeof dispose === 'function') effects.push(dispose); return () => {}; },
    on: () => () => {},
    inject: (names, callback) => {
      const list = Array.isArray(names) ? names : [names];
      const dispose = callback(makeCtx(label + '/' + list.join(','), [...declared, ...list], effects));
      return typeof dispose === 'function' ? dispose : () => {};
    },
    get: (name) => table[name],
  };
  return new Proxy(base, {
    get(target, prop) {
      if (typeof prop === 'symbol' || prop === 'then') return undefined;
      if (prop in target) return target[prop];
      if (prop === 'uiSession' && declared.includes(prop)) {
        return new Proxy(table.uiSession, {
          get(target, nested) {
            if (declared.includes(`uiSession.${nested}`)) return target[nested];
            throw new Error('cannot get property "uiSession.' + nested + '" without inject');
          },
        });
      }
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

const sidebarMarkup = [
  '<aside><div data-sidebar-list-area>',
  '<div data-row-key="workspace:ws-running" aria-expanded="false" aria-label="项目" aria-describedby="host-description">项目</div>',
  '<div data-row-key="workspace:ws-idle">笔记</div>',
  '<div data-row-key="workspace:">未分组</div>',
  '</div></aside>',
].join('');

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
  ['tokens.css', 'markdown.css', 'card.css', 'sidebar.css'].every((file) => styleKeys.includes(PKG + '/' + file)),
  JSON.stringify(styleKeys),
);
const pluginTags = [...document.head.querySelectorAll('style')].map((tag) => tag.getAttribute('data-plugin'));
check('每张标签都带 data-plugin（卸载时按它清理）', pluginTags.every((value) => value === PKG), JSON.stringify(pluginTags));

check('根元素带上了开启属性', rootElement.getAttribute('data-native-plus') === 'on', String(rootElement.getAttribute('data-native-plus')));
check('工作区运行标记属性也打开了', rootElement.getAttribute('data-np-activity') === 'on', String(rootElement.getAttribute('data-np-activity')));
check('标题装饰默认打开', rootElement.getAttribute('data-np-headings') === 'on');
check('文件改动卡片默认打开', rootElement.getAttribute('data-np-changed-files') === 'on');
check('行内代码加深默认打开', rootElement.getAttribute('data-np-inline-tint') === 'on');
check('行内代码描边默认关闭', rootElement.getAttribute('data-np-inline-stroke') === null);

form.push({ headings: false });
check('关闭标题装饰只撤掉它自己的属性', rootElement.getAttribute('data-np-headings') === null
  && rootElement.getAttribute('data-native-plus') === 'on'
  && rootElement.getAttribute('data-np-quotes') === 'on');
form.push({ headings: true });
check('重新打开标题装饰恢复属性', rootElement.getAttribute('data-np-headings') === 'on');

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

const rowOf = (key) => document.querySelector('[data-sidebar-list-area] [data-row-key="' + key + '"]');
const marked = (key) => rowOf(key)?.hasAttribute('data-np-running') === true;

sessionStore.push(sessionsWith(['s-running']));
document.body.insertAdjacentHTML('beforeend', sidebarMarkup);
await Promise.resolve();
check('侧边栏晚于插件挂载时，折叠行也显示运行标记', marked('workspace:ws-running'));
check('运行描述附加在原有描述之后，保留原有标签', rowOf('workspace:ws-running').getAttribute('aria-label') === '项目'
  && rowOf('workspace:ws-running').getAttribute('aria-describedby').startsWith('host-description ')
  && rowOf('workspace:ws-running').querySelector('[data-np-activity-description]')?.textContent === '有会话正在运行');
activityText = 'A session is running';
for (const listener of localeListeners) listener();
check('切换语言时更新运行描述', rowOf('workspace:ws-running').querySelector('[data-np-activity-description]')?.textContent === activityText);
rowOf('workspace:ws-running').querySelector('[data-np-activity-description]').remove();
await Promise.resolve();
check('宿主移除描述节点后重新补回', rowOf('workspace:ws-running').querySelector('[data-np-activity-description]')?.textContent === activityText);
form.push({ workspaceActivity: false });
check('关闭运行标记清理状态与描述，保留宿主描述', !marked('workspace:ws-running')
  && rowOf('workspace:ws-running').getAttribute('aria-describedby') === 'host-description'
  && !rowOf('workspace:ws-running').querySelector('[data-np-activity-description]'));
form.push({ workspaceActivity: true });
check('重新启用运行标记恢复状态和描述', marked('workspace:ws-running')
  && !!rowOf('workspace:ws-running').querySelector('[data-np-activity-description]'));
check('回合在跑：别的工作区不受影响', !marked('workspace:ws-idle'));

sessionStore.push(sessionsWith(['s-running', 's-second']));
check('同组两个会话同时运行：只标记所属工作区', marked('workspace:ws-running') && !marked('workspace:'));

sessionStore.push(sessionsWith(['s-sub']));
check('实时状态未知时，使用会话列表里的子代理运行摘要', marked('workspace:ws-running'));
statusStore.push(new Map([['s-sub', { running: false }]]));
check('明确停止的实时状态覆盖旧摘要', !marked('workspace:ws-running'));

sessionStore.push(sessionsWith([]));
statusStore.push(new Map([['s-sub', { running: true }], ['s-idle', { running: true }]]));
check('实时状态更新同样能点亮子代理所属组与另一个工作区',
  marked('workspace:ws-running') && marked('workspace:ws-idle') && !marked('workspace:'));
statusStore.push(new Map());

sessionStore.push(sessionsWith([]));
check('都停了：标记撤掉', !marked('workspace:ws-running'));

sessionStore.push(sessionsWith(['s-loose']));
check('不在任何工作区的会话归未分组桶', marked('workspace:'));

sessionStore.push(sessionsWith(['s-running']));
const originalRow = rowOf('workspace:ws-running');
const rebuiltRow = originalRow.cloneNode(true);
rebuiltRow.removeAttribute('data-np-running');
rebuiltRow.querySelector('[data-np-activity-description]')?.remove();
rebuiltRow.setAttribute('aria-describedby', 'host-description');
originalRow.replaceWith(rebuiltRow);
await Promise.resolve();
check('行被重建后标记补回来', marked('workspace:ws-running'));

const otherPanel = document.createElement('main');
otherPanel.append(rebuiltRow.cloneNode(true));
otherPanel.firstElementChild.removeAttribute('data-np-running');
otherPanel.firstElementChild.querySelector('[data-np-activity-description]')?.remove();
otherPanel.firstElementChild.setAttribute('aria-describedby', 'host-description');
document.body.append(otherPanel);
await Promise.resolve();
sessionStore.push(sessionsWith([]));
sessionStore.push(sessionsWith(['s-running']));
check('侧边栏之外同键的行不会被标记', !otherPanel.firstElementChild.hasAttribute('data-np-running'));

const previousSidebar = document.querySelector('aside');
previousSidebar.outerHTML = sidebarMarkup;
await Promise.resolve();
check('侧边栏整体替换后标记补回来', marked('workspace:ws-running'));
check('替换下来的侧边栏已清除标记', previousSidebar.querySelector('[data-np-running]') === null);

const beforeUnload = ['data-native-plus']
  .filter((name) => rootElement.getAttribute(name) !== null);
check('卸载前确实写满了属性（否则下面那条是空转）', beforeUnload.length === 1, beforeUnload.join('、'));

for (const dispose of ctx.effects.splice(0)) dispose();
const PROJECTED_ATTRIBUTES = [
  'data-native-plus',
  'data-np-headings',
  'data-np-quotes',
  'data-np-tables',
  'data-np-code',
  'data-np-lists',
  'data-np-rules',
  'data-np-changed-files',
  'data-np-inline-tint',
  'data-np-inline-stroke',
  'data-np-activity',
];
const leftover = PROJECTED_ATTRIBUTES.filter((name) => rootElement.getAttribute(name) !== null);
check('卸载后根元素不留属性', leftover.length === 0, leftover.join('、'));
check('卸载后样式标签全删了', document.head.querySelectorAll('style[data-plugin]').length === 0);
check('卸载后行上的运行标记全清', document.querySelectorAll('[data-np-running]').length === 0);
check('卸载后运行描述清除，宿主描述保留', !document.querySelector('[data-np-activity-description]')
  && rowOf('workspace:ws-running').getAttribute('aria-describedby') === 'host-description');

const restarted = makeCtx('restarted', exported.inject ?? []);
exported.apply(restarted);
const restartedKeys = [...document.head.querySelectorAll('style[data-plugin]')].map((tag) => tag.getAttribute('data-plugin-css'));
check('重新启用后每张样式表各有一份', JSON.stringify(restartedKeys) === JSON.stringify(styleKeys));
for (const dispose of restarted.effects.splice(0)) dispose();

console.log(failures.length === 0 ? '\nsmoke: PASS' : '\nsmoke: FAIL (' + failures.length + ')');
process.exit(failures.length === 0 ? 0 : 1);
