import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve, relative } from 'node:path';
import test from 'node:test';
import { requireParser } from './comments.mjs';

const ts = requireParser()('typescript');
const root = resolve(import.meta.dirname, '../..');
const configSlots = new Set(['plugins.bundle.config', 'plugins.row.config', 'plugins.bundle.settings']);
const officialItemSlots = new Set(['plugins.item', 'plugins.item.control']);
const keyedSlots = new Set(['plugins.bundle.config', 'plugins.row.config']);
const slots = new Set([...configSlots, ...officialItemSlots]);
const primitives = '@deepseek-ai/dsh-client-ui-primitives';
const foldButtonClasses = new Set(['my-dsh-fold', 'dsh-notify-toggle']);

export const configPageExemptions = new Map([
  ['plugins/dsh-enhance-prompt/upstream/client.mjs#plugins.bundle.config',
    { owner: 'dsh-enhance-prompt', reason: 'upstream/client.mjs 上游同步结构（自绘 PluginConfig 草稿表单），保持上游同步形态' }],
  ['plugins/dsh-subagent-judge-dispatch/src/client/settings/ui.tsx#plugins.bundle.config',
    { owner: 'dsh-subagent-judge-dispatch', reason: 'src/client/settings/ui.tsx 带 design/log 标签页的自定义面板' }],
]);

export function unusedExemptions(entries, exemptions) {
  const byKey = new Map(entries.map(entry => [entry.exemptionKey, entry]));
  const stale = [];
  for (const key of exemptions.keys()) {
    const entry = byKey.get(key);
    if (!entry || entry.sharedConfigPage) stale.push(key);
  }
  return stale;
}

function inspectControls(files, { sharedPagePath = resolve(root, 'tools/ui/config-page.tsx') } = {}) {
  const sources = new Map(Object.entries(files).map(([path, text]) => [resolve(root, path), text]));
  const sharedPageResolved = resolve(sharedPagePath);
  const options = { allowJs: true, noLib: true, types: [], jsx: ts.JsxEmit.Preserve, moduleResolution: ts.ModuleResolutionKind.Bundler };
  const host = ts.createCompilerHost(options);
  host.fileExists = path => sources.has(path);
  host.readFile = path => sources.get(path);
  host.directoryExists = () => true;
  const program = ts.createProgram([...sources.keys()], options, host);
  const checker = program.getTypeChecker();
  const seen = new Set();
  const errors = [];
  const pages = [];
  const configEntries = [];
  const controls = [];
  const required = new Map();

  function declaration(node) {
    let symbol = checker.getSymbolAtLocation(node);
    if (symbol?.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
    return symbol?.valueDeclaration;
  }

  function properties(node, depth = 0) {
    if (!node || depth > 10) return [];
    if (ts.isIdentifier(node)) return properties(declaration(node)?.initializer, depth + 1);
    if (ts.isAsExpression(node) || ts.isParenthesizedExpression(node)) return properties(node.expression, depth + 1);
    return [...(node.properties ?? [])].flatMap(p => ts.isSpreadAssignment(p) || ts.isJsxSpreadAttribute(p)
      ? properties(p.expression, depth + 1) : [p]);
  }

  function value(node, depth = 0) {
    if (!node || depth > 10) return;
    if (ts.isJsxExpression(node)) return value(node.expression, depth + 1);
    if (ts.isStringLiteralLike(node)) return node.text;
    if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
    if (ts.isIdentifier(node)) return value(declaration(node)?.initializer, depth + 1);
    if (ts.isAsExpression(node) || ts.isParenthesizedExpression(node)) return value(node.expression, depth + 1);
  }

  function location(node) {
    const source = node.getSourceFile();
    return `${relative(root, source.fileName)}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
  }

  function unwrapExpr(node) {
    let cur = node;
    while (cur && (ts.isParenthesizedExpression(cur) || ts.isAsExpression(cur)
      || ts.isSatisfiesExpression?.(cur) || ts.isNonNullExpression?.(cur) || cur.kind === ts.SyntaxKind.AsExpression || cur.kind === ts.SyntaxKind.SatisfiesExpression)) {
      cur = cur.expression;
    }
    return cur;
  }

  function isSlotsExpr(node) {
    const target = unwrapExpr(node);
    if (!target) return false;
    if (ts.isIdentifier(target)) return target.text === 'slots' || target.text === 'slotsContract';
    if (ts.isPropertyAccessExpression(target)) return target.name.text === 'slots' || target.name.text === 'slotsContract';
    return false;
  }

  function isSlotsRegister(expr) {
    if (ts.isPropertyAccessExpression(expr) && expr.name.text === 'register') {
      return isSlotsExpr(expr.expression);
    }
    if (ts.isIdentifier(expr) && expr.text === 'register') {
      const vd = checker.getSymbolAtLocation(expr)?.valueDeclaration;
      if (vd && ts.isBindingElement(vd) && ts.isObjectBindingPattern(vd.parent)
          && ts.isVariableDeclaration(vd.parent.parent)) {
        return /\bslots\b/.test(vd.parent.parent.initializer?.getText() ?? '');
      }
    }
    return false;
  }

  function usesSharedConfigPage(componentExpr) {
    const visitedDecls = new Set();
    const followable = new Set([...sources.keys()].map(file => resolve(file)));

    function isSharedTag(expr) {
      const tagIdent = ts.isPropertyAccessExpression(expr) ? expr.name : expr;
      if (!ts.isIdentifier(tagIdent) && !ts.isIdentifier(expr)) return false;
      const sym = checker.getSymbolAtLocation(tagIdent);
      if (!sym) return false;
      const resolved = sym.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(sym) : sym;
      const decl = resolved.valueDeclaration;
      return Boolean(decl && resolved.name === 'ConfigPage'
        && resolve(decl.getSourceFile().fileName) === sharedPageResolved);
    }

    function checkComponent(node, depth = 0) {
      if (!node || found || depth > 15) return Boolean(found);
      let target = node;
      while (ts.isParenthesizedExpression(target) || ts.isAsExpression(target)) target = target.expression;
      if (ts.isIdentifier(target)) {
        const decl = declaration(target);
        if (!decl || visitedDecls.has(decl)) return false;
        visitedDecls.add(decl);
        return checkComponent(decl, depth + 1);
      }
      if (ts.isVariableDeclaration(target)) return checkComponent(target.initializer, depth + 1);
      const bodyRoot = ts.isFunctionLike(target) ? target.body : target;

      function collectExprRef(expr) {
        if (found) return;
        let sym = checker.getSymbolAtLocation(expr);
        if (!sym) return;
        if (sym.flags & ts.SymbolFlags.Alias) sym = checker.getAliasedSymbol(sym);
        const decl = sym.valueDeclaration;
        if (!decl || visitedDecls.has(decl) || !followable.has(resolve(decl.getSourceFile().fileName))) return;
        if (ts.isFunctionDeclaration(decl) || ts.isClassDeclaration(decl)) {
          visitedDecls.add(decl);
          checkComponent(decl, depth + 1);
        } else if (ts.isVariableDeclaration(decl) && decl.initializer) {
          const init = decl.initializer;
          if (ts.isArrowFunction(init) || ts.isFunctionExpression(init) || ts.isJsxElement(init)
              || ts.isJsxSelfClosingElement(init) || ts.isCallExpression(init)) {
            visitedDecls.add(decl);
            checkComponent(decl, depth + 1);
          }
        }
      }

      function walk(n) {
        if (found || !n || ts.isTypeNode(n)) return;
        if (ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) {
          if (isSharedTag(n.tagName)) {
            found = true;
            return;
          }
          const tag = n.tagName;
          const refTarget = ts.isPropertyAccessExpression(tag) ? tag.name : tag;
          if (ts.isIdentifier(refTarget) && /^[A-Z]/.test(refTarget.text)) collectExprRef(refTarget);
        } else if (ts.isCallExpression(n)) {
          const fn = n.expression.getText().split('.').pop();
          if (['h', 'createElement', 'jsx', 'jsxs'].includes(fn) && n.arguments[0]) {
            if (isSharedTag(n.arguments[0])) {
              found = true;
              return;
            }
            const arg = n.arguments[0];
            if (ts.isIdentifier(arg) || ts.isPropertyAccessExpression(arg)) collectExprRef(arg);
          }
        }
        ts.forEachChild(n, walk);
      }

      walk(bodyRoot ?? target);
      return Boolean(found);
    }

    let found = false;
    checkComponent(componentExpr);
    return found;
  }

  function check(node, tag, attrs) {
    const props = new Map(attrs.map(attr => [attr.name?.text, attr.initializer]));
    const prop = name => value(props.get(name));
    const enabled = name => props.has(name) && prop(name) !== false;
    const fail = message => errors.push(`${location(node)} ${message}`);
    const name = value(tag) ?? tag.text ?? tag.name?.text;
    const classes = prop('className')?.split(/\s+/u).filter(Boolean) ?? [];
    const binding = checker.getSymbolAtLocation(tag)?.declarations?.[0];
    const imported = binding && ts.isImportSpecifier(binding) ? binding : undefined;
    const destructured = binding && ts.isBindingElement(binding) && ts.isObjectBindingPattern(binding.parent)
      ? binding.parent.parent.initializer : undefined;
    const requiredFrom = destructured && ts.isCallExpression(destructured) && destructured.expression.text === 'require'
      ? value(destructured.arguments[0]) : undefined;
    const init = binding?.initializer;
    const target = init && ts.isBinaryExpression(init) && init.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken ? init.left : init;
    const member = target && ts.isPropertyAccessExpression(target) ? target : ts.isPropertyAccessExpression(tag) ? tag : undefined;
    const kind = imported?.propertyName?.text ?? member?.name.text ?? (requiredFrom && binding.propertyName?.text) ?? name;
    const type = prop('type');
    if (name === 'select' && !enabled('multiple')) return fail('配置单选框请使用宿主 Menu');
    if (prop('role') === 'switch' || (name === 'input' && type === 'checkbox')) return fail('开关请使用宿主 Switch');
    if (name === 'button' && props.has('aria-expanded') && !props.has('aria-haspopup')
        && classes.some(cls => foldButtonClasses.has(cls))) return;
    if (name === 'button' || prop('role') === 'button' || (name === 'input' && ['button', 'submit', 'reset'].includes(type))) return fail('按钮请使用宿主 Button');
    if (!['Button', 'Switch', 'Menu'].includes(kind)) return;
    const namespace = member && checker.getSymbolAtLocation(member.expression)?.declarations?.[0];
    const source = imported?.parent.parent.parent.moduleSpecifier.text ?? (namespace && ts.isNamespaceImport(namespace)
      ? namespace.parent.parent.moduleSpecifier.text : undefined);
    const module = source ?? requiredFrom ?? required.get(namespace);
    if (![primitives, `${primitives}/client`].includes(module)) fail(`${kind} 必须来自 DSH 控件库`);
    controls.push(kind);
    if (kind === 'Menu') {
      if (!props.has('selectedId')) return;
      if (prop('className') !== 'my-dsh-choice' || !enabled('portal')) fail('单选菜单请使用 my-dsh-choice 和 portal');
      if (prop('selection') === 'fill') fail('单选菜单请保留右侧勾选');
      return;
    }
    const menu = kind === 'Button' && classes.includes('my-dsh-menu') && prop('aria-haspopup') === 'menu' && prop('variant') === 'outline';
    if (kind === 'Button' && prop('aria-haspopup') === 'menu' && !menu) return fail('菜单触发器请使用 outline 和 my-dsh-menu');
    if (props.has('style') || (props.has('className') && !menu && !(kind === 'Button' && prop('className') === 'my-dsh-fold'))) fail(`${kind} 请沿用宿主样式`);
    if (kind === 'Button' && (!menu || props.has('size')) && prop('size') !== 'sm') fail('配置按钮请使用 size="sm"');
  }

  function visit(node) {
    if (!node || seen.has(node) || ts.isTypeNode(node)) return;
    seen.add(node);
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) check(node, node.tagName, properties(node.attributes));
    if (ts.isCallExpression(node) && ['h', 'createElement', 'jsx', 'jsxs'].includes(node.expression.name?.text ?? node.expression.text)) {
      const [tag, props] = node.arguments;
      if (tag) check(node, tag, properties(props));
    }
    if (ts.isIdentifier(node)) {
      const target = declaration(node);
      if (target && (ts.isFunctionDeclaration(target) || ts.isVariableDeclaration(target) || ts.isClassDeclaration(target))) visit(target);
    }
    ts.forEachChild(node, visit);
  }

  function findPages(node) {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'require') {
      const parent = node.parent;
      const target = ts.isVariableDeclaration(parent) ? parent.name : ts.isBinaryExpression(parent) ? parent.left : undefined;
      const binding = target && checker.getSymbolAtLocation(target)?.declarations?.[0];
      if (binding) required.set(binding, value(node.arguments[0]));
    }
    if (ts.isCallExpression(node) && isSlotsRegister(node.expression)) {
      const [config, component] = node.arguments;
      const name = properties(config).find(p => p.name?.text === 'name');
      const slotName = value(name?.initializer);
      if (slots.has(slotName)) {
        if (keyedSlots.has(slotName)) {
          const keyProp = properties(config).find(p => p.name?.text === 'key');
          if (!keyProp) {
            errors.push(`${location(node)} keyed 配置 slot ${slotName} 注册缺少 key 属性（宿主按 entryKey 分发）`);
          } else if (slotName === 'plugins.row.config') {
            const kv = value(keyProp.initializer);
            if (typeof kv === 'string' && !kv.includes('#')) {
              errors.push(`${location(node)} plugins.row.config 的 key 应为 <package name>#<row id>（现为 ${kv}）`);
            }
          }
        }
        pages.push(location(node));
        visit(component);
        const relFile = relative(root, node.getSourceFile().fileName);
        if (configSlots.has(slotName)) {
          configEntries.push({
            exemptionKey: `${relFile}#${slotName}`,
            slotName,
            location: location(node),
            sharedConfigPage: usesSharedConfigPage(component),
          });
        }
      }
    }
    ts.forEachChild(node, findPages);
  }
  program.getSourceFiles().forEach(findPages);
  return { pages, controls, errors, configEntries };
}

test('插件配置页统一使用宿主按钮、开关和菜单', () => {
  const paths = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z', '--', 'plugins', 'tools/ui'], { cwd: root, encoding: 'utf8' }).split('\0')
    .filter(path => existsSync(resolve(root, path)) && /\.[cm]?[jt]sx?$/u.test(path) && !/\/(?:tests?|scripts|dist|lib|node_modules)\//u.test(path));
  const { pages, controls, errors } = inspectControls(Object.fromEntries(paths.map(path => [path, readFileSync(resolve(root, path), 'utf8')])));
  console.log(`${pages.length} 个配置入口，${controls.length} 个宿主控件`);
  assert.ok(pages.length && controls.length);
  assert.deepEqual(errors, []);
});

test('配置页使用共享 ConfigPage 且豁免表无过期项', () => {
  const paths = execFileSync('git', ['ls-files', '-co', '--exclude-standard', '-z', '--', 'plugins', 'tools/ui'], { cwd: root, encoding: 'utf8' }).split('\0')
    .filter(path => existsSync(resolve(root, path)) && /\.[cm]?[jt]sx?$/u.test(path) && !/\/(?:tests?|scripts|dist|lib|node_modules)\//u.test(path));
  const { configEntries } = inspectControls(Object.fromEntries(paths.map(path => [path, readFileSync(resolve(root, path), 'utf8')])));
  for (const entry of configEntries) {
    if (configPageExemptions.has(entry.exemptionKey)) continue;
    assert.ok(entry.sharedConfigPage, `${entry.location} 配置页未使用共享组件 ConfigPage（tools/ui/config-page.tsx）且未登记豁免`);
  }
  assert.deepEqual(unusedExemptions(configEntries, configPageExemptions), []);
});

test('跟踪跨文件配置组件并排除其他槽位', () => {
  const result = inspectControls({
    'entry.ts': `import { Page, slot } from './ui.js';
      slots.register({ name: slot, key: '@scope/pkg#row' }, Page);
      slots.register({ name: 'conversation.input.right' }, () => h('button', {}));`,
    'ui.tsx': `import { Button as Action, Switch } from '${primitives}';
      export const slot = 'plugins.row.config' as const;
      const Rows = () => <><Action size="sm"/><Switch/><button/><input type="checkbox"/></>;
      export const Page = () => <Rows/>`,
  });
  assert.deepEqual(result.controls, ['Button', 'Switch']);
  assert.equal(result.errors.length, 2);
  assert.match(result.errors[0], /ui.tsx:3 .*Button/u);
  assert.match(result.errors[1], /ui.tsx:3 .*Switch/u);
});

test('检查 JSX 与工厂创建的自绘、改样式和尺寸不一致的控件', () => {
  const result = inspectControls({
    'panel.tsx': `import { Button, Switch } from '${primitives}/client';
      slots.register({ name: 'plugins.row.config', key: '@scope/pkg#row' }, () => <>
        <Switch className="custom"/><Button size="lg"/><Button size="sm" style={{ padding: 0 }}/>
        <button aria-expanded={open}/><button className="my-dsh-fold" aria-expanded={open}/><Button className="my-dsh-menu" aria-haspopup="menu" variant="outline"/>
      </>);`,
    'legacy.mjs': `ctx.slots.register({ name: 'plugins.bundle.config', key: 'pkg' }, () => [
      h('button', { role: 'switch' }), React.createElement('button', {}),
    ]);`,
  });
  assert.deepEqual(result.errors.map(error => error.split(' ')[0]), ['panel.tsx:3', 'panel.tsx:3', 'panel.tsx:3', 'panel.tsx:4', 'legacy.mjs:2', 'legacy.mjs:2']);
});

test('拒绝非 slots 对象的 register 误判与未注册 slot 字面量误报', () => {
  const result = inspectControls({
    'other.ts': `connection.fetch.register({ name: 'plugins.row.config' }, () => <button/>);
      foo.require('plugins.bundle.config');
      const SLOT = 'plugins.row.config';
      if (SLOT === location) console.log(SLOT);`,
  });
  assert.equal(result.pages.length, 0);
  assert.deepEqual(result.errors, []);
});

test('只接受 slots 解构出的 register，并校验 keyed 配置 slot 的 key', () => {
  const ok = inspectControls({
    'ok.ts': `const { register } = ctx.slots;
      register({ name: 'plugins.bundle.config', key: 'pkg' }, () => null);`,
  });
  assert.equal(ok.pages.length, 1);
  assert.deepEqual(ok.errors, []);
  const bad = inspectControls({
    'bad.ts': `slots.register({ name: 'plugins.bundle.config' }, Page);
      slots.register({ name: 'plugins.row.config', key: 'no-hash' }, Page);`,
  });
  assert.equal(bad.errors.length, 2, bad.errors.join('\n'));
  assert.match(bad.errors[0], /缺少 key/u);
  assert.match(bad.errors[1], /#<row id>/u);
});

test('拒绝替代开关、伪菜单和参数对象中的自绘控件', () => {
  const { errors } = inspectControls({
    'sample.mjs': `const ui = require("${primitives}");
      const Switch = Other.Switch;
      const props = { type: 'checkbox' };
      const slot = { name: 'plugins.bundle.config', key: 'pkg' };
      ctx.slots.register(slot, () => [
        h(Switch, {}), h('input', props),
        h(ui.Button, { className: 'my-dsh-menu', size: 'sm' }),
        h(ui.Switch, {}),
      ]);`,
  });
  assert.equal(errors.length, 3, errors.join('\n'));
  assert.match(errors[0], /控件库/u);
  assert.match(errors[1], /开关/u);
  assert.match(errors[2], /宿主样式/u);
});

test('显式关闭 multiple 或 portal 不能绕过单选控件检查', () => {
  const { errors } = inspectControls({
    'flags.tsx': `import { Menu } from '${primitives}';
      const off = false;
      slots.register({ name: 'plugins.bundle.config', key: 'flags' }, () => <>
        <select multiple={false}/><select multiple={true}/>
        <Menu className="my-dsh-choice" portal={off} selectedId={value}/>
        {React.createElement('select', { multiple: false })}
      </>);`,
  });
  assert.deepEqual(errors.map(error => error.split(' ')[0]), ['flags.tsx:4', 'flags.tsx:5', 'flags.tsx:6']);
});

test('单选菜单保留右侧勾选，操作菜单可按需高亮', () => {
  const { errors } = inspectControls({
    'choices.tsx': `import { Menu } from '${primitives}';
      slots.register({ name: 'plugins.row.config', key: '@scope/pkg#row' }, () => <>
        <Menu selection="fill" portal/>
        <Menu className="my-dsh-choice" selectedId={value} portal selection="check"/>
        <Menu className="my-dsh-choice" selectedId={value} portal selection="fill"/>
      </>);`,
  });
  assert.equal(errors.length, 1);
  assert.match(errors[0], /choices.tsx:5 .*勾选/u);
});

test('解构宿主控件时识别模块来源和本地别名', () => {
  const { controls, errors } = inspectControls({
    'client.mjs': `const { Button, Switch: Toggle } = require('${primitives}');
      const { Switch: Other } = require('other');
      slots.register({ name: 'plugins.bundle.config', key: 'pkg' }, () => [
        h(Button, {size: 'sm'}), h(Toggle, {}), h(Other, {}),
      ]);`,
  });
  assert.deepEqual(controls, ['Button', 'Switch', 'Switch']);
  assert.equal(errors.length, 1);
  assert.match(errors[0], /Switch 必须来自 DSH 控件库/u);
});

test('配置单选框使用宿主菜单，区分操作菜单与多选列表', () => {
  const { errors } = inspectControls({
    'dropdown.tsx': `import { Menu, Button } from '${primitives}';
      slots.register({ name: 'plugins.bundle.config', key: 'pkg' }, () => <>
        <select/><select multiple/><Menu portal items={actions}/>
        <Menu selectedId={value} items={items}/>
        <Button size="sm" aria-haspopup="menu"/>
        <Menu className="my-dsh-choice" portal minWidthFromAnchor selectedId={value} />
        {React.createElement('select', {})}
      </>);`,
  });
  assert.deepEqual(errors.map(error => error.split(' ')[0]), ['dropdown.tsx:3', 'dropdown.tsx:4', 'dropdown.tsx:5', 'dropdown.tsx:7']);
});

test('usesSharedConfigPage 追踪真实共享组件并拒绝本地同名冒充', () => {
  const shared = 'export function ConfigPage(p: any) { return p.children; }';
  const run = (body) => inspectControls({
    'tools/ui/config-page.tsx': shared,
    'entry.tsx': body,
  });
  assert.equal(run(`import { ConfigPage } from './tools/ui/config-page.js'; slots.register({ name: 'plugins.bundle.config', key: 'a' }, () => <ConfigPage/>);`).configEntries[0].sharedConfigPage, true);
  assert.equal(run(`import { ConfigPage as P } from './tools/ui/config-page.js'; slots.register({ name: 'plugins.bundle.config', key: 'a' }, () => <P/>);`).configEntries[0].sharedConfigPage, true);
  assert.equal(run(`import { ConfigPage } from './tools/ui/config-page.js'; const h = (...a: any[]) => null; slots.register({ name: 'plugins.bundle.config', key: 'a' }, () => h(ConfigPage, null));`).configEntries[0].sharedConfigPage, true);
  const fake = run(`function ConfigPage(p: any) { return null; } slots.register({ name: 'plugins.bundle.config', key: 'a' }, () => <ConfigPage/>);`);
  assert.equal(fake.configEntries[0].sharedConfigPage, false);
});
