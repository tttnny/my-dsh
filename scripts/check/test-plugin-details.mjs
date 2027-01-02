import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { createDetailChecker } from './assert-detail.mjs';

const repo = resolve(import.meta.dirname, '../..');
const checker = 'scripts/check/assert-detail.mjs';
const plugin = join('plugins', 'dsh-probe');
const image = 'docs/preview.svg';
const canvas = '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">';
const background = '<rect width="640" height="360" fill="#F2F5FA"/>';
const svg = `${canvas}${background}</svg>`;

function fixture(t) {
  const tmp = join(repo, 'tmp');
  mkdirSync(tmp, { recursive: true });
  const root = realpathSync(mkdtempSync(join(tmp, 'plugin-details-')));
  assert(root.startsWith(`${realpathSync(tmp)}${sep}plugin-details-`));
  t.after(() => rmSync(root, { recursive: true }));
  const put = (path, data) => {
    const dest = join(root, path);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, data);
  };
  for (const path of [checker, 'tools/lib/plugin-details.mjs', 'tools/lib/repo.mjs']) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    copyFileSync(join(repo, path), join(root, path));
  }
  put(`${plugin}/package.json`, '{}');
  put(`${plugin}/README.md`, '# dsh-probe\n');
  const locale = (language, detail) => put(`${plugin}/locale/${language}.json`, JSON.stringify({ meta: { detail } }));
  const artwork = (content) => put(`${plugin}/${image}`, content);
  const document = (path) => put(`${plugin}/${path}`, '![Feature preview](preview.svg)\n');
  const run = (expected) => {
    const detail = createDetailChecker(root);
    const packageCount = detail.checkAll();
    const status = detail.ioErrors.length > 0 ? 2 : detail.failures.length > 0 ? 1 : 0;
    const stderr = [
      ...detail.ioErrors,
      ...detail.warnings.map((warning) => '! ' + warning),
      ...detail.failures.map((failure) => '✗ ' + failure),
    ].join('\n');
    assert.equal(status, expected, stderr);
    return { status, stdout: '', stderr, packageCount, failures: detail.failures, warnings: detail.warnings };
  };
  return { root, put, locale, document, artwork, run };
}

test('an empty default detail prevents README fallback in every language', (t) => {
  const { put, locale, document, artwork, run } = fixture(t);
  put(`${plugin}/README.md`, '# Plugin installation and configuration');
  put(`${plugin}/docs/DETAIL.md`, '');
  locale('zh', 'docs/DETAIL.md');
  assert.match(run(1).stderr, /meta.detail.*README/u);
  locale('en');
  assert.match(run(1).stderr, /meta.detail.*README/u);
  locale('en', 'docs/DETAIL.md');
  locale('zh');
  assert.match(run(1).stderr, /详情页空白|删掉 meta\.detail/u);
  document('docs/DETAIL.md');
  locale('en', 'docs/DETAIL.md');
  locale('zh');
  artwork(svg);
  run(0);
});

test('whitespace meta.detail counts as omitted and non-en empty detail files fail', (t) => {
  const { put, locale, document, artwork, run } = fixture(t);
  document('docs/DETAIL.md');
  artwork(svg);
  locale('en', 'docs/DETAIL.md');
  put(`${plugin}/locale/zh.json`, JSON.stringify({ meta: { detail: '   ' } }));
  run(0);
  put(`${plugin}/docs/EMPTY.md`, '\n\n');
  locale('zh', 'docs/EMPTY.md');
  assert.match(run(1).stderr, /详情页空白/u);
});

test('matches the Host detail path rules and permits shared images', (t) => {
  const { locale, document, artwork, run } = fixture(t);
  document('docs/DETAIL.md');
  document('docs/DETAIL.MARKDOWN');
  artwork(svg);
  for (const path of ['./docs/DETAIL.md', 'docs//DETAIL.md']) {
    locale('en', path);
    assert.match(run(1).stderr, /不是包内相对路径/u);
  }
  locale('en', 'docs/DETAIL.MARKDOWN');
  locale('zh');
  run(0);
  locale('zh', 'docs/DETAIL.md');
  run(0);
});

test('checks the actual SVG root and closed element structure', (t) => {
  const { locale, document, artwork, run } = fixture(t);
  locale('en', 'docs/DETAIL.md');
  document('docs/DETAIL.md');
  artwork(`<!-- ${svg} --><document/>`);
  assert.match(run(1).stderr, /根元素应为 SVG/u);
  artwork(`${canvas}<rect></svg>`);
  assert.match(run(1).stderr, /闭合标签/u);
  artwork(`${canvas}${background}<path fill="url(#gradient)"/></svg>`);
  run(0);
});

test('warns when a valid image exceeds the configurable Host default', (t) => {
  const { locale, document, artwork, run } = fixture(t);
  locale('en', 'docs/DETAIL.md');
  document('docs/DETAIL.md');
  artwork(`${canvas}${background}<!-- ${'a'.repeat(5 * 1024 * 1024)} --></svg>`);
  assert.match(run(0).stderr, /默认的单图 5 MiB/u);
});

test('reports I/O errors separately from invalid detail declarations', (t) => {
  const { root, locale, run } = fixture(t);
  locale('en', 'docs/missing.md');
  assert.match(run(1).stderr, /不存在或不是文件/u);
  const preload = `import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
const read = fs.readFileSync;
fs.readFileSync = (path, ...args) => {
  if (typeof path === 'string' && path.endsWith('en.json')) {
    throw Object.assign(new Error('simulated EACCES'), { code: 'EACCES' });
  }
  return read(path, ...args);
};
syncBuiltinESMExports();`;
  const failed = spawnSync(process.execPath, ['--import', `data:text/javascript,${encodeURIComponent(preload)}`, checker], { cwd: root, encoding: 'utf8' });
  assert.equal(failed.status, 2, failed.stdout + failed.stderr);
  assert.match(failed.stderr, /simulated EACCES/u);
});

test('详情图首层为整幅浅蓝底，内容卡片可用主题色', (t) => {
  const { locale, document, artwork, run } = fixture(t);
  locale('en', 'docs/DETAIL.md');
  document('docs/DETAIL.md');
  const warm = background.replace("#F2F5FA", "#F9F8F7");
  for (const body of ['', warm, warm + background, `<defs>${background}</defs>${warm}`, background.replace('640', '540'), background.replace('<rect', '<rect x="10"')]) {
    artwork(`${canvas}${body}</svg>`);
    assert.match(run(1).stderr, /浅蓝底/u);
  }
  artwork(`${canvas}<defs/>${background}<rect width="576" height="256" fill="#F9F8F7"/></svg>`);
  run(0);
});

test('出图检查直接读取待写入内容，不受磁盘旧图影响', t => {
  const { root, locale, document, artwork } = fixture(t);
  locale('en', 'docs/DETAIL.md');
  document('docs/DETAIL.md');
  artwork(svg);
  const validate = input => spawnSync(process.execPath, [checker, '--stdin', image], { cwd: root, encoding: 'utf8', input });
  const invalid = validate(svg.replace('#F2F5FA', '#F9F8F7'));
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /preview[.]svg.*浅蓝底/u);
  artwork('broken');
  assert.equal(validate(svg).status, 0);
});

test('提交钩子只检查暂存的详情图版本', t => {
  const { root, put, artwork } = fixture(t);
  for (const path of ['scripts/check/hooks.mjs','scripts/check/leaks.mjs','scripts/check/check-scope.mjs']) {
    copyFileSync(join(repo, path), join(root, path));
  }
  put('scripts/check/comments.mjs', 'export const checkComments = () => 0, commentError = String;');
  put('scripts/check/assert-ledger.mjs', '');
  put('tools/dsh-baseline.mjs', '');
  const env = { ...process.env, SKIP_CHECK: '0' };
  for (const key of Object.keys(env)) if (key.startsWith('GIT_')) delete env[key];
  const run = (cmd, ...args) => spawnSync(cmd, args, { cwd: root, env, encoding: 'utf8' });
  const check = () => run(process.execPath, '--input-type=module', '-e',
    "import { checkStaged } from './scripts/check/hooks.mjs'; process.exitCode = checkStaged(process.cwd());");
  assert.equal(run('git', 'init', '-q').status, 0);
  const wrong = svg.replace('#F2F5FA', '#F9F8F7');
  artwork(wrong);
  assert.equal(run('git', 'add', '--', join(plugin, image)).status, 0);
  artwork(svg);
  const invalid = check();
  assert.equal(invalid.status, 1);
  assert.match(invalid.stderr, /浅蓝底/u);
  assert.equal(run('git', 'add', '--', join(plugin, image)).status, 0);
  artwork(wrong);
  assert.equal(check().status, 0);
  const debug = join(plugin,'src','entry.ts');
  put(debug, 'debugger;');
  assert.equal(run('git','add','--',debug).status,0);
  put(debug,'export {}');
  const rejected=check();
  assert.equal(rejected.status,1);
  assert.match(rejected.stderr,/临时诊断/);
});

test('detail only holds one preview image line without duplicating README prose', (t) => {
  const { locale, document, artwork, run, put } = fixture(t);
  locale('en', 'docs/DETAIL.md');
  artwork(svg);
  document('docs/DETAIL.md');
  run(0);
  put(`${plugin}/docs/DETAIL.md`, '![Feature preview](preview.svg)\n\n## 概述\n\n重复的正文\n');
  assert.match(run(1).stderr, /只放一行/u);
  put(`${plugin}/docs/DETAIL.md`, '# Feature\n\n![Feature preview](preview.svg)\n');
  assert.match(run(1).stderr, /只放一行/u);
});

test('omitting meta.detail for README fallback requires no leftover docs directory', (t) => {
  const { root, locale, document, artwork, run } = fixture(t);
  locale('en');
  run(0);
  locale('zh');
  run(0);
  artwork(svg);
  assert.match(run(1).stderr, /docs\/ 目录/u);
  locale('en', 'docs/DETAIL.md');
  document('docs/DETAIL.md');
  run(0);
  assert.ok(existsSync(join(root, plugin, 'docs')));
});

test('legacy 640x300 canvas fails the 640x360 repository convention', (t) => {
  const { locale, document, artwork, run } = fixture(t);
  locale('en', 'docs/DETAIL.md');
  document('docs/DETAIL.md');
  artwork('<svg xmlns="http://www.w3.org/2000/svg" width="640" height="300" viewBox="0 0 640 300"><rect width="640" height="300" fill="#F2F5FA"/></svg>');
  assert.match(run(1).stderr, /640×360/u);
});
