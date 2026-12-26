#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { repoRoot } from '../../tools/lib/repo.mjs';

export const RETIRED_DOC_PACKAGES = [
  '@lynn123411/dsh-cot-translation',
  '@lynn123411/dsh-creator-run-code',
  '@deepseek-ai/dsh-workflow-ptc',
  '@deepseek-ai/dsh-tool-workflow',
  '@deepseek-ai/dsh-client-ui-workflow-run',
  '@deepseek-ai/dsh-tool-ralph',
];

const HISTORICAL_CONTEXT = /已移除|已被移除|已删除|移除了|删除了|退役|不再提供|不再随附|废弃|历史(?:版本|记录|说明)|迁移(?:前|指南|说明)|upgrade-guide|removed\b|removal\b|deprecat/iu;
const IGNORE_LINE = /<!--\s*retired-doc-refs:\s*ignore\s*-->/u;
const IGNORE_NEXT = /<!--\s*retired-doc-refs:\s*ignore-next-line\s*-->/u;

export function inspectRetiredDocRefs(relPath, text) {
  const lines = text.split(/\r?\n/u);
  const issues = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (IGNORE_LINE.test(line) || IGNORE_NEXT.test(lines[index - 1] ?? '')) continue;
    const hits = RETIRED_DOC_PACKAGES.filter(pkg => line.includes(pkg));
    if (hits.length === 0) continue;
    if (HISTORICAL_CONTEXT.test(line)) continue;
    for (const pkg of hits) {
      issues.push({
        line: index + 1,
        message: `文档引用了已退役/已移除的包 ${pkg}（若为指导现存安装或能力请更新；若为历史迁移说明请写明已移除或加 <!-- retired-doc-refs: ignore-next-line -->）`,
      });
    }
  }
  return issues;
}

export function collectDocFiles(root = repoRoot(import.meta.dirname)) {
  const out = new Set(['README.md', 'AGENTS.md', 'CODING_STANDARDS.md']);
  const pluginsDir = join(root, 'plugins');
  if (existsSync(pluginsDir)) {
    for (const entry of readdirSync(pluginsDir, { withFileTypes: true })) {
      if (entry.isDirectory()) out.add(`plugins/${entry.name}/README.md`);
    }
  }
  (function walkDocs(dir) {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'archive' || entry.name.startsWith('.')) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walkDocs(full);
      else if (entry.name.endsWith('.md')) out.add(relative(root, full).split('\\').join('/'));
    }
  })(join(root, 'docs'));
  return [...out].filter(rel => existsSync(join(root, rel))).sort();
}

export function runRetiredDocRefs(root = repoRoot(import.meta.dirname)) {
  const issues = [];
  for (const rel of collectDocFiles(root)) {
    for (const item of inspectRetiredDocRefs(rel, readFileSync(join(root, rel), 'utf8'))) {
      issues.push({ file: rel, line: item.line, message: item.message });
    }
  }
  return issues;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    console.log('用法 node scripts/check/retired-doc-refs.mjs');
    console.log('检查 README、AGENTS.md、CODING_STANDARDS.md 与 docs/ 中退役包名的推荐安装/现存能力引用（纯离线）。');
  } else {
    const issues = runRetiredDocRefs();
    for (const issue of issues) console.error(`✗ ${issue.file}:${issue.line} ${issue.message}`);
    if (issues.length) process.exitCode = 1;
    else console.log('✓ 文档退役标识引用检查通过');
  }
}
