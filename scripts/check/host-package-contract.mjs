#!/usr/bin/env node
import { createRequire } from 'node:module';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { listPackages, repoRoot } from '../../tools/lib/repo.mjs';
import { requireParser } from './comments.mjs';

const SNAPSHOT_PATH = new URL('../../tools/lib/host-baseline-snapshot.json', import.meta.url);
let cachedSnapshot;

export function loadSnapshot() {
  if (!cachedSnapshot) cachedSnapshot = JSON.parse(readFileSync(SNAPSHOT_PATH, 'utf8'));
  return cachedSnapshot;
}

function rootDeepseekPackage(name) {
  const parts = name.split('/');
  return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : name;
}

function yamlLib() {
  return createRequire(requireParser().resolve('@deepseek-ai/cordis-plugin-include'))('yaml');
}

export function checkPatchPackageNames(relPath, text, snapshot = loadSnapshot()) {
  const YAML = yamlLib();
  const known = new Set(snapshot.packageNames);
  const lineCounter = new YAML.LineCounter();
  const doc = YAML.parseDocument(text, { lineCounter, keepSourceTokens: true });
  const issues = [];
  (function visit(node) {
    if (YAML.isMap(node)) {
      for (const pair of node.items) {
        const key = String(pair.key?.value ?? '');
        const val = pair.value?.value;
        if (key === 'name' && typeof val === 'string' && val.startsWith('@deepseek-ai/dsh-')) {
          const rootPkg = rootDeepseekPackage(val);
          if (!known.has(rootPkg)) {
            issues.push({
              line: lineCounter.linePos(pair.value.range[0]).line,
              message: `patch YAML name '${val}' 的根包 ${rootPkg} 不在目标内核 ${snapshot.dshVersion} 包集中（已移除或改名，加载时会被静默跳过或报错）`,
            });
          }
        }
        visit(pair.value);
      }
    } else if (YAML.isSeq(node)) {
      for (const item of node.items) visit(item);
    }
  })(doc.contents);
  return issues;
}

export function checkClientManifestSurface(relPath, pkg, snapshot = loadSnapshot()) {
  const known = new Set(snapshot.packageNames);
  const platform = new Set(snapshot.platformModules);
  const issues = [];
  const client = pkg?.dsh?.client;
  if (!client || typeof client !== 'object') return issues;
  if (Array.isArray(client.inject)) {
    for (const item of client.inject) {
      if (typeof item !== 'string' || item.trim() === '' || /\s/u.test(item)) {
        issues.push({ line: 1, message: `dsh.client.inject 项必须是无空白的模块包名（现为 ${JSON.stringify(item)}）` });
        continue;
      }
      if (item.startsWith('@deepseek-ai/')) {
        const rootPkg = rootDeepseekPackage(item);
        if (rootPkg !== item) {
          issues.push({ line: 1, message: `dsh.client.inject 应写裸包名而非子路径：'${item}'（改为 '${rootPkg}'）` });
        }
        if (!known.has(rootPkg)) {
          issues.push({ line: 1, message: `dsh.client.inject 引用了目标内核 ${snapshot.dshVersion} 中不存在的包 ${item}（宿主会静默跳过模块预排序）` });
        }
      } else if (!platform.has(item) && !known.has(item)) {
        issues.push({ line: 1, message: `dsh.client.inject 的 '${item}' 不是目标内核 ${snapshot.dshVersion} 的已知模块包（dsh.client.inject 填包名而非 Cordis 服务名）` });
      }
    }
  }
  if (Array.isArray(client.external) && typeof pkg.name === 'string') {
    for (const item of client.external) {
      if (item === pkg.name) issues.push({ line: 1, message: `dsh.client.external 不得声明插件自身包名 ${item}（宿主 boot-graph 会抛错）` });
      else if (platform.has(item)) issues.push({ line: 1, message: `dsh.client.external 冗余声明了基线平台模块 ${item}` });
    }
  }
  return issues;
}

const REMOVED_MODULE_SPECS = new Set([
  '@deepseek-ai/dsh-ptc-runtime-node/configuration',
  '@deepseek-ai/dsh-api-session-controller/client/directories',
  '@deepseek-ai/dsh-web-app/presets/cordis.patch.yml',
  '@deepseek-ai/dsh-sdk-preset/presets/cordis.patch.yml',
]);
const REMOVED_PACKAGE_PREFIXES = [
  '@deepseek-ai/dsh-agent-tool-presentation',
  '@deepseek-ai/dsh-workflow-ptc',
  '@deepseek-ai/dsh-tool-workflow',
  '@deepseek-ai/dsh-client-ui-workflow-run',
  '@deepseek-ai/dsh-tool-ralph',
];
const LLM_TYPE_MAPS = new Set(['MessageSourceMap', 'ContentBlockMap', 'FinishReasonMap', 'ModelModalityMap']);

export function checkModuleSurface(relPath, text, ts = requireParser()('typescript')) {
  const sf = ts.createSourceFile(relPath, text, ts.ScriptTarget.Latest, true, /\.tsx$/u.test(relPath) ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const issues = [];
  const loc = node => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;

  function isRemovedSpec(spec) {
    return REMOVED_MODULE_SPECS.has(spec)
      || REMOVED_PACKAGE_PREFIXES.some(prefix => spec === prefix || spec.startsWith(`${prefix}/`));
  }

  (function visit(node) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteralLike(node.moduleSpecifier)
        && isRemovedSpec(node.moduleSpecifier.text)) {
      issues.push({ line: loc(node), message: `导入了 0.4.0 已移除的模块 ${node.moduleSpecifier.text}` });
    } else if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'require'
        && node.arguments[0] && ts.isStringLiteralLike(node.arguments[0]) && isRemovedSpec(node.arguments[0].text)) {
      issues.push({ line: loc(node), message: `require 了 0.4.0 已移除的模块 ${node.arguments[0].text}` });
    }
    if (ts.isModuleDeclaration(node) && ts.isStringLiteralLike(node.name) && node.name.text === '@deepseek-ai/dsh-llm' && node.body) {
      (function findInterface(n) {
        if (ts.isInterfaceDeclaration(n) && LLM_TYPE_MAPS.has(n.name.text)) {
          issues.push({ line: loc(n), message: `declare module '@deepseek-ai/dsh-llm' 合并了 ${n.name.text}：0.4.0 类型映射表须改声明到 '@deepseek-ai/dsh-llm/types'（避免把 Host 专属 ctx.llm 拉入浏览器编译面）` });
        }
        ts.forEachChild(n, findInterface);
      })(node.body);
    }
    ts.forEachChild(node, visit);
  })(sf);
  return issues;
}

function walkFiles(dir, root, predicate, out) {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || ['node_modules', 'lib', 'dist', 'tmp', 'archive'].includes(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, root, predicate, out);
    else {
      const rel = relative(root, full).split('\\').join('/');
      if (!/\/upstream\/client\.js$/u.test(rel) && predicate(rel)) out.push(rel);
    }
  }
}

export function checkWorkflowTargetDsh(relPath, text, snapshot = loadSnapshot()) {
  const match = /TARGET_DSH_VERSION \|\| '([^']+)'/u.exec(text);
  if (!match) return [{ line: 1, message: `${relPath} 未找到 vars.TARGET_DSH_VERSION 默认版本声明` }];
  if (match[1] !== snapshot.dshVersion) {
    return [{ line: 1, message: `${relPath} 默认 TARGET_DSH 内核 ${match[1]} 与离线快照 ${snapshot.dshVersion} 不一致` }];
  }
  return [];
}

export function runHostPackageContract(root = repoRoot(import.meta.dirname), snapshot = loadSnapshot()) {
  const issues = [];
  const add = (file, list) => {
    for (const item of list) issues.push({ file, line: item.line, message: item.message });
  };
  for (const entry of listPackages(root)) {
    add(`${entry.rel}/package.json`, checkClientManifestSurface(`${entry.rel}/package.json`, entry.pkg, snapshot));
  }
  const yamlSet = new Set();
  const yamlSources = [];
  for (const entry of listPackages(root)) {
    const patch = entry.pkg.dsh?.bundle?.patch;
    for (const file of Array.isArray(patch) ? patch : typeof patch === 'string' ? [patch] : []) {
      yamlSources.push(join(entry.dir, file));
    }
  }
  yamlSources.push(...['cordis.patch.yml'].flatMap(name => listPackages(root).map(e => join(e.dir, name))));
  for (const file of yamlSources) {
    if (!existsSync(file)) continue;
    const rel = relative(root, file).split('\\').join('/');
    if (!yamlSet.has(rel)) {
      yamlSet.add(rel);
      add(rel, checkPatchPackageNames(rel, readFileSync(file, 'utf8'), snapshot));
    }
  }
  const presetYamls = [];
  walkFiles(join(root, 'presets'), root, rel => /\.ya?ml$/u.test(rel) && !rel.endsWith('pnpm-lock.yaml'), presetYamls);
  for (const rel of presetYamls) {
    if (!yamlSet.has(rel)) add(rel, checkPatchPackageNames(rel, readFileSync(join(root, rel), 'utf8'), snapshot));
  }
  const sourceFiles = [];
  walkFiles(join(root, 'plugins'), root, rel => /\.(?:[cm]?[jt]sx?)$/u.test(rel), sourceFiles);
  const ts = requireParser()('typescript');
  for (const rel of sourceFiles) add(rel, checkModuleSurface(rel, readFileSync(join(root, rel), 'utf8'), ts));
  for (const rel of ['.github/workflows/check.yml', '.github/workflows/publish.yml']) {
    const path = join(root, rel);
    if (existsSync(path)) add(rel, checkWorkflowTargetDsh(rel, readFileSync(path, 'utf8'), snapshot));
  }
  return issues;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    console.log('用法 node scripts/check/host-package-contract.mjs');
    console.log('检查 patch/preset 包名、dsh.client 清单包名与已删模块/dsh-llm 类型映射声明（纯离线快照核对）。');
  } else {
    const issues = runHostPackageContract();
    for (const issue of issues) console.error(`✗ ${issue.file}:${issue.line} ${issue.message}`);
    if (issues.length) process.exitCode = 1;
    else console.log('✓ 宿主包面与 dsh.client 清单契约检查通过');
  }
}
