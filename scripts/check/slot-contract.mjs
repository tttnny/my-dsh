#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { listPackages, repoRoot } from '../../tools/lib/repo.mjs';
import { requireParser } from './comments.mjs';
import { loadSnapshot } from './host-package-contract.mjs';

export function inspectSlotUsage(relPath, sourceText, snapshot = loadSnapshot(), { ownPackageName, ts = requireParser()('typescript') } = {}) {
  const sf = ts.createSourceFile(relPath, sourceText, ts.ScriptTarget.Latest, true, /\.tsx$/u.test(relPath) ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const known = new Set(snapshot.slotMapKeys);
  const constMap = new Map();
  (function collectConsts(n) {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name)) constMap.set(n.name.text, n.initializer);
    ts.forEachChild(n, collectConsts);
  })(sf);

  function unwrap(n) {
    let cur = n;
    while (cur && (ts.isAsExpression(cur) || ts.isParenthesizedExpression(cur) || ts.isSatisfiesExpression?.(cur)
      || cur.kind === ts.SyntaxKind.SatisfiesExpression)) cur = cur.expression;
    return cur;
  }

  function stringValue(node, depth = 0) {
    if (!node || depth > 8) return undefined;
    const target = unwrap(node);
    if (ts.isStringLiteralLike(target)) return target.text;
    if (ts.isIdentifier(target)) {
      const init = constMap.get(target.text);
      if (init) return stringValue(init, depth + 1);
    }
    return undefined;
  }

  function isSlotsExpr(node) {
    const target = unwrap(node);
    if (ts.isIdentifier(target)) return target.text === 'slots' || target.text === 'slotsContract';
    if (ts.isPropertyAccessExpression(target)) return target.name.text === 'slots' || target.name.text === 'slotsContract';
    return false;
  }

  const issues = [];
  (function visit(node) {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const method = node.expression.name.text;
      const a0 = node.arguments[0] ? unwrap(node.arguments[0]) : undefined;
      let slotName;
      if ((method === 'register' || method === 'inject') && isSlotsExpr(node.expression.expression) && a0) {
        if (method === 'register' && ts.isObjectLiteralExpression(a0)) {
          for (const p of a0.properties) {
            if (ts.isPropertyAssignment(p) && ((ts.isIdentifier(p.name) && p.name.text === 'name') || (ts.isStringLiteralLike(p.name) && p.name.text === 'name'))) {
              slotName = stringValue(p.initializer);
            }
          }
        } else if (method === 'inject') {
          slotName = stringValue(a0);
        }
      } else if (method === 'renderSlot' && a0) {
        slotName = stringValue(a0);
      }
      if (typeof slotName === 'string' && !known.has(slotName)) {
        issues.push({
          line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1,
          message: `未知 slot '${slotName}'，不在目标内核 ${snapshot.dshVersion} 的 SlotMap 声明中（错名 slot 会导致 slots.inject 回调永不执行或 register 抛错）`,
        });
      }
      if (method === 'openItem' && a0 && ts.isStringLiteralLike(a0)) {
        const arg = a0.text;
        if (arg.startsWith('@') || (ownPackageName && arg === ownPackageName)) {
          issues.push({
            line: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1,
            message: `openItem('${arg}') 误把包名传给官方内置设置项方法：跳转插件详情/配置页请改用 pluginNavigation.openBundle(packageName)`,
          });
        }
      }
    }
    ts.forEachChild(node, visit);
  })(sf);
  return issues;
}

function findOwnPackage(root, filePath) {
  let dir = dirname(filePath);
  while (dir.startsWith(root) && dir !== root) {
    const pkgPath = join(dir, 'package.json');
    if (existsSync(pkgPath)) return JSON.parse(readFileSync(pkgPath, 'utf8')).name;
    dir = dirname(dir);
  }
  return undefined;
}

export function runSlotContract(root = repoRoot(import.meta.dirname), snapshot = loadSnapshot()) {
  const ts = requireParser()('typescript');
  const pkgNames = new Map(listPackages(root).map(entry => [entry.rel, entry.pkg.name]));
  const files = [];
  (function walk(dir) {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || ['node_modules', 'lib', 'dist', 'tmp'].includes(entry.name)) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else {
        const rel = relative(root, full).split('\\').join('/');
        if (!/\/upstream\/client\.js$/u.test(rel) && /\.(?:[cm]?[jt]sx?)$/u.test(rel)) files.push(rel);
      }
    }
  })(join(root, 'plugins'));
  const issues = [];
  for (const rel of files.sort()) {
    const ownerRel = rel.split('/').slice(0, 2).join('/');
    const ownPackageName = pkgNames.get(ownerRel);
    for (const item of inspectSlotUsage(rel, readFileSync(join(root, rel), 'utf8'), snapshot, { ownPackageName, ts })) {
      issues.push({ file: rel, line: item.line, message: item.message });
    }
  }
  return issues;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    console.log('用法 node scripts/check/slot-contract.mjs');
    console.log('核对 slots.register/inject 与 renderSlot 的 slot 名是否在 SlotMap 快照内，并拦截 openItem 传包名（纯离线）。');
  } else {
    const issues = runSlotContract();
    for (const issue of issues) console.error(`✗ ${issue.file}:${issue.line} ${issue.message}`);
    if (issues.length) process.exitCode = 1;
    else console.log('✓ Slot 名与 pluginNavigation 契约检查通过');
  }
}
