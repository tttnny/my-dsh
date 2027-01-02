import { execFile, execFileSync } from 'node:child_process';
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { listPackages, repoRoot } from '../../tools/lib/repo.mjs';
import { selectPackages } from './check-scope.mjs';

const execFileAsync = promisify(execFile);

const USAGE = `用法：node scripts/check/leaks.mjs [--staged | --archive <tgz> | --pack [包列表]]

扫描敏感信息与调试产物；默认扫工作区（跟踪文件与未跟踪文件）。

选项：
  -h, --help          显示本帮助并退出
  --staged            只扫暂存区
  --archive <tgz>     只扫一个发布压缩包
  --pack [包列表]      先 npm pack 再扫真实归档；可给逗号分隔的包

只读扫描；--pack 会在 tmp/ 下打包，结束时删掉。`;

const signatures = [
  ['私钥', /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/],
  ['访问令牌', /\b(?:npm_[A-Za-z0-9]{30,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,}|AKIA[A-Z0-9]{16}|sk-[A-Za-z0-9_-]{24,})\b/],
  ['明文认证', /(?:\bBearer\s+|_authToken\s*=\s*|(?:api[_-]?key|access[_-]?token)"?\s*[:=]\s*['"])[a-zA-Z0-9._~+/-]{20,}/i],
  ['带密码的网址', /https?:\/\/[^\s/'"@]+:[^\s/'"@]{6,}@/i],
  ['真实会话标识', /(?:\bsession-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b|["'](?:sessionId|parentSession|parentSessionId)["']\s*:\s*["'](?:session-)?[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}["']|(?:^|[\s"'(])sessions\/[^\s"']+\/(?:session-)?[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}(?:\/|$))/im],
  ['本机用户路径', /(?:\/(?:Users|home)\/[^/\s'"]+\/|[A-Z]:[\\/]+Users[\\/]+[^\\/\s]+[\\/])/i],
  ['临时诊断', /(?:\bagy-diagnostic[-.]|\bPRIVATE_TEST_VALUE_|\b(?:DEBUG_ONLY|TEMP_DIAGNOSTIC)\b|\bdebugger\s*;)/],
];
const fixture = /(?:^|\/)(?:__tests__|tests?|fixtures?|__fixtures__|mocks?|__mocks__)(?:\/|$)|(?:^|\/)(?:test-[^/]+|[^/]+[.](?:test|spec))[.][cm]?[jt]sx?$|^(?:plugins\/[^/]+|package)\/scripts\/(?:fast|restart|smoke-host)[.]mjs$/i;
const artifacts = /(?:^|\/)(?:tmp|node_modules|coverage|[.]git)(?:\/|$)|[.](?:jsonl(?:[.]zstd)?|log|har|db|sqlite3?|tgz)$|(?:^|\/)(?:agy-(?:web|fast|tui-fork|hydrogen)[^/]*[.](?:csv|html|json)|[.]env(?:[.][^/]+)?|[.]npmrc)$/i;

export function inspectContent(path, data, archive = false) {
  const production = archive || (/^(plugins|presets)\//.test(path) && !fixture.test(path));
  const issues = [];
  if (archive && fixture.test(path)) issues.push('测试夹具');
  if ((production || !fixture.test(path)) && artifacts.test(path)) issues.push('私有配置或调试产物');
  if (data.subarray(0,8192).includes(0)) return issues;
  const source = data.toString('utf8');
  const content = path.endsWith('/templates/enhance-prompt-system.txt')
    ? source.replaceAll('/Users/alice/repo/plugins/demo/', './demo/')
      .replaceAll('/Users/alice/projects/acme/plugins/widget-panel/', './widget-panel/')
      .replaceAll('/Users/alice/projects/demo/modules/sync/', './sync/') : source;
  const selfRules = path === 'scripts/check/leaks.mjs' || path === 'package/scripts/check/leaks.mjs';
  const active = production || !fixture.test(path) ? signatures : signatures.slice(0, 3);
  const entries = selfRules ? active.filter((_, index) => index < 5) : active;
  for (const [label, pattern] of entries) {
    const match = pattern.exec(content);
    if (match) issues.push(`${label} 第 ${content.slice(0,match.index).split('\n').length} 行`);
  }
  return issues;
}

function checkAll(paths, get, archive = false) {
  const errors = [];
  for (const path of paths) {
    const data = get(path);
    if (data === undefined) continue;
    const issues = inspectContent(path, data, archive);
    if (issues.length) errors.push(`${JSON.stringify(path)} · ${issues.join('、')}`);
  }
  if (errors.length) throw Error('检测到可能泄漏的内容，已隐藏原文\n' + errors.slice(0,20).join('\n'));
}

const maxBuffer = 64 * 1024 * 1024;
export function checkSources(root, staged = false) {
  const git = (...args) => execFileSync('git',args,{cwd:root,maxBuffer});
  const list = staged ? git('diff','--cached','--name-only','--no-renames','--diff-filter=ACMT','-z','--')
    : git('ls-files','--cached','--others','--exclude-standard','-z');
  const paths = list.toString().split('\0').filter(Boolean);
  checkAll(paths, path => {
    if (staged) return git('show', ':'+path);
    const file = join(root,path);
    if (lstatSync(file,{throwIfNoEntry:false})?.isFile()) return readFileSync(file);
  });
}

export function checkArchive(file) {
  const tar = (...args) => execFileSync('tar', args, {maxBuffer, stdio:['ignore','pipe','pipe']});
  const paths = tar('-tzf',file).toString().split('\n').filter(Boolean);
  if (!paths.length || new Set(paths).size !== paths.length || paths.some(p => !p.startsWith('package/') || p.split('/').includes('..'))) {
    throw Error('生产归档路径无效');
  }
  const root = repoRoot(import.meta.dirname);
  const tmp = join(root, 'tmp');
  mkdirSync(tmp, {recursive:true});
  const dir = mkdtempSync(join(tmp, 'leak-archive-'));
  try {
    tar('-xzf', file, '-C', dir);
    checkAll(paths, name => {
      try {
        return readFileSync(join(dir, name));
      } catch {
        return undefined;
      }
    }, true);
  } finally {
    if (dirname(dir) === tmp && basename(dir).startsWith('leak-archive-')) rmSync(dir, {recursive:true,force:true});
  }
}

async function scanBuilds(selected) {
  const root = repoRoot(import.meta.dirname);
  const tmp = join(root, 'tmp');
  mkdirSync(tmp, {recursive:true});
  const dir = mkdtempSync(join(tmp, 'archive-check-'));
  try {
    const packages = listPackages(root);
    const entries = selected ? selectPackages(packages, selected.split(',')) : packages;
    await Promise.all(entries.map(async entry => {
      if (entry.pkg.private) return;
      const args = ['pack','--ignore-scripts','--json','--pack-destination',dir];
      const { stdout } = await execFileAsync('npm', args, {cwd:entry.dir,encoding:'utf8',maxBuffer});
      const [pkg] = JSON.parse(stdout);
      if (pkg.name !== entry.name || basename(pkg.filename) !== pkg.filename) throw Error('归档与项目不符');
      checkArchive(join(dir,pkg.filename));
      console.log(`已扫描 ${entry.name} 的 ${pkg.files.length} 个归档文件`);
    }));
  } finally {
    if (dirname(dir) === tmp && basename(dir).startsWith('archive-check-')) rmSync(dir,{recursive:true,force:true});
  }
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  try {
    const [, , option,file] = process.argv;
    if (process.argv.includes('--help') || process.argv.includes('-h')) console.log(USAGE);
    else if (option === '--archive' && file) checkArchive(resolve(file));
    else if (option === '--pack') await scanBuilds(file);
    else if (!option || option === '--staged') checkSources(process.cwd(), option === '--staged');
    else throw Error(`认不得的参数 ${process.argv.slice(2).join(' ')}；用法 node scripts/check/leaks.mjs [--staged | --archive <tgz> | --pack [包列表]]（--help 看完整用法）`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
