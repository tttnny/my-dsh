import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { currentKernel } from '../../tools/lib/repo.mjs';
import { checkComments, commentError } from './comments.mjs';

const subjectPattern = /^(feat|fix|docs|chore|refactor|test|perf|build|ci|style|revert)(\([a-z0-9._-]+\))?: .+/u;

export function checkCommitMessage(file) {
  if (process.env.SKIP_CHECK === '1') {
    console.log('commit-msg: SKIP_CHECK=1，跳过');
    return 0;
  }
  const subject = readFileSync(file, 'utf8').split('\n', 1)[0];
  if (subject.includes('\\n')) {
    console.error('commit-msg: 标题里有字面反斜杠 n。多段信息用 -F 文件或多次 -m。');
    return 1;
  }
  if (!subjectPattern.test(subject)) {
    console.error('commit-msg: 标题要写成 type(scope): 摘要。类型可用 feat、fix、docs、chore、refactor、test、perf、build、ci、style、revert。');
    console.error(`现在是：${subject}`);
    return 1;
  }
  const length = [...subject].length;
  if (length > 72) {
    console.error(`commit-msg: 标题共 ${length} 个字符，最多 72 个。细节放正文。`);
    return 1;
  }
  return 0;
}

export function checkStaged(root) {
  if (process.env.SKIP_CHECK === '1') {
    console.log('pre-commit: SKIP_CHECK=1，跳过全部检查');
    return 0;
  }
  const paths = execFileSync('git', ['diff', '--cached', '--name-only', '--no-renames', '-z', '--'],
    { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
  if (paths.length === 0) return 0;

  const touched = paths.flatMap(path => /^(plugins|presets)\/[^/]+\//u.exec(path)?.[0] ?? []);
  const packages = [...new Set(touched.map(path => path.slice(0, -1)))].sort()
    .filter(path => existsSync(join(root, path, 'package.json')));
  const failures = [];
  try {
    if (checkComments() !== 0) failures.push('代码注释');
  } catch (error) {
    console.error(`注释检查无法运行：${commentError(error)}`);
    failures.push('代码注释');
  }

  function hasKernel() {
    try {
      currentKernel();
      return true;
    } catch {
      return false;
    }
  }

  function check(label, script, args, { allowSkipNoKernel = false, tail = 40, input } = {}) {
    if (allowSkipNoKernel && !hasKernel()) {
      console.log(`pre-commit: 本机无已安装内核，跳过 ${label}（CI 仍会强制检查）`);
      return;
    }
    const output = spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: 'utf8', input });
    if (output.status !== 0) {
      const details = (output.stdout ?? '') + (output.stderr ?? '') + (output.error?.message ?? '');
      console.error(details.trimEnd().split('\n').slice(-tail).join('\n'));
      failures.push(label);
    }
  }

  check('敏感信息', 'scripts/check/leaks.mjs', ['--staged']);
  const previews = paths.filter(path => /^plugins\/[^/]+\/docs\/preview(?:\.[^/]+)?\.svg$/iu.test(path));
  if (previews.length) {
    const staged = execFileSync('git', ['ls-files', '--cached', '-z', '--', ...previews], { cwd: root, encoding: 'utf8' });
    for (const path of staged.split('\0').filter(Boolean)) {
      const input = execFileSync('git', ['show', `:${path}`], { cwd: root, maxBuffer: 64 * 1024 * 1024 });
      check('详情图', 'scripts/check/assert-detail.mjs', ['--stdin', path], { input });
    }
  }

  if (packages.length > 0) {
    console.log(`pre-commit: 内核基线 → ${packages.join(',')}`);
    check('内核基线', 'tools/dsh-baseline.mjs', ['--check', '--only', packages.join(',')],
      { allowSkipNoKernel: true, tail: 20 });
  }
  if (paths.some(path => /^(?:(?:plugins|presets|tools|scripts\/check|docs)\/|(?:README\.md|AGENTS\.md|package\.json|\.gitignore)$)/u.test(path))) {
    check('台账', 'scripts/check/assert-ledger.mjs', ['--quiet', '--source-only']);
  }
  if (failures.length > 0) {
    console.error(`pre-commit: 没过的检查：${failures.join('、')}`);
    return 1;
  }
  console.log(`pre-commit: 通过（${packages.join(' ') || '仓库级检查'}）`);
  return 0;
}
