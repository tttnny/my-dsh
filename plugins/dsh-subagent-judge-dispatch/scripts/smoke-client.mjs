import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'));

const failures = [];
const check = (label, ok) => {
  if (ok) console.log(`  ok   ${label}`);
  else { console.error(`  FAIL ${label}`); failures.push(label); }
};

const stubElement = {
  dataset: {}, style: {}, appendChild() {}, remove() {}, setAttribute() {},
  addEventListener() {}, removeEventListener() {}, classList: { add() {}, remove() {} },
};
globalThis.window = {
  addEventListener() {}, removeEventListener() {},
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
};
const appendedStyles = [];
globalThis.document = {
  ...stubElement,
  documentElement: stubElement, body: stubElement, head: {
    ...stubElement,
    appendChild: (node) => { appendedStyles.push(node); },
  },
  createElement: () => {
    const node = { ...stubElement, dataset: {}, id: '', textContent: '', remove: () => {
      const index = appendedStyles.indexOf(node);
      if (index !== -1) appendedStyles.splice(index, 1);
    } };
    return node;
  },
  createTextNode: () => ({}),
  getElementById: (id) => appendedStyles.find((node) => node.id === id) ?? null,
  querySelector: () => null, querySelectorAll: () => [],
};
globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });
globalThis.HTMLElement = class HTMLElement {};
globalThis.Element = class Element {};
globalThis.Node = class Node {};
globalThis.Event = class Event {};
globalThis.CustomEvent = class CustomEvent {};

const tolerant = new Proxy({}, {
  get: (_target, key) => (key === 'then' || typeof key === 'symbol' ? undefined : () => tolerant),
});

let exported;
globalThis.window.__ModuleLoader__ = {
  load: ({ id, factory }) => {
    exported = factory((spec) => {
      if (spec === 'react' || spec === 'react/jsx-runtime' || spec === 'react-dom') return tolerant;
      if (spec === '@deepseek-ai/dsh-client-ui-primitives') return tolerant;
      throw new Error(`module table miss: ${spec}`);
    });
    exported.__loadedId = id;
  },
};

const registrations = [];
const injects = [];
const locales = [];
const formLookups = [];
const servedWatches = [];
const errors = [];
const effectDisposers = [];
let formSubscribes = 0;
let activeFormSubscriptions = 0;
let catalogReads = 0;
const openedBundles = [];

const form = {
  getSnapshot: () => ({ status: 'ready', value: { enabled: true }, writable: true, revision: 1 }),
  subscribe: () => {
    formSubscribes += 1;
    activeFormSubscriptions += 1;
    return () => { activeFormSubscriptions -= 1; };
  },
  mutate: async () => true,
};

const services = {
  slots: {
    inject: (key, callback) => {
      injects.push(`slot:${key}`);
      const before = registrations.length;
      try {
        callback();
      } catch (error) {
        errors.push(`slots.inject(${key}) threw: ${error?.message}`);
      }
      const created = registrations.slice(before);
      return () => { for (const record of created) record.dispose(); };
    },
    register: (options, component) => {
      const record = {
        name: options.name,
        key: options.key,
        id: options.id,
        inject: options.inject,
        locale: options.locale,
        component,
        disposed: false,
      };
      record.dispose = () => { record.disposed = true; };
      registrations.push(record);
      return record.dispose;
    },
  },
  locale: {
    register: (ns) => { locales.push(ns); return () => {}; },
    bind: (ns) => (key) => `${ns}:${key}`,
  },
  configForms: {
    get: (ns) => { formLookups.push(ns); return form; },
    whileServed: (namespaces, register) => {
      servedWatches.push([...namespaces]);
      const dispose = register(new Set(namespaces));
      return () => { if (typeof dispose === 'function') dispose(); };
    },
  },
  remote: {
    models: { catalog: async () => {
      catalogReads += 1;
      return { ok: true, value: {
        default: { provider: 'p', model: 'm' },
        routableProviders: ['p'],
        groups: [{ id: 'p', name: 'Provider', models: [{ id: 'm', name: 'Model' }] }],
        failures: [],
      } };
    } },
  },
  'remote:models': tolerant,
  'remote:credentials': tolerant,
};

function makeCtx(declared = []) {
  const base = {
    on: () => () => {},
    effect: (fn) => {
      const dispose = fn();
      if (typeof dispose === 'function') effectDisposers.push(dispose);
      return dispose;
    },
    inject: (names, callback) => {
      const list = Array.isArray(names) ? names : [names];
      try {
        const dispose = callback(makeCtx([...declared, ...list]));
        if (typeof dispose === 'function') dispose();
      } catch (error) {
        errors.push(`inject[${list.join(',')}] threw: ${error?.message}`);
      }
      return () => {};
    },
    get: (name) => services[name],
  };
  return new Proxy(base, {
    get(target, prop) {
      if (typeof prop === 'symbol' || prop === 'then') return undefined;
      if (prop in target) return target[prop];
      if (declared.includes(prop)) return services[prop];
      throw new Error(`cannot get property "${prop}" without inject`);
    },
  });
}

await import(`${join(root, 'lib/client.js')}?smoke=${Date.now()}`);

check('bundle 以包 id 自注册', exported?.__loadedId === '@lynn123411/dsh-subagent-judge-dispatch');
check('导出 name / apply / inject', exported?.name === '@lynn123411/dsh-subagent-judge-dispatch' && typeof exported?.apply === 'function' && Array.isArray(exported?.inject));

try {
  makeCtx().locale;
  check('守卫拒绝未声明的服务读取', false);
} catch (error) {
  check('守卫拒绝未声明的服务读取', /cannot get property "locale" without inject/.test(error.message));
}

try {
  exported.apply(makeCtx(exported.inject ?? []));
  check('apply() 过得了 inject 守卫', true);
} catch (error) {
  check('apply() 过得了 inject 守卫', false);
  console.error(`       ${error.message}`);
}

check('apply 期间没有接线错误', errors.length === 0);
for (const error of errors) console.error(`       ${error}`);

const card = registrations.find((record) => record.name === 'plugins.bundle.config');
check('配置卡片注册到插件页的 bundle 座位', card !== undefined);
check('卡片的 key 是 bundle 的包名', card?.key === '@lynn123411/dsh-subagent-judge-dispatch');
check('卡片走 slots.inject 注册', injects.includes('slot:plugins.bundle.config'));
check('卡片自带一个组件', typeof card?.component === 'function');
check('卡片用自己的字典命名空间', card?.locale === 'subagentjudgedispatch');

check('卡片绑定了本插件自己的配置表单', formLookups.includes('dsh-subagent-judge-dispatch'));
check('卡片只读取本插件配置表单', formLookups.every(namespace => namespace === 'dsh-subagent-judge-dispatch'));
await exported.dispatchCardStore.loadModels();
check('模型选项来自 remote.models.catalog()', catalogReads === 1
  && exported.dispatchCardStore.getState().models.some(option => option.provider === 'p' && option.model === 'm'));
check('卡片声明了 models 服务且不依赖 session 服务', (exported.inject ?? []).includes('remote:models')
  && !exported.inject.includes('remote:session'));
check('卡片声明了凭据服务（判断密钥的写入通道）', (exported.inject ?? []).includes('remote:credentials'));
check('卡片以「宿主在服务本插件条目」为挂载条件', JSON.stringify(servedWatches[0]) === '["dsh-subagent-judge-dispatch"]');
check('store 订阅了共享配置表单', formSubscribes > 0);
check('加载期间表单订阅仍然活跃', activeFormSubscriptions === 1);
check('字典注册上了', locales.includes('subagentjudgedispatch'));
const toggle = registrations.find(record => record.id === 'subagent-judge-dispatch-enabled');
check('会话开关注册在模型菜单并使用同一份配置表单',
  toggle?.name === 'conversation.input.model.options'
    && toggle.locale === 'subagentjudgedispatch'
    && injects.includes('slot:conversation.input.model.options')
    && toggle?.inject()?.form === form
    && formLookups.at(-1) === 'dsh-subagent-judge-dispatch');
const toggleWithoutNavigation = toggle?.inject();
check('没有 pluginNavigation 时模型菜单不提供配置入口',
  toggleWithoutNavigation?.form === form && toggleWithoutNavigation?.openBundle === undefined);
const pane = registrations.find(record => record.name === 'conversation.input.model.pane');
check('设置 pane 注册在模型菜单的 pane 座位、同 key 并共用配置表单',
  pane?.name === 'conversation.input.model.pane'
    && pane.key === 'subagent-judge-dispatch'
    && pane.locale === 'subagentjudgedispatch'
    && injects.includes('slot:conversation.input.model.pane')
    && typeof pane.component === 'function'
    && pane.component !== toggle?.component
    && pane?.inject()?.form === form
    && pane?.inject()?.openBundle === undefined);
check('pluginNavigation 不进入顶层 inject，只通过可选 ctx.get 读取',
  !exported.inject.includes('pluginNavigation'));
services.pluginNavigation = { openBundle: (name) => { openedBundles.push(name); } };
const toggleWithNavigation = toggle?.inject();
check('有 pluginNavigation 时 openBundle 指向本 bundle 包名',
  typeof toggleWithNavigation?.openBundle === 'function'
    && typeof pane?.inject()?.openBundle === 'function');
toggleWithNavigation?.openBundle('@lynn123411/dsh-subagent-judge-dispatch');
pane?.inject()?.openBundle('@lynn123411/dsh-subagent-judge-dispatch');
check('summary 与 pane 的 openBundle 都收到完整包名',
  openedBundles.length === 2 && openedBundles.every(name => name === '@lynn123411/dsh-subagent-judge-dispatch'));
delete services.pluginNavigation;
check('没有占用设置页', registrations.every((record) => record.name !== 'settings.section'));

check('样式表在 apply() 时追加一次，且带 id 便于判重', appendedStyles.length === 1 && appendedStyles[0].id === 'dsh-subagent-judge-dispatch-styles');
check(
  '样式表带两个归属键，卸载时才清得掉',
  appendedStyles[0]?.dataset?.plugin === '@lynn123411/dsh-subagent-judge-dispatch'
    && appendedStyles[0]?.dataset?.pluginCss === '@lynn123411/dsh-subagent-judge-dispatch/settings/ui',
);
check('样式表里没有写死色值（只从主题变量取）', !/#[0-9a-fA-F]{3,8}\b/.test(appendedStyles[0]?.textContent ?? ''));
const cssText = appendedStyles[0]?.textContent ?? '';
const effortRule = /\.dsh-judge-rule-effort\s*\{([^}]*)\}/.exec(cssText)?.[1] ?? '';
check('目录外模型只用整行手动输入框，不保留菜单容器样式',
  effortRule.includes('width: 100%') && effortRule.includes('min-width: 0')
    && !cssText.includes('.dsh-judge-rule-effort-input'));
check('手动输入框的视觉对齐选择器高于宿主 Input 默认样式',
  effortRule.includes('padding: 0 12px') && effortRule.includes('background: transparent')
    && effortRule.includes('border-color: var(--dsw-alias-border-l3)')
    && cssText.includes('.dsh-judge-rule-field > span.dsh-judge-rule-effort'));
check('手动输入框保留宿主键盘焦点色',
  /\.dsh-judge-rule-field > span\.dsh-judge-rule-effort:focus-within\s*\{[^}]*border-color: var\(--dsw-alias-state-business-primary\)/.test(cssText));
const sectionRule = /\.dsh-judge-section\s*\{([^}]*)\}/.exec(cssText)?.[1] ?? '';
check('设置卡片取宿主的卡片词元，不写死颜色',
  sectionRule.includes('--dsw-alias-settings-card-stroke')
  && sectionRule.includes('--dsw-alias-settings-card-fill')
  && !/#[0-9a-fA-F]{3,8}\b/.test(sectionRule));
check('设置卡片不配阴影（阴影留给弹窗那类浮起面）', !sectionRule.includes('box-shadow'));
check('弹窗那边没有跟着用设置卡片的词元（两套材料分得开）',
  !/\.dsh-judge-modal\s*\{[^}]*settings-card/.test(cssText));
check('排版字号取自主题角色，不逐条写死 px', !/font-size:\s*\d+px/.test(cssText));
check('旧模型菜单会话样式已移除', !cssText.includes('.dsh-judge-session-'));
const summaryRule = /\.dsh-judge-summary\s*\{([^}]*)\}/.exec(cssText)?.[1] ?? '';
check('模型菜单摘要行按宿主团队样式：34px、左右 8px、tertiary 状态与 chevron',
  summaryRule.includes('height: 34px') && summaryRule.includes('padding: 0 8px')
    && /\.dsh-judge-summary-label\s*\{[^}]*flex:\s*1[^}]*text-overflow:\s*ellipsis/.test(cssText)
    && /\.dsh-judge-summary-state, \.dsh-judge-summary-chevron\s*\{[^}]*--dsw-alias-label-tertiary/.test(cssText));
check('模型菜单开启态不标蓝不加粗，与宿主菜单值一致', !cssText.includes('.dsh-judge-summary-state[data-enabled]'));
const paneChoiceRule = /\.dsh-judge-pane-choice\s*\{([^}]*)\}/.exec(cssText)?.[1] ?? '';
check('设置 pane 的四选一行按宿主团队样式，不再带摘要与说明的样式',
  paneChoiceRule.includes('min-height: 34px') && paneChoiceRule.includes('padding: 0 8px')
    && /\.dsh-judge-pane-choice:focus-visible\s*\{[^}]*--dsw-alias-interactive-bg-hover/.test(cssText)
    && !cssText.includes('.dsh-judge-pane-summary')
    && !cssText.includes('.dsh-judge-pane-desc'));
const paneConfigRule = /\.dsh-judge-pane-config\s*\{([^}]*)\}/.exec(cssText)?.[1] ?? '';
const paneActionRule = /\.dsh-judge-pane-action\s*\{([^}]*)\}/.exec(cssText)?.[1] ?? '';
check('二级菜单配置按钮热区同原生菜单项',
  paneActionRule.includes('padding: 4px 0 0') && paneConfigRule.includes('display: flex')
    && paneConfigRule.includes('width: 100%') && paneConfigRule.includes('height: 34px')
    && paneConfigRule.includes('padding: 6px 8px') && paneConfigRule.includes('justify-content: flex-start')
    && paneConfigRule.includes('text-align: start'));
for (const dispose of effectDisposers.splice(0).reverse()) dispose();
check('插件卸载时移除样式表', appendedStyles.length === 0);
check('插件卸载时取消表单订阅并清空单例状态',
  activeFormSubscriptions === 0 && exported.dispatchCardStore.getState().models.length === 0
    && exported.dispatchCardStore.getState().available === false);
check('插件卸载时撤下插件页卡片注册', card?.disposed === true);
exported.apply(makeCtx(exported.inject ?? []));
check('插件重新启用后只有一份样式表', appendedStyles.length === 1);
check('重新启用后重新订阅表单并可重新读取模型目录',
  activeFormSubscriptions === 1 && exported.dispatchCardStore.getState().available === true);
await exported.dispatchCardStore.loadModels();
check('重新启用后模型目录仍可加载', exported.dispatchCardStore.getState().models.length === 1);
for (const dispose of effectDisposers.splice(0).reverse()) dispose();

const dictionaries = exported.__dictionaries;
if (dictionaries !== undefined) {
  const zhKeys = Object.keys(dictionaries.zh).sort();
  const enKeys = Object.keys(dictionaries.en).sort();
  check('zh/en 键集一致且非空', zhKeys.length > 0 && JSON.stringify(zhKeys) === JSON.stringify(enKeys));
  check('每条文案都非空', enKeys.every((key) => typeof dictionaries.en[key] === 'string' && dictionaries.en[key].length > 0));
} else {
  check('字典随 bundle 导出（键集据此核对）', false);
}

console.log(failures.length === 0 ? '\nsmoke: PASS' : `\nsmoke: FAIL (${failures.length})`);
process.exit(failures.length === 0 ? 0 : 1);
