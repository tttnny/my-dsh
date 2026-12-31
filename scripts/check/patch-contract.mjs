#!/usr/bin/env node
import { createRequire } from 'node:module';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { listPackages, repoRoot } from '../../tools/lib/repo.mjs';
import { requireParser } from './comments.mjs';

const REMOVED_PACKAGES = [
  '@deepseek-ai/dsh-workflow-ptc',
  '@deepseek-ai/dsh-tool-workflow',
  '@deepseek-ai/dsh-client-ui-workflow-run',
  '@deepseek-ai/dsh-tool-ralph',
];

function yamlLib() {
  return createRequire(requireParser().resolve('@deepseek-ai/cordis-plugin-include'))('yaml');
}

export function inspectPatchYaml(relPath, text) {
  const YAML = yamlLib();
  const lineCounter = new YAML.LineCounter();
  const doc = YAML.parseDocument(text, { lineCounter, keepSourceTokens: true });
  const issues = [];
  const lineOf = node => lineCounter.linePos(node.range[0]).line;
  const keyName = node => String(node?.value ?? '');
  const strVal = node => (node && node.value !== undefined ? String(node.value) : undefined);
  const scalarText = node => (node && node.source !== undefined ? String(node.source).replace(/^['"]|['"]$/gu, '') : '');

  function mapEntries(map) {
    if (!YAML.isMap(map)) return [];
    return map.items.map(pair => ({ key: keyName(pair.key), value: pair.value, keyNode: pair.key }));
  }

  function checkRow(row) {
    if (!YAML.isMap(row)) return;
    const entries = mapEntries(row);
    const get = key => entries.find(entry => entry.key === key)?.value;
    const id = strVal(get('id')) ?? '';
    const name = strVal(get('name')) ?? '';
    const config = get('config');
    const label = `${id || name || '（未命名行）'}`;

    if (id === 'preset-cordis') {
      issues.push({ line: lineOf(get('id') ?? row), message: `${label} 覆盖的内置 preset-cordis 行已在 0.4.1 移除（Loader 警告并跳过），智能体模式配置请迁至 preset-ptc，自定义别名请用独立行 id（session-modes）` });
    }
    for (const field of ['isolate', 'intercept']) {
      for (const entry of mapEntries(get(field))) {
        if (entry.key === 'workflowEngine') {
          issues.push({ line: lineOf(entry.keyNode), message: `${label} 的 ${field}.workflowEngine 已随 workflow-ptc 移除而失效，请删除该隔离/拦截键` });
        }
      }
    }
    const configEntries = mapEntries(config);
    const isPtc = /ptc/iu.test(id) || /ptc/iu.test(name);
    for (const entry of configEntries) {
      if (['executionMode', 'scriptPersistence', 'replScoped'].includes(entry.key)
          && (isPtc || ['persistent-in-memory', 'per-call'].includes(strVal(entry.value)))) {
        issues.push({ line: lineOf(entry.keyNode), message: `PTC 配置键 ${entry.key} 已从 ptc-runtime 移除（固定 scoped-repl），请删除该配置` });
      }
    }

    for (const item of mapSeq(configEntries.find(e => e.key === 'plugins')?.value)) checkRow(item);
    if (name === 'cordis:group' || strVal(get('group')) === 'true') {
      for (const item of mapSeq(config)) checkRow(item);
    }
  }

  function mapSeq(node) {
    return YAML.isSeq(node) ? node.items.filter(YAML.isMap) : [];
  }

  function visitNonNameScalars(node, inNamePair = false) {
    if (YAML.isScalar(node)) {
      const value = String(node.value ?? '');
      for (const pkg of REMOVED_PACKAGES) {
        if (!inNamePair && value.includes(pkg)) {
          issues.push({ line: lineOf(node), message: `YAML 配置/列表引用了 0.4.0 已删除的包 ${pkg}（workflow/ralph 已移除，请删除引用）` });
        }
      }
    } else if (YAML.isMap(node)) {
      for (const pair of node.items) {
        const isName = keyName(pair.key) === 'name';
        visitNonNameScalars(pair.key, true);
        visitNonNameScalars(pair.value, isName);
      }
    } else if (YAML.isSeq(node)) {
      for (const item of node.items) visitNonNameScalars(item, false);
    }
  }

  (function visitTop(node) {
    if (YAML.isSeq(node)) {
      for (const item of node.items) visitTop(item);
    } else if (YAML.isMap(node)) {
      for (const entry of mapEntries(node)) {
        if (entry.key === 'insert') {
          for (const row of mapSeq(entry.value)) checkRow(row);
        } else if (entry.key === 'id' && !entriesHas(node, 'name')) {
          checkRow(node);
        }
      }
    }
  })(doc.contents);

  visitNonNameScalars(doc.contents);

  return issues;
}

function entriesHas(map, key) {
  return map.items.some(pair => String(pair.key?.value ?? '') === key);
}

export function collectPatchFiles(root = repoRoot(import.meta.dirname)) {
  const out = new Set();
  for (const entry of listPackages(root)) {
    const patch = entry.pkg.dsh?.bundle?.patch;
    const files = Array.isArray(patch) ? patch : typeof patch === 'string' && patch ? [patch] : [];
    for (const file of files) {
      const full = join(entry.dir, file);
      if (existsSync(full) && /\.ya?ml$/u.test(full)) out.add(relative(root, full).split('\\').join('/'));
    }
  }
  (function walkPresets(dir) {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || ['node_modules', 'archive'].includes(entry.name)) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walkPresets(full);
      else if (/\.ya?ml$/u.test(entry.name) && entry.name !== 'pnpm-lock.yaml') {
        out.add(relative(root, full).split('\\').join('/'));
      }
    }
  })(join(root, 'presets'));
  return [...out].sort();
}

export function runPatchContract(root = repoRoot(import.meta.dirname)) {
  const issues = [];
  for (const rel of collectPatchFiles(root)) {
    for (const item of inspectPatchYaml(rel, readFileSync(join(root, rel), 'utf8'))) {
      issues.push({ file: rel, line: item.line, message: item.message });
    }
  }
  return issues;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    console.log('用法 node scripts/check/patch-contract.mjs');
    console.log('检查插件 cordis.patch.yml 与 presets YAML 中废弃/静默失效配置键及已删 workflow 包引用（纯离线）。');
  } else {
    const issues = runPatchContract();
    for (const issue of issues) console.error(`✗ ${issue.file}:${issue.line} ${issue.message}`);
    if (issues.length) process.exitCode = 1;
    else console.log('✓ Patch / preset YAML 契约检查通过');
  }
}
