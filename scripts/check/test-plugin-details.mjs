import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { test } from 'node:test';

const repo = resolve(import.meta.dirname, '../..');
const checker = 'scripts/check/assert-detail.mjs';
const plugin = join('plugins', 'dsh-probe');
const scene = 'tools/preview-svg/examples/dsh-probe.py';
const image = 'docs/preview.svg';
const canvas = '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="300" viewBox="0 0 640 300">';
const svg = `${canvas}<rect width="640" height="300"/></svg>`;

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
  const locale = (language, detail) => put(`${plugin}/locale/${language}.json`, JSON.stringify({ meta: { detail } }));
  const artwork = (content) => put(`${plugin}/${image}`, content);
  const document = (path) => put(`${plugin}/${path}`, '![Feature preview](preview.svg)\n');
  const run = (expected, ...args) => {
    const result = spawnSync(process.execPath, [...args, checker], { cwd: root, encoding: 'utf8' });
    assert.equal(result.status, expected, result.stdout + result.stderr);
    return result;
  };
  return { put, locale, document, artwork, run };
}

test('an empty default detail prevents README fallback in every language', (t) => {
  const { put, locale, run } = fixture(t);
  put(`${plugin}/README.md`, '# Plugin installation and configuration');
  put(`${plugin}/docs/DETAIL.md`, '');
  locale('zh', 'docs/DETAIL.md');
  assert.match(run(1).stderr, /meta.detail.*README/u);
  locale('en');
  assert.match(run(1).stderr, /meta.detail.*README/u);
  locale('en', 'docs/DETAIL.md');
  locale('zh');
  run(0);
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

test('requires source markers for scene-backed previews', (t) => {
  const { put, locale, document, artwork, run } = fixture(t);
  locale('en', 'docs/DETAIL.md');
  document('docs/DETAIL.md');
  artwork(svg);
  run(0);
  put(scene, '');
  assert.match(run(1).stderr, /应保留生成脚本/u);
  artwork(`<!-- preview-svg: ${scene} -->\n${svg}`);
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
  artwork(`${canvas}<path fill="url(#gradient)"/></svg>`);
  run(0);
});

test('warns when a valid image exceeds the configurable Host default', (t) => {
  const { locale, document, artwork, run } = fixture(t);
  locale('en', 'docs/DETAIL.md');
  document('docs/DETAIL.md');
  artwork(`${canvas}<!-- ${'a'.repeat(5 * 1024 * 1024)} --></svg>`);
  assert.match(run(0).stderr, /默认的单图 5 MiB/u);
});

test('reports I/O errors separately from invalid detail declarations', (t) => {
  const { locale, run } = fixture(t);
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
  assert.match(run(2, '--import', `data:text/javascript,${encodeURIComponent(preload)}`).stderr, /simulated EACCES/u);
});
