#!/usr/bin/env node
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const AGENT_DOCS = [
  'AGENTS.md',
  'CODING_STANDARDS.md',
  'docs/subsystem/agent-work.md',
];

const ABSOLUTE_PATH = /(?:^|[\s`"'(])(?:\/Users\/|\/home\/|~\/|[A-Za-z]:\\Users\\)/u;
const VERSION = /\bdsh-v(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\b/gu;
const IGNORE = /<!--\s*agent-docs:\s*ignore\s*-->/u;
const IGNORE_NEXT = /<!--\s*agent-docs:\s*ignore-next-line\s*-->/u;

function linesOutsideFences(text) {
  const lines = text.split(/\r?\n/u);
  const visible = [];
  let fence;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const marker = /^\s*(?:>\s*)*(?:`{3,}|~{3,})/u.exec(line);
    if (marker) {
      const char = marker[0].trim().at(-1);
      if (fence === undefined) fence = char;
      else if (fence === char) fence = undefined;
      visible.push({ index, line, visible: false });
    } else {
      visible.push({ index, line, visible: fence === undefined });
    }
  }
  return visible;
}

function ignored(rows) {
  const ignoredLines = new Set();
  for (const row of rows) {
    if (IGNORE.test(row.line)) ignoredLines.add(row.index);
    if (IGNORE_NEXT.test(row.line)) ignoredLines.add(row.index + 1);
  }
  return ignoredLines;
}

export function slugify(heading) {
  return heading
    .trim()
    .toLowerCase()
    .replace(/[^\p{Letter}\p{Number}\s_-]/gu, '')
    .replace(/\s+/gu, '-');
}

export function anchors(text) {
  const seen = new Map();
  const result = new Set();
  for (const row of linesOutsideFences(text)) {
    if (!row.visible) continue;
    const match = /^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/u.exec(row.line);
    if (!match) continue;
    const base = slugify(match[1].replace(/`([^`]*)`/gu, '$1'));
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    result.add(count === 0 ? base : `${base}-${count}`);
  }
  return result;
}

function linkedPath(raw) {
  let value = raw.trim();
  if (value.startsWith('<') && value.endsWith('>')) value = value.slice(1, -1);
  const hash = value.indexOf('#');
  const path = hash === -1 ? value : value.slice(0, hash);
  const anchor = hash === -1 ? undefined : value.slice(hash + 1);
  return {
    path: path === '' ? undefined : decodeURIComponent(path),
    anchor: anchor === undefined ? undefined : decodeURIComponent(anchor),
  };
}

function linksIn(text) {
  const out = [];
  const source = linesOutsideFences(text).map(row => row.visible ? row.line : '').join('\n');
  const pattern = /!?\[[^\]]*\]\(((?:<[^>]+>|[^()]|\([^()]*\))+)\)/gu;
  for (const match of source.matchAll(pattern)) out.push(match[1].trim());
  return out;
}

function codeSpans(text) {
  const out = [];
  for (const row of linesOutsideFences(text)) {
    if (!row.visible) continue;
    for (const match of row.line.matchAll(/`([^`]+)`/gu)) out.push(match[1]);
  }
  return out;
}

function commandPaths(text) {
  const out = [];
  for (const span of codeSpans(text)) {
    const tokens = span.trim().split(/\s+/u);
    if (!['node', 'python3', 'python'].includes(tokens[0])) continue;
    const args = tokens.slice(1).filter(token => !token.startsWith('-'));
    const target = args[0];
    if (!target || target.startsWith('<') || target.includes('=')) continue;
    out.push(target);
  }
  return out;
}

function scriptsIn(text) {
  const out = [];
  for (const span of codeSpans(text)) {
    for (const match of span.matchAll(/\b(?:npm run|pnpm run|pnpm)\s+([A-Za-z0-9:._-]+)/gu)) out.push({ span, script: match[1] });
  }
  return out;
}

function packageScripts(root) {
  const rootPkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const rootScripts = new Set(Object.keys(rootPkg.scripts ?? {}));
  const anyScripts = new Set(rootScripts);
  const packages = [];
  for (const kind of ['plugins', 'presets']) {
    const base = join(root, kind);
    if (!existsSync(base)) continue;
    for (const entry of readdirSync(base, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const path = join(base, entry.name, 'package.json');
      if (!existsSync(path)) continue;
      const pkg = JSON.parse(readFileSync(path, 'utf8'));
      packages.push(pkg);
      for (const name of Object.keys(pkg.scripts ?? {})) anyScripts.add(name);
    }
  }
  return { rootScripts, anyScripts, packages };
}

function declaredVersions(root) {
  const { packages } = packageScripts(root);
  const versions = new Set();
  for (const pkg of packages) {
    for (const range of [pkg.engines?.dsh, ...Object.entries(pkg.peerDependencies ?? {})
      .filter(([name]) => name === '@deepseek-ai/dsh' || name.startsWith('@deepseek-ai/dsh-'))
      .map(([, range]) => range)]) {
      if (typeof range !== 'string') continue;
      for (const match of range.matchAll(/\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?/gu)) versions.add(match[0]);
    }
  }
  return versions;
}

export function checkAgentDocs({ root = resolve(import.meta.dirname, '../..') } = {}) {
  const errors = [];
  const stats = [];
  const declared = declaredVersions(root);
  const { rootScripts, anyScripts } = packageScripts(root);

  for (const doc of AGENT_DOCS) {
    const path = join(root, doc);
    if (!existsSync(path)) {
      errors.push(`${doc}: 文件不存在`);
      continue;
    }
    const text = readFileSync(path, 'utf8');
    stats.push({ path: doc, bytes: Buffer.byteLength(text) });
    const rows = linesOutsideFences(text);
    const skipped = ignored(rows);

    const ownAnchors = anchors(text);
    for (const raw of linksIn(text)) {
      let parsed;
      try {
        parsed = linkedPath(raw);
      } catch {
        errors.push(`${doc}: 链接编码无效 ${raw}`);
        continue;
      }
      if (parsed.path === undefined) {
        if (parsed.anchor !== undefined && !ownAnchors.has(parsed.anchor)) {
          errors.push(`${doc}: 锚点不存在 #${parsed.anchor}`);
        }
        continue;
      }
      if (/^[a-z][a-z0-9+.-]*:/iu.test(parsed.path)) continue;
      const target = resolve(dirname(path), parsed.path);
      if (!existsSync(target)) {
        errors.push(`${doc}: 链接目标不存在 ${parsed.path}`);
        continue;
      }
      if (parsed.anchor !== undefined && parsed.path.endsWith('.md')) {
        const targetAnchors = anchors(readFileSync(target, 'utf8'));
        if (!targetAnchors.has(parsed.anchor)) errors.push(`${doc}: 链接锚点不存在 ${parsed.path}#${parsed.anchor}`);
      }
    }

    for (const target of commandPaths(text)) {
      if (target.startsWith('<') || target.includes('*')) continue;
      const candidate = resolve(root, target);
      if (!existsSync(candidate)) errors.push(`${doc}: 命令路径不存在 ${target}`);
    }

    for (const { span, script } of scriptsIn(text)) {
      const set = span.startsWith('npm ') ? rootScripts : anyScripts;
      if (!set.has(script)) errors.push(`${doc}: package 脚本不存在 ${script}`);
    }

    for (const row of rows) {
      if (!row.visible || skipped.has(row.index) || IGNORE.test(row.line)) continue;
      if (ABSOLUTE_PATH.test(row.line)) errors.push(`${doc}:${row.index + 1}: 机器特定绝对路径`);
      for (const match of row.line.matchAll(VERSION)) {
        if (!declared.has(match[1])) errors.push(`${doc}:${row.index + 1}: 未声明的 DSH 版本 ${match[1]}`);
      }
    }
  }

  return { ok: errors.length === 0, errors, stats };
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    console.log('用法 node scripts/check/agent-docs.mjs');
    console.log('检查 agent 文档的链接、锚点、命令路径、package 脚本、机器绝对路径与 DSH 版本声明。');
    process.exitCode = 0;
  } else {
    const result = checkAgentDocs();
    if (result.ok) {
      const total = result.stats.reduce((sum, item) => sum + item.bytes, 0);
      console.log(`✓ ${result.stats.length} 份 agent 文档，${total} 字节`);
    } else {
      for (const error of result.errors) console.error(`✗ ${error}`);
      process.exitCode = 1;
    }
  }
}
