import { execFileSync } from 'node:child_process';
import { lstatSync, readFileSync, writeSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, extname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
const gitQuiet = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
export const commentParserPackage = 'plugins/dsh-model-submenu';
const localParser = createRequire(new URL(`../../${commentParserPackage}/package.json`, import.meta.url));
let parserRequire;
const jsExtensions = new Set(['.js', '.mjs', '.cjs', '.jsx', '.ts', '.mts', '.cts', '.tsx']);
let upstreamSkills;
let presetCopies;

export function requireParser() {
  if (parserRequire !== undefined) return parserRequire;
  try {
    localParser.resolve('typescript');
    parserRequire = localParser;
  } catch {
    const commonDir = git('rev-parse', '--path-format=absolute', '--git-common-dir').trim();
    parserRequire = createRequire(pathToFileURL(join(commonDir, '..', commentParserPackage, 'package.json')));
  }
  return parserRequire;
}

function loadScope(read) {
  let lockText;
  try {
    lockText = read('skills-lock.json');
  } catch {
    lockText = undefined;
  }
  upstreamSkills = new Set(lockText ? Object.keys(JSON.parse(lockText).skills ?? {}) : []);
  presetCopies = new Set(JSON.parse(read('tools/lib/preset-copies.json')).copies
    .filter(({ official }) => official)
    .map(({ id }) => `presets/${id}/${id}.patch.yml`));
}

function language(path) {
  const parts = path.split('/');
  if (parts[0] === 'archive' || parts[0] === 'tmp' ||
      parts.some(part => ['node_modules', 'upstream', 'dist'].includes(part))) return;
  if (parts[0] === 'plugins' && parts[2] === 'lib') return;
  if (parts[0] === '.agents' && parts[1] === 'skills' && upstreamSkills.has(parts[2])) return;
  if (presetCopies.has(path)) return;
  if (basename(path) === 'pnpm-lock.yaml' || basename(path) === 'package-lock.json' ||
      /\/docs\/preview(?:\.[^/]+)?\.svg$/.test(path)) return;
  const extension = extname(path);
  if (jsExtensions.has(extension) || /^tsconfig(?:\.[^/]+)?\.json$/.test(basename(path))) return 'js';
  if (extension === '.yml' || extension === '.yaml') return 'yaml';
  if (extension === '.py') return 'python';
  if (extension === '.css') return 'css';
  if (extension === '.svg') return 'svg';
  if (extension === '.sh' || parts[0] === '.githooks' || basename(path) === '.gitignore' ||
      basename(path) === '.gitattributes' || basename(path).endsWith('.env.example')) return 'hash';
}

function matches(text, expression, keep = () => true) {
  return [...text.matchAll(expression)].filter(keep).map(match => [match.index, match.index + match[0].length]);
}

function javascript(path, text) {
  const ts = requireParser()('typescript');
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const ranges = [];
  let end = 0;
  function visit(node) {
    if (node.kind === ts.SyntaxKind.JSDocComment) return;
    const children = node.getChildren(source);
    if (children.length) {
      children.forEach(visit);
      return;
    }
    if (node.kind >= ts.SyntaxKind.FirstNode) return;
    const start = node.getStart(source);
    if (start > end) {
      const gap = text.slice(end, start);
      for (const [from, to] of matches(gap, /^(?:\uFEFF)?#![^\r\n]*|\/\/[^\r\n]*|\/\*[\s\S]*?(?:\*\/|$)/g)) {
        if (gap[from] === '/') ranges.push([end + from, end + to]);
      }
    }
    end = Math.max(end, node.end);
  }
  visit(source);
  return ranges;
}

function yaml(text) {
  const requireFromInclude = createRequire(requireParser().resolve('@deepseek-ai/cordis-plugin-include'));
  const { Parser } = requireFromInclude('yaml');
  const ranges = [];
  function visit(node) {
    if (node === null || typeof node !== 'object') return;
    if (node.type === 'comment') {
      ranges.push([node.offset, node.offset + node.source.length]);
      return;
    }
    Object.values(node).forEach(visit);
  }
  for (const token of new Parser().parse(text)) visit(token);
  return ranges;
}

function python(text) {
  const script = new URL('./python-comments.py', import.meta.url);
  const tokens = execFileSync('python3', [fileURLToPath(script)], { input: text, encoding: 'utf8' });
  const lines = text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const offsets = [0];
  for (const line of lines) offsets.push(offsets.at(-1) + line.length);
  const position = ([line, column]) => offsets[line - 1] + [...lines[line - 1]].slice(0, column).join('').length;
  return JSON.parse(tokens).map(([start, end]) => [position(start), position(end)]);
}

function shell(text) {
  const tokens = /(^|[\t ;|&()<>])#[^\r\n]*|\$?\(\([^\r\n]*?\)\)|<<(?!<)(-?)[\t ]*(?:'([^'\r\n]+)'|"([^"\r\n]+)"|\\?([\w.-]+))|'[^']*'|"(?:\\[\s\S]|[^"\\])*"|\\[\s\S]|\n/gm;
  const heredocs = [];
  const ranges = [];
  for (let token = tokens.exec(text); token; token = tokens.exec(text)) {
    if (token[1] !== undefined) {
      const start = token.index + token[1].length;
      if (start !== 0 || !token[0].startsWith('#!')) ranges.push([start, tokens.lastIndex]);
    } else if (token[2] !== undefined && text[token.index - 1] !== '<') {
      const [, , stripTabs, singleQuoted, doubleQuoted, bare] = token;
      heredocs.push({ delimiter: singleQuoted ?? doubleQuoted ?? bare, stripTabs });
    } else if (token[0] === '\n') {
      for (const { delimiter, stripTabs } of heredocs.splice(0)) {
        while (tokens.lastIndex < text.length) {
          const newline = text.indexOf('\n', tokens.lastIndex);
          const end = newline < 0 ? text.length : newline;
          const line = text.slice(tokens.lastIndex, end).replace(/\r$/, '');
          tokens.lastIndex = newline < 0 ? text.length : newline + 1;
          if ((stripTabs ? line.replace(/^\t+/, '') : line) === delimiter) break;
        }
      }
    }
  }
  return ranges;
}

function commentRanges(path, text, kind) {
  switch (kind) {
    case 'js': return /\/[/\*]/.test(text) ? javascript(path, text) : [];
    case 'yaml': return text.includes('#') ? yaml(text) : [];
    case 'python': return text.includes('#') ? python(text) : [];
    case 'css':
      return matches(text, /\/\*[\s\S]*?(?:\*\/|$)|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|\burl\(\s*(?:[^"'()\\\s]|\\[\s\S])(?:\\[\s\S]|[^)\\])*\)|\\[\s\S]/gi,
        match => match[0].startsWith('/*'));
    case 'svg':
      return matches(text, /<!\[CDATA\[[\s\S]*?\]\]>|<!--[\s\S]*?-->|<(?:[^"'<>]|"[^"]*"|'[^']*')*>/g,
        match => match[0].startsWith('<!--'));
    case 'hash':
      if (['.gitignore', '.gitattributes'].includes(basename(path))) return matches(text, /^#[^\r\n]*/gm);
      return shell(text);
  }
}

function scan(path, text, kind) {
  return commentRanges(path, text, kind).sort(([a], [b]) => a - b).map(([start, end]) => ({
    start,
    end,
    line: text.slice(0, start).split('\n').length,
    text: text.slice(start, end),
  }));
}

function report(paths, read) {
  for (const path of paths) {
    const kind = language(path);
    if (!kind) continue;
    const contents = read(path);
    if (contents === undefined) continue;
    for (const comment of scan(path, contents, kind)) writeSync(1, JSON.stringify({ path, ...comment }) + '\n');
  }
}

function shorterBlock(before, after) {
  if (!before.startsWith('/*') || !after.startsWith('/*')) return false;
  const original = before.split('\n');
  const edited = after.split('\n');
  if (edited.length < 2 || edited.length >= original.length ||
      original[0] !== edited[0] || original.at(-1) !== edited.at(-1)) return false;
  let next = 1;
  for (const line of original.slice(1, -1)) {
    if (line === edited[next]) next += 1;
    if (next === edited.length - 1) return true;
  }
  return false;
}

function readWorkingFile(path) {
  const file = resolve(root, path);
  return lstatSync(file, { throwIfNoEntry: false })?.isFile() ? readFileSync(file, 'utf8') : undefined;
}

function* changedFiles(range, workingTree, git) {
  const entries = git('diff', '--raw', '-z', '--no-abbrev', '--find-renames', ...range, '--').split('\0');
  const untracked = new Set(workingTree ? git('ls-files', '--others', '--exclude-standard', '-z').split('\0').filter(Boolean) : []);
  for (let i = 0; i + 1 < entries.length;) {
    const [oldMode, newMode, before, after, change] = entries[i++].split(' ');
    const oldPath = entries[i++];
    const path = /^[RC]/u.test(change) ? entries[i++] : oldPath;
    const isUntracked = untracked.delete(path);
    if (newMode.startsWith('100') || isUntracked) {
      yield { path, oldPath, before: oldMode.startsWith(':100') && !change.startsWith('C') ? before : undefined, after };
    }
  }
  for (const path of untracked) yield { path };
}

export function checkComments({ base, workingTree = false, prepareParser, root: rootDir = root, error = console.error } = {}) {
  const git = (...args) => execFileSync('git', args, { cwd: rootDir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const gitQuiet = (...args) => execFileSync('git', args, { cwd: rootDir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  const readWorkingFile = (path) => {
    const file = resolve(rootDir, path);
    return lstatSync(file, { throwIfNoEntry: false })?.isFile() ? readFileSync(file, 'utf8') : undefined;
  };
  loadScope(workingTree ? readWorkingFile : path => gitQuiet('show', base === undefined ? `:${path}` : `HEAD:${path}`));
  const range = workingTree ? ['HEAD'] : base === undefined ? ['--cached'] : [base, 'HEAD'];
  let status = 0;
  let parserPrepared = false;
  for (const { path, oldPath, before, after } of changedFiles(range, workingTree, git)) {
    const kind = language(path);
    if (!kind) continue;
    const updated = workingTree ? readWorkingFile(path) : git('cat-file', 'blob', after);
    if (updated === undefined) continue;
    const original = before && language(oldPath) === kind ? git('cat-file', 'blob', before) : '';
    if (original === updated) continue;
    const parserMarker = kind === 'js' ? /\/[/\*]/ : kind === 'yaml' ? /#/ : null;
    if (!parserPrepared && parserMarker && (parserMarker.test(original) || parserMarker.test(updated))) {
      prepareParser?.();
      parserPrepared = true;
    }
    const allowed = new Map();
    for (const { text } of scan(oldPath ?? path, original, kind)) {
      allowed.set(text, (allowed.get(text) ?? 0) + 1);
    }
    const added = scan(path, updated, kind).filter(comment => {
      const remaining = allowed.get(comment.text) ?? 0;
      if (remaining === 0) return true;
      allowed.set(comment.text, remaining - 1);
      return false;
    });
    for (const comment of added) {
      const original = [...allowed].find(([text, count]) => count > 0 && shorterBlock(text, comment.text));
      if (original) {
        const [text, count] = original;
        allowed.set(text, count - 1);
      } else {
        error(`${path}:${comment.line}: 新增代码注释 ${comment.text.split('\n')[0]}`);
        status = 1;
      }
    }
  }
  return status;
}

function main() {
  const [mode, ...paths] = process.argv.slice(2);
  if (mode === '--inventory') {
    loadScope(readWorkingFile);
    const entries = paths.length ? paths : git('ls-files', '-z').split('\0').filter(Boolean);
    report(new Set(entries), readWorkingFile);
  } else if (mode === '--staged' && paths.length === 0) {
    return checkComments();
  } else if (mode === '--base' && paths.length === 1 && /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/iu.test(paths[0])) {
    return checkComments({ base: paths[0] });
  } else {
    throw new Error('用法：node scripts/check/comments.mjs --staged | --base <SHA> | --inventory [文件 ...]');
  }
  return 0;
}

function inGitWorktree() {
  try {
    return lstatSync(join(root, '.git')).isFile();
  } catch {
    return false;
  }
}

export function commentError(error) {
  if (error.code !== 'MODULE_NOT_FOUND') return error.message;
  const fix = inGitWorktree()
    ? `检测到 git 工作树缺依赖：先运行 node tools/worktree-links.mjs，或在 ${commentParserPackage}/ 运行 pnpm install --frozen-lockfile。`
    : `请在 ${commentParserPackage}/ 运行 pnpm install --frozen-lockfile。`;
  return `${error.message}\n${fix}`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main();
  } catch (error) {
    console.error(`注释检查无法运行：${commentError(error)}`);
    process.exitCode = 2;
  }
}
