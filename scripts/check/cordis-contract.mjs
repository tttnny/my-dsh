#!/usr/bin/env node
import { createRequire } from 'node:module';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { repoRoot } from '../../tools/lib/repo.mjs';
import { requireParser } from './comments.mjs';

export function isDottedAssocKey(key) {
  return key === 'connection.authentication' || /^remote\.[A-Za-z0-9_]+$/u.test(key) || /^uiSession\.[A-Za-z0-9_]+$/u.test(key);
}

function colonKey(key) {
  return key.replace('.', ':');
}

export function inspectCordisSource(path, text, ts) {
  const isTsx = /\.[cm]?tsx$/u.test(path);
  const sf = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, isTsx ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const errors = [];
  const loc = node => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
  const timerHelpers = [];

  function declaredInjectStrings() {
    const out = new Set();
    (function scan(n) {
      if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.name.text === 'inject'
          && n.initializer && ts.isArrayLiteralExpression(n.initializer)) {
        for (const el of n.initializer.elements) if (ts.isStringLiteralLike(el)) out.add(el.text);
      }
      if (ts.isPropertyAssignment(n) && propName(n.name) === 'inject' && ts.isArrayLiteralExpression(n.initializer)) {
        for (const el of n.initializer.elements) if (ts.isStringLiteralLike(el)) out.add(el.text);
      }
      ts.forEachChild(n, scan);
    })(sf);
    return out;
  }

  function propName(nameNode) {
    if (ts.isIdentifier(nameNode) || ts.isStringLiteralLike(nameNode)) return nameNode.text;
    return undefined;
  }

  function isFiberExpression(expr) {
    if (ts.isIdentifier(expr)) return /fiber$/iu.test(expr.text);
    if (ts.isPropertyAccessExpression(expr)) return /fiber$/iu.test(expr.name.text);
    return false;
  }

  function isFiberInject(expr) {
    return ts.isPropertyAccessExpression(expr) && expr.name.text === 'inject' && isFiberExpression(expr.expression);
  }

  function isFiberInjectWrite(target) {
    if (isFiberInject(target)) return true;
    return (ts.isPropertyAccessExpression(target) || ts.isElementAccessExpression(target))
      && isFiberInject(target.expression);
  }

  (function visit(n) {
    if (ts.isStringLiteralLike(n) && isDottedAssocKey(n.text)) {
      errors.push({ line: loc(n), message: `关联服务键 '${n.text}' 请改用 ':'：'${colonKey(n.text)}'（属性访问 ctx.${n.text} 保持不变；P19 兼容层后续会移除）` });
    }
    if (ts.isStringLiteralLike(n) && n.text === 'INACTIVE_EFFECT') {
      errors.push({ line: loc(n), message: `'INACTIVE_EFFECT' 错误码已拆分为 'NOT_LIVE' 与 'DISPOSED'（cordis-fiber-error）` });
    }
    if (ts.isImportDeclaration(n) && ts.isStringLiteralLike(n.moduleSpecifier) && n.moduleSpecifier.text === '@deepseek-ai/cordis'
        && n.importClause?.namedBindings && ts.isNamedImports(n.importClause.namedBindings)) {
      for (const el of n.importClause.namedBindings.elements) {
        const name = el.propertyName ? el.propertyName.text : el.name.text;
        if (name === 'isBailed') errors.push({ line: loc(el), message: `isBailed 已从 @deepseek-ai/cordis 移除：改用 @deepseek-ai/cosmokit 的 isNullable 并取反（cordis-bail-result）` });
        if (name === 'CordisError') errors.push({ line: loc(el), message: `CordisError 已重命名为 FiberError：跨副本用 FiberError.is(error) 判断（cordis-fiber-error）` });
        if (name === 'isConstructor') errors.push({ line: loc(el), message: `isConstructor 已从 @deepseek-ai/cordis 移除：改用 Object.getOwnPropertyDescriptor(callback, 'prototype')?.writable === false（cordis-class-dispatch）` });
        if (name === 'Plugin') errors.push({ line: loc(el), message: `Plugin 类型已从 @deepseek-ai/cordis 移除：导入 Component 并用 Component.* 标注插件值（cordis-component-type）` });
      }
    }
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)) {
      const method = n.expression.name.text;
      const owner = n.expression.expression.getText(sf);
      if (['inject', 'get', 'provide', 'set', 'isolate', 'intercept'].includes(method) && n.arguments[0]) {
        const a0 = n.arguments[0];
        const els = ts.isStringLiteralLike(a0) ? [a0] : ts.isArrayLiteralExpression(a0) ? a0.elements : [];
        for (const el of els) {
          if (ts.isStringLiteralLike(el) && el.text === 'timer') {
            errors.push({ line: loc(el), message: `'timer' 服务键已改名为 'std:timer'（注入 'timer' 会导致插件不激活）` });
          }
        }
      }
      if (method === 'get' && (owner === 'ctx' || owner.endsWith('.ctx')) && n.arguments.length >= 2) {
        errors.push({ line: loc(n), message: `ctx.get 不再接受第二参 strict：删除第二参，用属性读取或 ctx.fiber.isReady / isLive 判断（cordis-get-visibility）` });
      }
      if (['timeout', 'interval', 'throttle', 'debounce', 'setTimeout', 'setInterval'].includes(method)) {
        if (owner === 'ctx' || owner.endsWith('.ctx')) timerHelpers.push({ node: n, label: `${owner}.${method}()` });
      }
      if (method === 'await' && isFiberExpression(n.expression.expression)) {
        errors.push({ line: loc(n), message: `fiber.await() 已弃用：需要激活用 await fiber，只需结果或清理用 await fiber.settle()（cordis-fiber-settle）` });
      }
    }
    if (ts.isPropertyAccessExpression(n) && ['reflect', 'registry', 'accessor', 'mixin'].includes(n.name.text)) {
      const owner = n.expression.getText(sf);
      if (owner === 'ctx' || owner.endsWith('.ctx')) {
        const replacement = n.name.text === 'registry' ? 'ctx[Context.components]' : 'ctx[Context.services]';
        errors.push({ line: loc(n), message: `${owner}.${n.name.text} 是 Cordis 的 deprecated 别名：改用 ${replacement}（cordis-symbol-hosts）` });
      }
    }
    if ((ts.isPropertyAssignment(n) || ts.isVariableDeclaration(n))
        && (ts.isPropertyAssignment(n) ? propName(n.name) === 'inject' : ts.isIdentifier(n.name) && n.name.text === 'inject')
        && ts.isArrayLiteralExpression(n.initializer)) {
      for (const el of n.initializer.elements) {
        if (ts.isStringLiteralLike(el) && el.text === 'timer') {
          errors.push({ line: loc(el), message: `inject 中 'timer' 已改名为 'std:timer'` });
        }
      }
    }
    if (ts.isPropertyAccessExpression(n) && n.name.text === 'timer') {
      const base = n.expression.getText(sf);
      if (base === 'ctx' || base.endsWith('.ctx')) {
        errors.push({ line: loc(n), message: `'${base}.timer' 已移除，改用 ctx.get('std:timer') 或 ctx.std?.timer` });
      }
    }
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)
        && ['on', 'once'].includes(n.expression.name.text) && n.arguments.length >= 3) {
      const third = n.arguments[2];
      if (third.kind === ts.SyntaxKind.TrueKeyword || third.kind === ts.SyntaxKind.FalseKeyword) {
        errors.push({ line: loc(n), message: `ctx.${n.expression.name.text} 第三参不再接受布尔值：true 改为 { prepend: true }，false 直接省略第三参` });
      }
    }
    if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.EqualsToken && isFiberInjectWrite(n.left)) {
      errors.push({ line: loc(n.left), message: `fiber.inject 从 0.4.1-alpha.2 起只读且不再反映原地修改：改用 fiber.setInject({ ...fiber.inject, 服务名: 配置 })，移除服务时在新声明中省略该键（cordis-fiber-inject）` });
    }
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)
        && n.expression.getText(sf) === 'Object.assign' && n.arguments[0] && isFiberInject(n.arguments[0])) {
      errors.push({ line: loc(n), message: `fiber.inject 从 0.4.1-alpha.2 起只读且不再反映原地修改：Object.assign(fiber.inject, ...) 改为 fiber.setInject({ ...fiber.inject, ... })，移除服务时在新声明中省略该键（cordis-fiber-inject）` });
    }
    ts.forEachChild(n, visit);
  })(sf);

  if (timerHelpers.length > 0) {
    const injected = declaredInjectStrings();
    for (const h of timerHelpers) {
      if (!injected.has('std:timer')) {
        errors.push({ line: loc(h.node), message: `调用 ${h.label} 需要在插件 inject 中声明 'std:timer'` });
      }
    }
  }
  return errors;
}

export function inspectCordisYaml(path, text) {
  const req = createRequire(requireParser().resolve('@deepseek-ai/cordis-plugin-include'));
  const YAML = req('yaml');
  const lineCounter = new YAML.LineCounter();
  const doc = YAML.parseDocument(text, { lineCounter, keepSourceTokens: true });
  const errors = [];
  function visit(node) {
    if (YAML.isMap(node)) {
      for (const pair of node.items) {
        const key = pair.key?.value;
        if ((key === 'isolate' || key === 'intercept') && YAML.isMap(pair.value)) {
          for (const inner of pair.value.items) {
            const innerKey = String(inner.key?.value ?? '');
            if (isDottedAssocKey(innerKey)) {
              errors.push({ line: lineCounter.linePos(inner.key.range[0]).line, message: `${key} 中的服务键 '${innerKey}' 请改用 ':'：'${colonKey(innerKey)}'` });
            } else if (innerKey === 'timer') {
              errors.push({ line: lineCounter.linePos(inner.key.range[0]).line, message: `${key} 中的 'timer' 服务键已改名为 'std:timer'` });
            }
          }
        }
      }
      for (const pair of node.items) visit(pair.value);
    } else if (YAML.isSeq(node)) {
      for (const item of node.items) visit(item);
    } else if (YAML.isPair?.(node)) {
      visit(node.value);
    }
  }
  visit(doc.contents);
  return errors;
}

export function collectCordisFiles(root) {
  const out = [];
  function walk(dir) {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      if (['node_modules', 'lib', 'dist', 'tmp'].includes(entry.name)) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else {
        const rel = relative(root, full).split('\\').join('/');
        if (/\/upstream\/client\.js$/u.test(rel) || rel.endsWith('pnpm-lock.yaml')) continue;
        if (/\.(?:[cm]?[jt]sx?)$/u.test(rel) || /\.ya?ml$/u.test(rel)) out.push(rel);
      }
    }
  }
  walk(join(root, 'plugins'));
  return out.sort();
}

export function runCordisContract(root = repoRoot(import.meta.dirname)) {
  const ts = requireParser()('typescript');
  const issues = [];
  for (const rel of collectCordisFiles(root)) {
    const text = readFileSync(join(root, rel), 'utf8');
    const found = /\.ya?ml$/u.test(rel) ? inspectCordisYaml(rel, text) : inspectCordisSource(rel, text, ts);
    for (const item of found) issues.push({ file: rel, line: item.line, message: item.message });
  }
  return issues;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    console.log('用法 node scripts/check/cordis-contract.mjs');
    console.log('检查 Cordis 运行时服务键（冒号关联键、std:timer）、事件 prepend、fiber.setInject 与 Cordis 0.4.1 导出/错误码契约（纯离线）。');
  } else {
    const issues = runCordisContract();
    for (const issue of issues) console.error(`✗ ${issue.file}:${issue.line} ${issue.message}`);
    if (issues.length) process.exitCode = 1;
    else console.log('✓ Cordis 运行时契约静态检查通过');
  }
}
