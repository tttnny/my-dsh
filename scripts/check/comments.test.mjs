import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';

const repo = join(import.meta.dirname, '../..');

function fixture(t) {
  const scratch = join(repo, 'tmp');
  mkdirSync(scratch, { recursive: true });
  const root = mkdtempSync(join(scratch, 'comments-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));

  function file(path, text) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  function git(...args) {
    return execFileSync('git', args, { cwd: root, encoding: 'utf8' });
  }
  function lint(...args) {
    return spawnSync(process.execPath, ['scripts/check/comments.mjs', ...args], { cwd: root, encoding: 'utf8' });
  }

  git('init', '-q');
  git('config', 'user.name', 'Comment Check');
  git('config', 'user.email', 'comments@example.invalid');
  git('config', 'commit.gpgsign', 'false');
  git('config', 'core.hooksPath', '.disabled-hooks');
  file('skills-lock.json', '{"skills":{"upstream-skill":{}}}\n');
  file('tools/lib/preset-copies.json', '{"copies":[{"id":"official","official":"original"}]}\n');
  for (const name of ['comments.mjs', 'python-comments.py']) {
    file(`scripts/check/${name}`, '');
    copyFileSync(join(repo, 'scripts/check', name), join(root, 'scripts/check', name));
  }
  const plugin = 'plugins/dsh-model-submenu';
  file(`${plugin}/package.json`, '{}\n');
  symlinkSync(join(repo, plugin, 'node_modules'), join(root, plugin, 'node_modules'), 'dir');
  git('add', 'skills-lock.json', 'tools/lib/preset-copies.json');
  return { file, git, lint };
}

test('reports real comment tokens while skipping literals, shebangs and copied files', t => {
  const { file, git, lint } = fixture(t);
  file('view.tsx', [
    'const pattern = /[/*][*/]/;',
    'const value = `// literal ${/* template */ 1}`;',
    'const jsx = <span>literal // text {/* JSX */}</span>;',
    'let answer = 42; // inline',
    '',
  ].join('\n'));
  file('config.yaml', 'url: a#b\nquoted: "# literal"\ninput: |\n  # literal\nnext: true # YAML\n');
  file('source.py', '#!/usr/bin/env python3\nstring = """\n# literal\n"""\nflag = "🦊" # Python\n');
  file('styles.css', 'a { content: "/* literal */"; background: url( "url" /* CSS URL */ ); }\n/* CSS */\n');
  file('image.svg', '<svg><text>it\'s text</text><!-- SVG --><![CDATA[<!-- literal -->]]></svg>');
  file('shell.sh', [
    '#!/bin/sh',
    "cat <<-'MARKER'",
    '\t# literal',
    '\tMARKER',
    'value=$((2 << 4))',
    'printf "%s" "# literal" # Shell',
    '',
  ].join('\n'));
  file('archive/old.ts', '// archived');
  file('.agents/skills/upstream-skill/tool.ts', '// upstream');
  file('presets/official/official.patch.yml', '# copy');
  const generatedPreview = 'plugins/dsh-model-submenu/docs/preview.zh.svg';
  file(generatedPreview, '<!-- generated -->');
  git('add', 'view.tsx', 'config.yaml', 'source.py', 'styles.css', 'image.svg', 'shell.sh',
    'archive', '.agents', 'presets', generatedPreview);
  const result = lint('--inventory');
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.stdout.trim().split('\n').map(line => JSON.parse(line).text), [
    '# YAML', '<!-- SVG -->', '# Shell', '# Python', '/* CSS URL */', '/* CSS */', '/* template */', '/* JSX */', '// inline',
  ]);
});

test('compares staged content by path and multiplicity and ratchets after each commit', t => {
  const { file, git, lint } = fixture(t);
  const path = 'file with space.ts';
  file(path, '// existing\nexport const value = 1;\n');
  git('add', path);
  assert.equal(lint('--staged').status, 1);
  git('commit', '-qm', 'old baseline');
  file(path, '// existing\nexport const value = 2;\n');
  git('add', path);
  file(path, '// unstaged\n');
  let result = lint('--staged');
  assert.equal(result.status, 0, result.stderr);
  file(path, '// existing\n// existing\nexport const value = 2;\n');
  git('add', path);
  result = lint('--staged');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /file with space\.ts:2:/u);
  file(path, 'export const value = 2;\n');
  git('add', path);
  result = lint('--staged');
  assert.equal(result.status, 0, result.stderr);
  git('commit', '-qm', 'remove comment');
  file(path, '// existing\nexport const value = 2;\n');
  git('add', path);
  assert.equal(lint('--staged').status, 1);
});

test('allows deleting prose lines from JSDoc while rejecting replacements or copies', t => {
  const { file, git, lint } = fixture(t);
  const path = 'typed.js';
  const type = ' * @type {number}';
  const source = lines => ['/**', ...lines, ' */', 'const value = 1;', ''].join('\n');
  file(path, source([' * Existing prose.', type]));
  git('add', path);
  git('commit', '-qm', 'old baseline');
  const shorter = source([type]);
  file(path, shorter);
  git('add', path);
  assert.equal(lint('--staged').status, 0);
  file(path, source([' * New prose.', type]));
  git('add', path);
  assert.equal(lint('--staged').status, 1);
  file(path, shorter + shorter.replace('const value', 'const other'));
  git('add', path);
  assert.equal(lint('--staged').status, 1);
});

test('applies the same comment budget to committed renames, additions and copies', t => {
  const { file, git, lint } = fixture(t);
  const source = '// historical\n' + 'export const value = 42;\n';
  file('old.ts', source);
  git('add', 'old.ts');
  git('commit', '-qm', 'old baseline');
  const base = git('rev-parse', 'HEAD').trim();
  git('mv', 'old.ts', 'renamed.ts');
  assert.equal(lint('--staged').status, 0);
  git('commit', '-qm', 'rename whole file');
  assert.equal(lint('--base', base).status, 0);

  file('copied.ts', source);
  git('add', 'copied.ts');
  git('commit', '-qm', 'copy source');
  const copied = lint('--base', base);
  assert.equal(copied.status, 1);
  assert.match(copied.stderr, /(?:copied|renamed)\.ts:1: 新增代码注释/u);
});

test('works cleanly when skills-lock.json is absent', t => {
  const { file, git, lint } = fixture(t);
  git('rm', '-fq', 'skills-lock.json');
  file('plain.ts', 'export const x = 1;\n');
  git('add', 'plain.ts');
  assert.equal(lint('--staged').status, 0);
  file('plain.ts', '// forbidden\nexport const x = 1;\n');
  git('add', 'plain.ts');
  const blocked = lint('--staged');
  assert.equal(blocked.status, 1);
  assert.match(blocked.stderr, /plain\.ts:1: 新增代码注释/u);
});
