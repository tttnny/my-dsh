/**
 * 浏览器半边自检：按 Web shell 的方式装载 lib/client.js（window.__ModuleLoader__.load 桩件），
 * 喂假 cordis 服务，断言四件事——样式表带归属键挂上去了、配置投影真的写到了 <html> 上、
 * 配置卡片注册进了 plugins.bundle.config 且 key 是包名、侧边栏工作区行的运行标记
 * 按会话状态落到正确的行上（回合在跑、子代理在跑、未分组桶、行重建、卸载）。
 *
 * **未声明的服务读取必须抛**（docs/rules/client-wiring.md）：漏声明不会报错，只会让插件在
 * 页面里消失。所以这个文件自己也带一条反例断言，证明那层守卫还在响。
 *
 * 另有一条「不碰主题通道」的断言：本插件不改配色，主题通道一旦被碰就是承诺破了的信号。
 *
 * 跑法：pnpm test / node scripts/smoke-client.mjs
 */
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

/** 浏览器 bundle 会碰 DOM（注入样式、写根元素），所以先装一个真 document。 */
const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { url: 'http://localhost/' });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.HTMLElement = dom.window.HTMLElement;

/** 只顶掉组件本身：这个包在真 bundle 里塞了图标，自检不需要它们。 */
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

/**
 * 一张假表单：快照可改、订阅可触发、写入被记下来。
 * 形状与 ConfigForm 的结构子集一致，所以自检走的是卡片真正会遇到的那几个方法。
 * @param initial - 初始配置值（空对象表示「宿主还没给值」）。
 */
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
    /** 只给自检用：外部改动（模拟宿主回写）。 */
    push(next) {
      snapshot = { ...snapshot, value: { ...snapshot.value, ...next }, revision: snapshot.revision + 1 };
      for (const listener of listeners) listener();
    },
  };
}

/**
 * 一张假快照源：形状与宿主 `getSnapshot` / `subscribe` 一致，测试自己推值。
 * @param initial - 初始快照。
 */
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

/** 工作区归属、会话列表和原生实时状态。 */
const workspaceStore = snapshotStore({
  items: [
    { workspaceId: 'ws-running', sessionIds: ['s-running', 's-second'] },
    { workspaceId: 'ws-idle', sessionIds: ['s-idle'] },
  ],
});
/**
 * 造一份会话列表快照：`running` 列出正在跑的会话 id。
 * `s-sub` 是 `s-running` 的子代理，只出现在父会话的 `subagentCatalog` 里。
 * @param running - 正在跑的会话 id。
 */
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
/** 主题通道被碰过几次：本插件一次都不该碰。 */
const paletteLayers = [];
const errors = [];
let activityText = '有会话正在运行';
const localeListeners = new Set();

/** 服务表：只有这里列出的服务存在；读别的就是「未声明」。 */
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

/**
 * cordis 忠实的上下文：读未声明的服务抛 cannot get property "x" without inject。
 * `effects` 由父子共享：`ctx.inject` 的回调在子上下文里注册的副作用，
 * 卸载断言要能一起拆掉，否则那条断言是空转。
 * @param label - 调试用的上下文名。
 * @param declared - 已声明的服务名。
 * @param effects - 共享的副作用数组。
 */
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

/* ---- 侧边栏：两行有归属的工作区行，一行归未分组桶 ---- */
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

/* ---- 样式表：四张都挂上、都带归属键 ---- */
const styleKeys = [...document.head.querySelectorAll('style[data-plugin]')].map((tag) => tag.getAttribute('data-plugin-css'));
check('四张样式表都注入了', styleKeys.length === 4, JSON.stringify(styleKeys));
check(
  '样式表的归属键按「包名/文件名」拼',
  ['tokens.css', 'markdown.css', 'card.css', 'sidebar.css'].every((file) => styleKeys.includes(PKG + '/' + file)),
  JSON.stringify(styleKeys),
);
const pluginTags = [...document.head.querySelectorAll('style')].map((tag) => tag.getAttribute('data-plugin'));
check('每张标签都带 data-plugin（卸载时按它清理）', pluginTags.every((value) => value === PKG), JSON.stringify(pluginTags));

/* ---- 投影：出厂的几个值真的落到 <html> 上 ---- */
check('根元素带上了开启属性', rootElement.getAttribute('data-native-plus') === 'on', String(rootElement.getAttribute('data-native-plus')));
check('行高写进了行内变量', rootElement.style.getPropertyValue('--np-line-height') === '1.75', rootElement.style.getPropertyValue('--np-line-height'));
check('段距写进了行内变量', rootElement.style.getPropertyValue('--np-p-gap') === '10px', rootElement.style.getPropertyValue('--np-p-gap'));

/* ---- 投影随配置变化：改值 → 属性跟着换 ---- */
form.push({ lineHeight: 1.9, paragraphGap: 16 });
check('行高改动传到了行内变量', rootElement.style.getPropertyValue('--np-line-height') === '1.9', rootElement.style.getPropertyValue('--np-line-height'));
check('段距改动传到了行内变量', rootElement.style.getPropertyValue('--np-p-gap') === '16px', rootElement.style.getPropertyValue('--np-p-gap'));

/* ---- 配色：一次都不许碰主题通道 ---- */
check('主题通道一次都没被碰过', paletteLayers.length === 0, paletteLayers.length + ' 层');

/* ---- 卡片：座位、key、词典 ---- */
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

/* ---- 侧边栏运行标记：判据与宿主会话行一致 ---- */
/** 取一行工作区行；不存在时返回 null。 */
const rowOf = (key) => document.querySelector('[data-sidebar-list-area] [data-row-key="' + key + '"]');
/** 该行是否带着运行标记。 */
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

/* ---- 卸载：痕迹撤干净 ---- */
form.push({ lineHeight: 1.75, paragraphGap: 10 });
const beforeUnload = ['data-native-plus']
  .filter((name) => rootElement.getAttribute(name) !== null);
check('卸载前确实写满了属性（否则下面那条是空转）', beforeUnload.length === 1, beforeUnload.join('、'));

for (const dispose of ctx.effects.splice(0)) dispose();
const PROJECTED_ATTRIBUTES = ['data-native-plus', 'data-np-activity'];
const leftover = PROJECTED_ATTRIBUTES.filter((name) => rootElement.getAttribute(name) !== null);
check('卸载后根元素不留属性', leftover.length === 0, leftover.join('、'));
const leftVars = ['--np-line-height', '--np-p-gap'].filter((name) => rootElement.style.getPropertyValue(name) !== '');
check('卸载后根元素不留变量', leftVars.length === 0, leftVars.join('、'));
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
