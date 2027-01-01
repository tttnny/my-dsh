import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { dirname, join, resolve } from 'node:path';
import { loadClientBundle, syncedConfig } from './lib/client-bundle.mjs';

const require = createRequire(import.meta.url);
const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
const pkgName = JSON.parse(require('node:fs').readFileSync(join(root, 'package.json'), 'utf8')).name;

const failures = [];
const check = (label, ok) => {
  if (ok) console.log(`  ok   ${label}`);
  else { console.error(`  FAIL ${label}`); failures.push(label); }
};

const dom = new JSDOM();
globalThis.document = dom.window.document;
const { exported, requires } = await loadClientBundle(root);

const locales = [];
const registrations = [];
const definitions = [];
const whileServedCalls = [];
const errors = [];
const effects = [];

let configValue = {
  nudgeAfterPtc: 10,
  nudgeAfterNative: 10,
  collapsible: true,
  summaryOnly: false,
  summaryRender: 'card',
  bodyExpandedByDefault: false,
  showTime: false,
  defaultEnabled: true,
  sessionOverrides: {},
};
const configListeners = new Set();
const configForm = {
  getSnapshot: () => ({ status: 'ready', value: configValue }),
  subscribe: (listener) => {
    configListeners.add(listener);
    return () => { configListeners.delete(listener); };
  },
  set: async (field, value) => {
    configValue = { ...configValue, [field]: value };
    for (const listener of configListeners) listener();
    return true;
  },
};

let pluginNavigation;
let openedBundles = [];
const synced = syncedConfig(field => configValue[field], () => () => {});
const services = () => ({
  get pluginNavigation() { return pluginNavigation; },
  locale: {
    register: (ns, dictionaries) => { locales.push({ ns, dictionaries }); return () => {}; },
    bind: () => (key) => key,
  },
  slots: {
    inject: (_slot, register) => {
      try {
        return register();
      } catch (error) {
        errors.push(`slots.inject threw: ${error?.message}`);
      }
      return () => {};
    },
    register: (options, component) => {
      const entry = { options, component };
      registrations.push(entry);
      return () => { registrations.splice(registrations.indexOf(entry), 1); };
    },
  },
  configForms: {
    get: () => configForm,
    whileServed: (namespaces, register) => {
      whileServedCalls.push([...namespaces]);
      return register(new Set(namespaces));
    },
  },
  uiConversation: {
    events: {
      register: (definition) => {
        definitions.push(definition);
        return () => {
          const index = definitions.indexOf(definition);
          if (index >= 0) definitions.splice(index, 1);
        };
      },
    },
  },
});

function makeCtx(label, declared = []) {
  const table = services();
  const base = {
    label,
    effect: (fn) => {
      const dispose = fn();
      if (typeof dispose === 'function') effects.push(dispose);
      return dispose;
    },
    on: () => () => {},
    inject: (names, callback) => {
      const list = Array.isArray(names) ? names : [names];
      try {
        const dispose = callback(makeCtx(`${label}/${list.join(',')}`, [...declared, ...list]));
        if (typeof dispose === 'function') dispose();
      } catch (error) {
        errors.push(`${label} inject[${list.join(',')}] threw: ${error?.message}`);
      }
      return () => {};
    },
    get: (name) => table[name],
  };
  return new Proxy(base, {
    get(target, prop) {
      if (typeof prop === 'symbol' || prop === 'then') return undefined;
      if (prop in target) return target[prop];
      if (declared.includes(prop)) return table[prop];
      throw new Error(`cannot get property "${prop}" without inject`);
    },
  });
}

await import(`${join(root, 'lib/client.js')}?smoke=${Date.now()}`);

check('bundle 以包 id 自注册', requires[0] === pkgName);
check('导出 name / apply / inject', exported?.name === pkgName && typeof exported?.apply === 'function' && Array.isArray(exported?.inject));
check('inject 写的就是它真正读的服务', JSON.stringify(exported?.inject) === '["configForms","slots","locale","uiConversation"]');

try {
  makeCtx('teeth').locale;
  check('守卫拒绝未声明的服务读取', false);
} catch (error) {
  check('守卫拒绝未声明的服务读取', /cannot get property "locale" without inject/.test(error.message));
}

try {
  const ctx = makeCtx('root', exported.inject ?? []);
  exported.apply(ctx, synced);
  check('apply() 过得了 inject 守卫', true);
} catch (error) {
  check('apply() 过得了 inject 守卫', false);
  console.error(`       ${error.message}`);
}

const dictionary = locales.find((entry) => entry.ns !== undefined)?.dictionaries;
check('字典注册上了', dictionary !== undefined);
const zhKeys = Object.keys(dictionary?.zh ?? {}).sort();
const enKeys = Object.keys(dictionary?.en ?? {}).sort();
check('zh/en 键集一致且非空', zhKeys.length > 0 && JSON.stringify(zhKeys) === JSON.stringify(enKeys));
check('每条文案都非空', enKeys.every((key) => typeof dictionary.en[key] === 'string' && dictionary.en[key].length > 0));

const definition = definitions.find((item) => item.kind === 'notify-user');
const nudgeDefinition = definitions.find((item) => item.kind === 'notify-user-nudge');
check('注册了进度卡与催报行两个对话节点定义', definitions.length === 2 && definition?.kind === 'notify-user' && nudgeDefinition?.kind === 'notify-user-nudge');
check('定义的目标是 chat', definition?.target === 'chat');
check('定义会投影节点', typeof definition?.buildViewNode === 'function');
check('催报行定义会投影节点', nudgeDefinition?.target === 'chat' && typeof nudgeDefinition?.buildViewNode === 'function');
check('边界渲染是唯一路径，不再注册工具行 toolview', !registrations.some(entry => entry.options?.name === 'tool.call.toolview'));

await configForm.set('summaryOnly', true);
await configForm.set('summaryRender', 'prose');
check('配置变化不重挂节点定义，认领状态保留', definitions.length === 2 && definitions.includes(definition) && definitions.includes(nudgeDefinition));

const nodeView = registrations.find((entry) => entry.options?.name === 'conversation.chat.node');
check('进度卡注册在 conversation.chat.node 且 key 是 notify-user', nodeView?.options?.key === 'notify-user');
check('节点渲染器带本插件的字典命名空间', nodeView?.options?.locale === 'notifyUser');
check('节点渲染器是个函数', typeof nodeView?.component === 'function');
check('节点渲染器注入同步展示配置', typeof nodeView?.options?.inject === 'function' && nodeView.options.inject().hooks.showTime === synced.showTime);
const nudgeView = registrations.find((entry) => entry.options?.name === 'conversation.chat.node' && entry.options?.key === 'notify-user-nudge');
check('催报行注册在 conversation.chat.node 且 key 是 notify-user-nudge', nudgeView !== undefined);
check('催报行渲染器带本插件的字典命名空间', nudgeView?.options?.locale === 'notifyUser' && typeof nudgeView?.component === 'function');

const menuToggle = registrations.find((entry) => entry.options?.name === 'conversation.input.model.options');
check('菜单开关注册在模型与推理等级菜单的选项座位', menuToggle?.options?.id === 'notify-user-enabled');
check('菜单开关带本插件的字典命名空间', menuToggle?.options?.locale === 'notifyUser');
check('菜单开关组件是个函数', typeof menuToggle?.component === 'function');
const menuInject = menuToggle?.options?.inject?.();
check('菜单开关注入了一张配置表单', menuInject?.form !== undefined);
check('菜单开关经注入拿到设置入口，未把 pluginNavigation 写进顶层 inject', typeof menuInject?.openSettings === 'function' && typeof menuInject?.hasSettingsEntry === 'function' && !exported.inject.includes('pluginNavigation'));
check('缺少 pluginNavigation 服务时设置入口判定为不可用', menuInject?.hasSettingsEntry() === false && menuInject?.openSettings() === false);
pluginNavigation = { openBundle: (name) => { openedBundles.push(name); } };
check('pluginNavigation 出现后打开本插件设置', menuInject?.hasSettingsEntry() === true && menuInject?.openSettings() === true && JSON.stringify(openedBundles) === JSON.stringify([pkgName]));
pluginNavigation = undefined;

const menuPane = registrations.find((entry) => entry.options?.name === 'conversation.input.model.pane');
check('二级菜单 pane 注册在 conversation.input.model.pane 且 key 是 notify-user', menuPane?.options?.key === 'notify-user');
check('二级菜单 pane 带本插件的字典命名空间', menuPane?.options?.locale === 'notifyUser');
check('二级菜单 pane 组件是个函数', typeof menuPane?.component === 'function');
check('二级菜单 pane 注入同一张配置表单', menuPane?.options?.inject?.().form !== undefined);
check('二级菜单 pane 与 summary 共用设置入口注入', typeof menuPane?.options?.inject?.().openSettings === 'function' && typeof menuPane?.options?.inject?.().hasSettingsEntry === 'function');

const configCard = registrations.find((entry) => entry.options?.name === 'plugins.bundle.config');
check('配置卡注册在 plugins.bundle.config 且 key 是包名', configCard?.options?.key === pkgName);
check('配置卡带本插件的字典命名空间', configCard?.options?.locale === 'notifyUser');
check('配置卡通过 whileServed 读本插件的命名空间', JSON.stringify(whileServedCalls[0]) === '["dsh-notify-user"]');
check('配置卡注入了一张配置表单', typeof configCard?.options?.inject === 'function' && configCard.options.inject().form !== undefined);

const styleKeys = () => [...document.head.querySelectorAll(`style[data-plugin="${pkgName}"]`)]
  .map((tag) => tag.dataset.pluginCss).sort();
const expectedStyles = ['ConfigCard.css', 'EnabledToggle.css', 'NotifyCard.css', 'NudgeRow.css'].map((file) => `${pkgName}/${file}`);
check('启用后每张样式各有一份', JSON.stringify(styleKeys()) === JSON.stringify(expectedStyles));
const cardCss = document.head.querySelector(`style[data-plugin-css="${pkgName}/NotifyCard.css"]`)?.textContent ?? '';
const titleRule = /\.dsh-notify-card \.dsh-notify-title\s*\{([^}]*)\}/.exec(cardCss)?.[1] ?? '';
check('进度标题用蓝色加粗并跟随 DSH 内容字号和工具摘要行高',
  titleRule.includes('font-size: var(--dsh-content-font-size, 14px)')
    && titleRule.includes('line-height: calc(24px + var(--dsh-content-font-delta, 0px))')
    && titleRule.includes('font-weight: 600')
    && titleRule.includes('color: var(--dsw-alias-state-business-primary)'));
check('折叠样式交给 DisclosureRow，不再保留自绘折叠按钮与圆点悬停切换 CSS',
  !cardCss.includes('.dsh-notify-toggle')
    && !cardCss.includes('.dsh-notify-head')
    && !cardCss.includes('dsh-notify-dot-idle'));
const toggleCss = document.head.querySelector(`style[data-plugin-css="${pkgName}/EnabledToggle.css"]`)?.textContent ?? '';
const paneActionsRule = /\.dsh-notify-pane-actions\s*\{([^}]*)\}/.exec(toggleCss)?.[1] ?? '';
const settingsRule = /\.dsh-notify-pane-settings\s*\{([^}]*)\}/.exec(toggleCss)?.[1] ?? '';
check('二级菜单配置按钮热区同原生菜单项',
  paneActionsRule.includes('padding: 4px 0 0') && settingsRule.includes('width: 100%')
    && settingsRule.includes('height: 34px') && settingsRule.includes('padding: 6px 8px')
    && settingsRule.includes('justify-content: flex-start') && settingsRule.includes('text-align: start'));
for (const dispose of effects.splice(0).reverse()) dispose();
check('停用后不残留插件样式', styleKeys().length === 0);
exported.apply(makeCtx('restarted', exported.inject ?? []), synced);
check('重新启用后每张样式各有一份', JSON.stringify(styleKeys()) === JSON.stringify(expectedStyles));
for (const dispose of effects.splice(0).reverse()) dispose();
dom.window.close();

check('apply 期间没有接线错误', errors.length === 0);
for (const error of errors) console.error(`       ${error}`);

console.log(failures.length === 0 ? '\nsmoke: PASS' : `\nsmoke: FAIL (${failures.length})`);
process.exit(failures.length === 0 ? 0 : 1);
