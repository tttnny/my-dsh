import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, relative } from 'node:path';

import { SOURCE_PATCHED_DEV_DEPENDENCIES, declaredRanges } from './repo.mjs';

export const DEPENDENCY_FIELDS = ['dependencies', 'optionalDependencies', 'peerDependencies', 'devDependencies'];
export const CORDIS_PLUGIN_BASELINES = {
  '@deepseek-ai/cordis-plugin-include': 'cordisInclude',
  '@deepseek-ai/cordis-plugin-loader': 'cordisLoader',
  '@deepseek-ai/cordis-plugin-group': 'cordisGroup',
  'cordis-plugin-include': 'cordisInclude',
  'cordis-plugin-loader': 'cordisLoader',
  'cordis-plugin-group': 'cordisGroup',
};

let cachedTs;

export function loadTypescript(root = join(import.meta.dirname, '../..')) {
  if (cachedTs !== undefined) return cachedTs;
  const attempts = [];
  const pluginDirs = ['dsh-model-submenu'];
  const pluginsBase = join(root, 'plugins');
  if (existsSync(pluginsBase)) {
    for (const entry of readdirSync(pluginsBase)) {
      if (entry !== 'dsh-model-submenu' && existsSync(join(pluginsBase, entry, 'package.json'))) pluginDirs.push(entry);
    }
  }
  for (const name of pluginDirs) {
    const anchor = join(pluginsBase, name, 'package.json');
    if (!existsSync(anchor)) continue;
    try {
      cachedTs = createRequire(anchor)('typescript');
      return cachedTs;
    } catch (error) {
      attempts.push(`${name}: ${error.code ?? error.message}`);
    }
  }
  throw new Error(`找不到 TypeScript 解析器（用于 AST 区分 import type 与 value import），请先安装 plugins/dsh-model-submenu 的依赖：${attempts.join('；')}`);
}

const SCRIPT_EXT = /\.(?:[cm]?ts|[cm]?tsx|[cm]?js|[cm]?jsx)$/u;

function isNonRuntimePath(rel) {
  const posix = rel.replaceAll('\\', '/');
  return /^(?:scripts|test|tests)\//u.test(posix) || /\.(?:test|spec)\.[cm]?[jt]sx?$/u.test(posix);
}

export function scanHostImports(entryDir, tsModule = loadTypescript()) {
  const result = new Map();
  const record = (spec, file, kind, names) => {
    if (!spec.startsWith('@deepseek-ai/')) return;
    const pkgName = spec.split('/').slice(0, 2).join('/');
    let info = result.get(pkgName);
    if (info === undefined) {
      info = { names: new Set(), runtimeNames: new Set(), hasValue: false, runtimeValue: false, hasType: false, unknownValue: false, runtimeUnknown: false };
      result.set(pkgName, info);
    }
    const nonRt = isNonRuntimePath(relative(entryDir, file));
    if (kind === 'type') {
      info.hasType = true;
      return;
    }
    info.hasValue = true;
    if (!nonRt) info.runtimeValue = true;
    for (const name of names) {
      info.names.add(name);
      if (!nonRt) info.runtimeNames.add(name);
      if (name === '*') {
        info.unknownValue = true;
        if (!nonRt) info.runtimeUnknown = true;
      }
    }
  };
  const walk = (dir) => {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'lib' || entry.name === 'dist' || entry.name === 'tmp') continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (!SCRIPT_EXT.test(entry.name) || entry.name.endsWith('.d.ts')) continue;
      let text;
      try {
        text = readFileSync(full, 'utf8');
      } catch {
        continue;
      }
      if (!text.includes('@deepseek-ai/')) continue;
      const sf = tsModule.createSourceFile(full, text, tsModule.ScriptTarget.Latest, true);
      const visit = (node) => {
        if (tsModule.isImportDeclaration(node) && tsModule.isStringLiteral(node.moduleSpecifier)) {
          const spec = node.moduleSpecifier.text;
          if (spec.startsWith('@deepseek-ai/')) {
            const clause = node.importClause;
            if (clause === undefined) {
              record(spec, full, 'value', ['*']);
            } else if (clause.isTypeOnly) {
              record(spec, full, 'type', []);
            } else {
              const names = [];
              let isValue = false;
              if (clause.name !== undefined) {
                isValue = true;
                names.push('default');
              }
              const nb = clause.namedBindings;
              if (nb !== undefined && tsModule.isNamespaceImport(nb)) {
                isValue = true;
                names.push('*');
              } else if (nb !== undefined && tsModule.isNamedImports(nb)) {
                for (const el of nb.elements) {
                  if (el.isTypeOnly) continue;
                  isValue = true;
                  names.push(el.propertyName ? el.propertyName.text : el.name.text);
                }
              }
              if (isValue) record(spec, full, 'value', names);
              else record(spec, full, 'type', []);
            }
          }
        } else if (tsModule.isExportDeclaration(node) && node.moduleSpecifier && tsModule.isStringLiteral(node.moduleSpecifier)) {
          const spec = node.moduleSpecifier.text;
          if (spec.startsWith('@deepseek-ai/') && !node.isTypeOnly) {
            if (node.exportClause === undefined || tsModule.isNamespaceExport(node.exportClause)) {
              record(spec, full, 'value', ['*']);
            } else if (tsModule.isNamedExports(node.exportClause)) {
              const names = [];
              for (const el of node.exportClause.elements) {
                if (!el.isTypeOnly) names.push(el.propertyName ? el.propertyName.text : el.name.text);
              }
              if (names.length > 0) record(spec, full, 'value', names);
            }
          }
        } else if (tsModule.isCallExpression(node)) {
          const isDynamicImport = node.expression.kind === tsModule.SyntaxKind.ImportKeyword;
          const isRequire = tsModule.isIdentifier(node.expression) && node.expression.text === 'require';
          const first = node.arguments[0];
          if ((isDynamicImport || isRequire) && first !== undefined && tsModule.isStringLiteral(first) && first.text.startsWith('@deepseek-ai/')) {
            record(first.text, full, 'value', ['*']);
          }
        }
        tsModule.forEachChild(node, visit);
      };
      visit(sf);
    }
  };
  walk(entryDir);
  return result;
}

function isBrowserModule(name) {
  return name.startsWith('@deepseek-ai/dsh-client-') || name === 'react' || name === 'react-dom';
}

function isHostDshPackage(name) {
  return name === '@deepseek-ai/dsh' || name.startsWith('@deepseek-ai/dsh-');
}

function majorMinor(range) {
  const m = /^[\^~>=\s]*(\d+)\.(\d+)(?:\.|$)/u.exec(String(range).trim());
  return m === null ? undefined : `${m[1]}.${m[2]}`;
}

function allExportsSafe(names, safe) {
  if (safe === '*') return true;
  if (!Array.isArray(safe)) return false;
  return names.every((n) => n !== '*' && n !== 'default' && safe.includes(n));
}

export function planPackageBaseline(entry, target, usageMap = new Map(), safeMap = {}) {
  const pkg = entry.pkg;
  const changes = new Map();
  const notes = [];
  const dshRange = `^${target.dsh}`;

  const setField = (field, name, to, reason) => {
    const from = pkg[field]?.[name];
    if (from === to) return;
    changes.set(`${field}.${name}`, { path: `${field}.${name}`, from, to, reason });
  };
  const removeField = (field, name, reason) => {
    const from = pkg[field]?.[name];
    if (from === undefined) return;
    changes.set(`${field}.${name}`, { path: `${field}.${name}`, from, remove: true, reason });
  };

  const engine = pkg.engines?.dsh;
  if (engine !== dshRange) {
    changes.set('engines.dsh', { path: 'engines.dsh', from: engine, to: dshRange, reason: `engines.dsh 应为 ${dshRange}` });
  }

  const allNames = new Set();
  for (const { name } of declaredRanges(pkg, () => true)) allNames.add(name);

  for (const name of [...allNames].sort()) {
    if (name === '@deepseek-ai/cordis') {
      removeField('dependencies', name, 'cordis 只放 peerDependencies + devDependencies');
      removeField('optionalDependencies', name, 'cordis 只放 peerDependencies + devDependencies');
      if (target.cordis !== undefined) {
        setField('peerDependencies', name, target.cordis, `cordis 需在 peerDependencies 与 devDependencies 同串 ${target.cordis}`);
        setField('devDependencies', name, target.cordis, `cordis 需在 peerDependencies 与 devDependencies 同串 ${target.cordis}`);
      }
      continue;
    }
    if (name === '@deepseek-ai/schemastery') {
      removeField('optionalDependencies', name, 'schemastery 放 dependencies/peerDependencies/devDependencies');
      if (target.schemastery !== undefined) {
        for (const field of DEPENDENCY_FIELDS) {
          if (pkg[field]?.[name] !== undefined) setField(field, name, target.schemastery, `schemastery 范围应为 ${target.schemastery} 且多字段同串`);
        }
      }
      continue;
    }
    const pluginBaseKey = CORDIS_PLUGIN_BASELINES[name];
    if (pluginBaseKey !== undefined) {
      const baseRange = target[pluginBaseKey];
      if (baseRange !== undefined) {
        for (const field of DEPENDENCY_FIELDS) {
          const declared = pkg[field]?.[name];
          if (declared === undefined) continue;
          if (majorMinor(declared) !== majorMinor(baseRange)) {
            setField(field, name, baseRange, `${name} 主/次版本须与内核基线 ${baseRange} 一致`);
          }
        }
      }
      continue;
    }
    if (isBrowserModule(name)) {
      let moveRange = pkg.devDependencies?.[name];
      for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
        if (pkg[field]?.[name] === undefined) continue;
        moveRange ??= pkg[field][name];
        removeField(field, name, '浏览器模块由宿主提供，只允许放 devDependencies');
        notes.push(`${entry.rel ?? entry.name}: ${name} 从 ${field} 移到 devDependencies`);
      }
      const want = name.startsWith('@deepseek-ai/dsh-client-') ? dshRange : (moveRange ?? pkg.devDependencies?.[name] ?? '^19.3.1');
      setField('devDependencies', name, want, `${name} 只允许放 devDependencies${name.startsWith('@deepseek-ai/dsh-client-') ? ` 且范围为 ${dshRange}` : ''}`);
      continue;
    }
    if (!isHostDshPackage(name)) continue;

    if (SOURCE_PATCHED_DEV_DEPENDENCIES.has(name)) {
      for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
        removeField(field, name, '实验性源码 pin 包只放 devDependencies');
      }
      setField('devDependencies', name, target.dsh, `SOURCE_PATCHED_DEV_DEPENDENCIES 精确钉 ${target.dsh}`);
      continue;
    }

    const u = usageMap.get(name);
    const typeOnlyOrNonRuntime = u !== undefined && !u.runtimeValue;
    if (typeOnlyOrNonRuntime) {
      for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
        removeField(field, name, '仅类型导入或仅 scripts/test 引用，只允许在 devDependencies');
      }
      setField('devDependencies', name, dshRange, `${name} 类型/测试依赖范围应为 ${dshRange}`);
      continue;
    }

    const nonSafeNames = [];
    if (u?.runtimeValue) {
      const names = [...u.runtimeNames];
      const safe = safeMap[name];
      if (!allExportsSafe(names, safe)) {
        for (const n of names) {
          if (safe !== '*' && !(Array.isArray(safe) && safe.includes(n))) nonSafeNames.push(n);
        }
        if (nonSafeNames.length === 0) nonSafeNames.push('*');
      }
    }

    if (nonSafeNames.length > 0) {
      removeField('dependencies', name, `运行时导入 ${nonSafeNames.slice(0, 3).join('/')} 非 safeHostDependencyExports，须在 peerDependencies + devDependencies`);
      removeField('optionalDependencies', name, `运行时导入须放 peerDependencies + devDependencies`);
      setField('peerDependencies', name, dshRange, `运行时非 safe value 导入须声明 peerDependencies ${dshRange}`);
      setField('devDependencies', name, dshRange, `peerDependencies 须配同串 devDependencies ${dshRange}`);
      continue;
    }

    if (pkg.optionalDependencies?.[name] !== undefined) {
      setField('optionalDependencies', name, dshRange, `optionalDependencies 范围应为 ${dshRange}`);
    }
    if (pkg.peerDependencies?.[name] !== undefined) {
      setField('peerDependencies', name, dshRange, `peerDependencies 范围应为 ${dshRange}`);
      setField('devDependencies', name, dshRange, `peerDependencies 须配同串 devDependencies ${dshRange}`);
      if (pkg.dependencies?.[name] !== undefined) {
        removeField('dependencies', name, '已声明 peerDependencies，移除重复 dependencies');
      }
    } else if (pkg.dependencies?.[name] !== undefined) {
      setField('dependencies', name, dshRange, `dependencies 范围应为 ${dshRange}`);
    } else if (pkg.devDependencies?.[name] !== undefined) {
      setField('devDependencies', name, dshRange, `devDependencies 范围应为 ${dshRange}`);
    }
  }

  return { changes: [...changes.values()], notes };
}

export function applyBaselineChanges(pkg, changes) {
  for (const change of changes) {
    if (change.path === 'engines.dsh') {
      pkg.engines = { ...(pkg.engines ?? {}), dsh: change.to };
      continue;
    }
    const dot = change.path.indexOf('.');
    const field = change.path.slice(0, dot);
    const name = change.path.slice(dot + 1);
    if (change.remove) {
      if (pkg[field]) delete pkg[field][name];
      continue;
    }
    if (pkg[field] === undefined) pkg[field] = {};
    pkg[field][name] = change.to;
  }
  for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
    if (pkg[field] && Object.keys(pkg[field]).length === 0) delete pkg[field];
  }
  return pkg;
}

export function loadSafeHostExports(root = join(import.meta.dirname, '../..')) {
  const path = join(root, 'tools/lib/host-baseline-snapshot.json');
  if (existsSync(path)) return JSON.parse(readFileSync(path, 'utf8')).safeHostDependencyExports ?? {};
  const alt = join(root, 'scripts/check/host-baseline-snapshot.json');
  if (existsSync(alt)) return JSON.parse(readFileSync(alt, 'utf8')).safeHostDependencyExports ?? {};
  return {};
}
