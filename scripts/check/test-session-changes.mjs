import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { zstdCompressSync } from 'node:zlib';

const repo = resolve(import.meta.dirname, '../..');

test('finds quoted workspace paths and retains tracked files in lib directories', (t) => {
  const tmp = join(repo, 'tmp');
  mkdirSync(tmp, { recursive: true });
  const scratch = mkdtempSync(join(tmp, 'session-changes-'));
  t.after(() => rmSync(scratch, { recursive: true }));
  const root = join(scratch, 'repo');
  const home = join(scratch, 'home');
  mkdirSync(join(root, '.githooks'), { recursive: true });
  const put = (path, content = 'fixture') => {
    const destination = join(root, path);
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, content);
  };
  put('AGENTS.md');
  for (const path of ['tools/session-changes.mjs', 'tools/lib/repo.mjs', 'tools/agent-inspect.mjs']) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    copyFileSync(join(repo, path), join(root, path));
  }

  const plugin = join('plugins', 'dsh-fixture');
  const relativeFile = 'src/relative file.ts';
  const absoluteFile = 'src/absolute file.ts';
  const generatedFile = `${plugin}/lib/build.js`;
  const trackedFile = `${plugin}/lib/hand written.js`;
  const nestedFile = `${plugin}/src/lib/helper.js`;
  const subdirFile = `${plugin}/src/inside here.ts`;
  const escapedFile = 'src/escaped file.ts';
  const unquotedFile = 'src/unquoted.ts';
  for (const file of [relativeFile, absoluteFile, generatedFile, trackedFile, nestedFile, subdirFile, escapedFile, unquotedFile]) put(file);
  put('lib/root-build.js');
  const outside = join(scratch, 'outside.ts');
  writeFileSync(outside, 'outside');
  symlinkSync(outside, join(root, 'src/link.ts'));
  const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'pipe' });
  git('init', '-q');
  git('add', '-f', '--', trackedFile);

  const session = 'session-synthetic';
  const now = Date.UTC(2026, 11, 2);
  const marker = join(root, 'command-executed');
  const tool = (name, args) => ({ type: 'tool/call', time: now, data: { name, arguments: JSON.stringify(args) } });
  const log = [
    { id: session, createdAt: now },
    tool('bash', { command: [
      `use '${relativeFile}' "${join(root, absoluteFile)}" src/escaped\\ file.ts ${unquotedFile}`,
      `use '${trackedFile}' ${generatedFile} ${nestedFile} lib/root-build.js`,
      `use '${outside}' ../outside.ts src/link.ts`,
      `touch '${marker}'`,
    ].join('\n') }),
    tool('bash', { command: "use 'src/inside here.ts'", workdir: join(root, plugin) }),
    tool('edit', { file_path: generatedFile }),
    { type:'tool/result', time:now, data:{message:{isError:true,content:[{type:'text',text:'grep pattern rejected: private-fixture'}]}} },
  ].map((entry) => JSON.stringify(entry)).join('\n');
  const dir = join(home, '.dsh/sessions', `--${root.slice(1).replaceAll('/', '-')}--`, session);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'session.v4.jsonl.zstd'), zstdCompressSync(log));

  const stats = execFileSync(process.execPath, ['tools/session-changes.mjs', session, '--stats'], {
    cwd:root, encoding:'utf8', env:{ ...process.env, HOME:home },
  });
  assert.deepEqual(JSON.parse(stats).errors, {'invalid-pattern':1});
  assert.doesNotMatch(stats, /private-fixture|command-executed/);
  const stdout = execFileSync(process.execPath, ['tools/session-changes.mjs', session, '--json'], {
    cwd: root, encoding: 'utf8', env: { ...process.env, HOME: home },
  });
  assert.deepEqual(JSON.parse(stdout).sessions[0].files,
    [relativeFile, absoluteFile, trackedFile, nestedFile, subdirFile, escapedFile, unquotedFile].sort());
  assert.equal(existsSync(marker), false);
});
