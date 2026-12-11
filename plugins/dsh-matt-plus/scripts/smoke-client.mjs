import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
const bundleEntry = join(root, 'lib', 'client.js');
if (!existsSync(bundleEntry)) throw new Error(`浏览器半边未构建：${bundleEntry}（先跑 pnpm build）`);

const pkgName = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).name;
const styles = [];
const errors = [];
const registrations = [];
const locales = [];
const dictionaries = [];
const forkCalls = [];
const opened = [];
const servedRequests = [];
const configReads = [];
let forkRejects = false;
let forkRejectsAfterCreation = false;

const fakeConfigForm = {
  getSnapshot: () => ({ status: 'ready', value: { grillingEnhanced: false }, writable: true, revision: 1 }),
  subscribe: () => () => {},
  set: async () => true,
};

function makeStyleTag() {
  const tag = { dataset: {}, textContent: '', remove: () => {
    const index = styles.indexOf(tag);
    if (index !== -1) styles.splice(index, 1);
  } };
  return tag;
}

globalThis.document = {
  createElement: () => makeStyleTag(),
  head: { appendChild: (tag) => { styles.push(tag); } },
};

const tolerant = new Proxy({}, {
  get: (_target, key) => (key === 'then' || typeof key === 'symbol' ? undefined : () => tolerant),
});
const platformModules = new Set([
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client',
  '@deepseek-ai/cordis',
  '@deepseek-ai/dsh-client-store',
  '@deepseek-ai/dsh-client-ui-slots',
  '@deepseek-ai/dsh-client-ui-primitives',
]);

let exported;
let loadedId;
globalThis.window = {
  __ModuleLoader__: {
    load: ({ id, factory }) => {
      loadedId = id;
      exported = factory((specifier) => {
        if (!platformModules.has(specifier)) throw new Error(`module table miss: ${specifier}`);
        return tolerant;
      });
    },
  },
};

await import(`${pathToFileURL(bundleEntry).href}?smoke=${String(Date.now())}`);

function makeCtx(declared = [], effects = []) {
  const services = {
    slots: {
      inject: (key, callback) => {
        try {
          callback();
        } catch (error) {
          errors.push(`slots.inject(${key}) threw: ${error?.message}`);
        }
        return () => {};
      },
      register: (options, component) => {
        registrations.push({ name: options.name, key: options.key, id: options.id, locale: options.locale, inject: options.inject, component });
        return () => {};
      },
    },
    locale: { register: (ns, dictionary) => { locales.push(ns); dictionaries.push(dictionary); return () => {}; } },
    sessions: { fork: async ({ onCreated, ...opts }) => {
      forkCalls.push(opts);
      if (forkRejects) throw new Error('fork failed');
      onCreated('child-1');
      if (forkRejectsAfterCreation) throw new Error('rename failed');
      return 'child-1';
    } },
    uiWorkspace: { openSession: (sessionId) => { opened.push(sessionId); } },
    configForms: {
      get: (namespace) => { configReads.push(namespace); return fakeConfigForm; },
      whileServed: (namespaces, register) => { servedRequests.push(namespaces); return register(); },
    },
  };
  const base = {
    on: () => () => {},
    effect: (fn) => {
      const dispose = fn();
      if (typeof dispose === 'function') effects.push(dispose);
      return dispose;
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

function test(name, fn) {
  try {
    fn();
    console.log(`  ✓ [PASS] ${name}`);
  } catch (err) {
    console.error(`  ✗ [FAIL] ${name}: ${err.message}`);
    throw err;
  }
}

async function testAsync(name, fn) {
  try {
    await fn();
    console.log(`  ✓ [PASS] ${name}`);
  } catch (err) {
    console.error(`  ✗ [FAIL] ${name}: ${err.message}`);
    throw err;
  }
}

console.log(`${pkgName} 浏览器半边`);
test('bundle 按包名自注册', () => assert.equal(loadedId, pkgName));
test('导出 apply 与 inject', () => {
  assert.equal(typeof exported.apply, 'function');
  assert.deepEqual(exported.inject, ['locale', 'slots', 'sessions', 'uiWorkspace', 'configForms']);
});

test('守卫会拒绝未声明的服务读取（反例，否则下面的断言都是空转）', () => {
  assert.throws(() => makeCtx().locale, /cannot get property "locale" without inject/);
});
test('ctx.get 对未知服务不抛', () => assert.equal(makeCtx().get('nope'), undefined));

const effects = [];
test('apply() 在守卫下跑得通', () => {
  exported.apply(makeCtx(exported.inject, effects));
  assert.deepEqual(errors, []);
});
test('表单注册进轮次尾部槽位（自有 id），工具行按 wire 工具名照旧注册', () => {
  const tail = registrations.find((entry) => entry.name === 'conversation.chat.turnTail');
  assert.ok(tail !== undefined, '没有注册 conversation.chat.turnTail');
  assert.equal(tail.id, pkgName);
  assert.equal(tail.locale, 'mattPlus');
  assert.equal(typeof tail.component, 'function');
  assert.equal(typeof tail.inject, 'function', '分叉动作要以注入形式交给组件');
  const row = registrations.find((entry) => entry.name === 'tool.call.toolview');
  assert.ok(row !== undefined, '没有注册 tool.call.toolview');
  assert.equal(row.key, 'grilling_form');
  assert.equal(row.locale, 'mattPlus');
  assert.equal(typeof row.component, 'function');
});
test('配置卡挂进插件页的 plugins.bundle.config：key 是包名，注入这份配置', () => {
  assert.deepEqual(servedRequests, [['dsh-matt-plus']], '只在宿主服务这个命名空间期间注册卡片');
  const card = registrations.find((entry) => entry.name === 'plugins.bundle.config');
  assert.ok(card !== undefined, '没有注册 plugins.bundle.config');
  assert.equal(card.key, pkgName);
  assert.equal(card.locale, 'mattPlus');
  assert.equal(typeof card.component, 'function');
  const face = card.inject();
  assert.deepEqual(configReads, ['dsh-matt-plus'], '卡片读的就是这个插件行的配置');
  assert.equal(face.form, fakeConfigForm);
});
test('只注册这三项，不接管官方 key', () => {
  assert.equal(registrations.length, 3);
  assert.equal(registrations.some((entry) => entry.key === 'ask_user_question'), false);
});
test('槽位条目声明的注入在守卫下拿得到会话与工作台服务', () => {
  const tail = registrations.find((entry) => entry.name === 'conversation.chat.turnTail');
  const face = tail.inject('sess-1');
  assert.equal(typeof face.forkAt, 'function');
});
await testAsync('注入的分叉动作：按本轮结束点分叉，然后把子会话打开', async () => {
  const tail = registrations.find((entry) => entry.name === 'conversation.chat.turnTail');
  const pending = tail.inject('sess-1').forkAt(8);
  assert.equal(typeof pending?.then, 'function', 'forkAt 必须把分叉的 Promise 交出来');
  assert.deepEqual(forkCalls, [{ sessionId: 'sess-1', atSeq: 8, increaseTitle: true }]);
  await pending;
  assert.deepEqual(opened, ['child-1']);
});
await testAsync('分叉失败原样抛给调用方，不在这一层吞掉', async () => {
  const tail = registrations.find((entry) => entry.name === 'conversation.chat.turnTail');
  const before = forkCalls.length;
  forkRejects = true;
  try {
    await assert.rejects(() => tail.inject('sess-1').forkAt(9), /fork failed/);
  } finally {
    forkRejects = false;
  }
  assert.equal(forkCalls.length, before + 1, '失败那次也要真的发起过分叉');
  assert.deepEqual(opened, ['child-1'], '分叉失败时不该去开子会话');
});
await testAsync('分叉已创建子会话时，重试打开现有子会话', async () => {
  const tail = registrations.find((entry) => entry.name === 'conversation.chat.turnTail');
  const face = tail.inject('sess-1');
  const before = forkCalls.length;
  forkRejectsAfterCreation = true;
  try {
    await assert.rejects(() => face.forkAt(10), /rename failed/);
  } finally {
    forkRejectsAfterCreation = false;
  }
  await face.forkAt(10);
  assert.equal(forkCalls.length, before + 1);
  assert.deepEqual(opened, ['child-1', 'child-1']);
});
test('字典注册在本插件名字空间下', () => assert.deepEqual(locales, ['mattPlus']));
test('中英文字典键集逐条对齐（丢一条就是页面上某一处空白，而渲染自检只跑中文）', () => {
  assert.equal(dictionaries.length, 1, '没有拿到注册进来的字典');
  const { zh, en } = dictionaries[0];
  assert.ok(Object.keys(zh).length > 0, '字典是空的，下面的断言是空转');
  assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort());
});
test('样式带有包身份，随插件卸载和重新启用', () => {
  assert.deepEqual(styles.map((tag) => tag.dataset.pluginCss), [
    `${pkgName}/GrillingForm.css`,
    `${pkgName}/Settings.css`,
  ]);
  assert.ok(styles[0].textContent.includes('.dsg-form'));
  assert.ok(styles[1].textContent.includes('.dsg-settings'));
  for (const dispose of effects.splice(0).reverse()) dispose();
  assert.equal(styles.length, 0);
  exported.apply(makeCtx(exported.inject, effects));
  assert.equal(styles.length, 2);
  for (const dispose of effects.splice(0).reverse()) dispose();
});

const jsx = readFileSync(join(root, 'src', 'client', 'GrillingForm.tsx'), 'utf8');
const css = readFileSync(join(root, 'src', 'client', 'GrillingForm.css'), 'utf8');
const used = new Set(
  [...jsx.matchAll(/['"]((?:dsg-[A-Za-z0-9-]+\s*)+)['"]/g)]
    .flatMap((match) => match[1].trim().split(/\s+/)),
);
const defined = new Set([...css.matchAll(/\.(dsg-[A-Za-z0-9-]+)/g)].map((match) => match[1]));
test('JSX 里用到的 class 名都在 CSS 里', () => {
  const missing = [...used].filter((name) => !defined.has(name));
  assert.deepEqual(missing, []);
});
test('CSS 里的 class 名都在 JSX 里用到（没有死样式）', () => {
  const dead = [...defined].filter((name) => !used.has(name));
  assert.deepEqual(dead, []);
});

const usedClasses = (source) => new Set(
  [...source.matchAll(/['"]((?:dsg-[A-Za-z0-9-]+\s*)+)['"]/g)]
    .flatMap((match) => match[1].trim().split(/\s+/)),
);
const definedClasses = (sheet) => new Set([...sheet.matchAll(/\.(dsg-[A-Za-z0-9-]+)/g)].map((match) => match[1]));
const settingsJsx = readFileSync(join(root, 'src', 'client', 'Settings.tsx'), 'utf8');
const settingsCss = readFileSync(join(root, 'src', 'client', 'Settings.css'), 'utf8');
test('配置卡：JSX 用到的 class 都在 CSS 里，CSS 里没有死样式', () => {
  const settingsUsed = usedClasses(settingsJsx);
  const settingsDefined = definedClasses(settingsCss);
  assert.ok(settingsUsed.size > 0, '配置卡没有用任何 dsg- class，下面的核对是空转');
  assert.deepEqual([...settingsUsed].filter((name) => !settingsDefined.has(name)), []);
  assert.deepEqual([...settingsDefined].filter((name) => !settingsUsed.has(name)), []);
});
test('配置卡的颜色只取宿主 token，没有写死色值', () => {
  const hardcoded = /#[0-9a-fA-F]{3,8}\b|\brgba?\(/.test(settingsCss);
  assert.equal(hardcoded, false);
});

const controlRule = /\.dsg-optionControl\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
const inputRule = /\.dsg-optionInput\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
const singleRule = /\.dsg-optionSingle \.dsg-optionControl\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
const singleCheckedRule = /\.dsg-optionSingle:has\(\.dsg-optionInput:checked\) \.dsg-optionControl\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
const multiCheckedRule = /\.dsg-option:has\(\.dsg-optionInput:checked\):not\(\.dsg-optionSingle\) \.dsg-optionControl\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
test('画出来的控件：16×16 的方框，位置跟文字第一行对齐', () => {
  assert.notEqual(controlRule, '', '找不到画出来的控件那条规则');
  assert.match(controlRule, /width:\s*16px/);
  assert.match(controlRule, /height:\s*16px/);
  assert.match(controlRule, /margin-top:\s*2px/);
  assert.match(controlRule, /border-radius:\s*4px/, '多选的默认画法是方框');
});
test('原生勾选框只是藏起来，没有被删掉（开关状态与 label 的点击都靠它）', () => {
  assert.notEqual(inputRule, '', '找不到原生勾选框那条规则');
  assert.match(inputRule, /opacity:\s*0/);
  assert.doesNotMatch(inputRule, /display:\s*none|visibility:\s*hidden/, '藏法不能让它拿不到焦点');
});
const listRule = /\.dsg-list\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
const itemRule = /\.dsg-item\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
const questionRule = /\.dsg-question\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
test('题干那一行是题号、题型、题干三列，且三列由整张表定义一次（各题题干左缘才对得齐）', () => {
  assert.match(listRule, /grid-template-columns:\s*20px auto minmax\(0,\s*1fr\)/, '列在题目列表上定义：题号定宽、题型按全表最宽的那个词、题干吃剩下的');
  assert.match(itemRule, /grid-template-columns:\s*subgrid/, '每题接着列表那三列排');
  assert.match(questionRule, /grid-template-columns:\s*subgrid/, '题干那一行也用同一组列');
});

test('题号与题型同一档：字号跟随题干继承，只有题号用等宽数字', () => {
  const sharedRule = /\.dsg-number,\s*\n\.dsg-type\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
  assert.notEqual(sharedRule, '', '题号与题型没有共用那一条');
  assert.match(sharedRule, /--dsw-alias-label-caption/);
  const cssNoComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const typeRule = [...cssNoComments.matchAll(/([^{}]+)\{([^}]*)\}/g)]
    .filter((match) => match[1].trim() === '.dsg-type')
    .map((match) => match[2])
    .join('\n');
  assert.notEqual(typeRule, '', '找不到题型自己那一条规则');
  assert.doesNotMatch(typeRule, /font-size/, '题型不另设字号，才跟题号一样大');
  assert.match(/\.dsg-number\s*\{([^}]*)\}/.exec(css)?.[1] ?? '', /tabular-nums/);
});

test('单选：圈是完整圆形，按仓库约定配 corner-shape: round', () => {
  assert.notEqual(singleRule, '', '找不到单选那条规则');
  assert.match(singleRule, /border-radius:\s*50%/);
  assert.match(singleRule, /corner-shape:\s*round/);
});
test('单选选中态：圈里一个实心点，颜色用与方框同一个 --dsw-alias-brand-primary', () => {
  assert.notEqual(singleCheckedRule, '', '找不到单选选中态的规则');
  assert.match(singleCheckedRule, /--dsw-alias-brand-primary/);
  assert.match(singleCheckedRule, /radial-gradient/);
});
test('多选选中态：方框填品牌色，勾是图标画的（不是圆圈那个点）', () => {
  assert.notEqual(multiCheckedRule, '', '找不到多选选中态的规则');
  assert.match(multiCheckedRule, /--dsw-alias-brand-primary/);
  assert.doesNotMatch(multiCheckedRule, /radial-gradient/, '方框里不画点');
});

const require = createRequire(import.meta.url);
const primitivesEntry = require.resolve('@deepseek-ai/dsh-client-ui-primitives/client');
const primitiveExports = new Set(
  [...readFileSync(primitivesEntry, 'utf8').matchAll(/\bexports\.([A-Za-z_$][\w$]*)\s*=/g)]
    .map((match) => match[1]),
);
const primitiveImports = new Set();
for (const file of readdirSync(join(root, 'src', 'client'))) {
  if (!/\.(?:jsx?|tsx?)$/.test(file)) continue;
  const source = readFileSync(join(root, 'src', 'client', file), 'utf8');
  for (const match of source.matchAll(/import\s*\{([^}]*)\}\s*from\s*'@deepseek-ai\/dsh-client-ui-primitives'/g)) {
    for (const name of match[1].split(',')) {
      const identifier = name.trim().split(/\s+as\s+/)[0];
      if (identifier.length > 0) primitiveImports.add(identifier);
    }
  }
}
test('引到的 ui-primitives 名字都在安装副本的导出表里（成对改名后漏改即失败）', () => {
  assert.ok(primitiveImports.size > 0, '没有从 ui-primitives 引任何东西，下面的核对是空转');
  assert.ok(primitiveExports.size > 0, '没有从客户端产物解析到导出表');
  const missing = [...primitiveImports].filter((name) => !primitiveExports.has(name));
  assert.deepEqual(missing, []);
});

const renderScript = readFileSync(join(root, 'scripts', 'test-render.mjs'), 'utf8');
const stubBlock = /const primitives = \{(.*?)\n\};/s.exec(renderScript)?.[1] ?? '';
const stubbedPrimitives = new Set(
  [...stubBlock.matchAll(/^\s*([A-Za-z_][A-Za-z0-9_]*):/gm)].map((match) => match[1]),
);
test('渲染替身表覆盖源码引到的每一个 ui-primitives 名字（漏一个＝那处是 undefined、且那条分支没被测到）', () => {
  assert.ok(stubbedPrimitives.size > 0, '没解析到替身表，下面的核对是空转');
  const unstubbed = [...primitiveImports].filter((name) => !stubbedPrimitives.has(name));
  assert.deepEqual(unstubbed, [], '这些名字在渲染自检里是 undefined');
});
test('渲染替身表没有用不到的替身（死替身会让人以为那一处被测过）', () => {
  const dead = [...stubbedPrimitives].filter((name) => !primitiveImports.has(name));
  assert.deepEqual(dead, []);
});

console.log('  浏览器半边：全部通过');
