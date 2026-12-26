import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { zstdCompressSync } from 'node:zlib';

const repo = resolve(import.meta.dirname, '../..');

function officialProjectKey(cwd) {
  let readable = '';
  let sepRun = false;
  for (let i = 0; i < cwd.length; i += 1) {
    const ch = cwd[i];
    if (ch === '/' || ch === '\\' || ch === ':') {
      if (!sepRun) readable += '-';
      sepRun = true;
    } else if (ch !== '~' && /[A-Za-z0-9._-]/.test(ch)) {
      readable += ch;
      sepRun = false;
    } else {
      readable += '~' + ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0');
      sepRun = false;
    }
  }
  return `--${readable.replace(/^-+/u, '') || 'root'}--`;
}

test('裸 UUID、旧前缀、空格路径、DSH_HOME 与成功写入配对统计', (t) => {
  const tmp = join(repo, 'tmp');
  mkdirSync(tmp, { recursive: true });
  const scratch = mkdtempSync(join(tmp, 'session-changes-'));
  t.after(() => rmSync(scratch, { recursive: true, force: true }));
  const root = join(scratch, 'repo with space');
  const dshHome = join(scratch, 'custom-dsh-home');
  const fakeHome = join(scratch, 'fake-home');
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
  const trackedFile = `${plugin}/lib/hand written.js`;
  const generatedFile = `${plugin}/lib/build.js`;
  for (const file of ['src/only-read.ts', 'src/written.ts', 'src/edited.ts', 'src/failed.ts', trackedFile, generatedFile]) put(file);
  const outside = join(scratch, 'outside.ts');
  writeFileSync(outside, 'outside');
  symlinkSync(outside, join(root, 'src/link.ts'));
  const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'pipe' });
  git('init', '-q');
  git('add', '-f', '--', trackedFile);

  const now = Date.UTC(2026, 11, 2);
  let seq = 0;
  const call = (name, args) => ({ type: 'tool/call', time: now, data: { callId: `c${++seq}`, name, arguments: JSON.stringify(args) } });
  const resultFor = (callEvent, { isError = false, text = 'ok' } = {}) => ({
    type: 'tool/result', time: now + 1,
    data: { message: { toolCallId: callEvent.data.callId, isError, content: [{ type: 'text', text }] } },
  });
  const writeSession = (dirProjectName, dirName, id, events) => {
    const dir = join(dshHome, 'sessions', dirProjectName, dirName);
    mkdirSync(dir, { recursive: true });
    const log = [{ id, version: 4, cwd: root, createdAt: now }, ...events].map((e) => JSON.stringify(e)).join('\n');
    writeFileSync(join(dir, 'session.v4.jsonl.zstd'), zstdCompressSync(log));
  };

  const uuid = '11111111-2222-4333-8444-555555555555';
  const c1 = call('bash', { command: 'grep foo src/only-read.ts' });
  const c2 = call('write', { file_path: 'src/written.ts' });
  const c3 = call('edit', { file_path: 'src/edited.ts' });
  const c4 = call('write', { file_path: 'src/failed.ts' });
  const c5 = call('bash', { command: "printf 'hi' > 'src/redirect ok.ts'" });
  const c6 = call('edit', { file_path: 'src/unpaired.ts' });
  writeSession(officialProjectKey(root), uuid, uuid, [
    c1, resultFor(c1, { text: 'foo in src/only-read.ts' }),
    c2, resultFor(c2),
    c3, resultFor(c3),
    c4, resultFor(c4, { isError: true, text: 'grep pattern rejected: private-fixture' }),
    c5, resultFor(c5),
    c6,
  ]);

  const oldId = 'session-33333333-4444-4555-8666-777777777777';
  const oldCall = call('write', { file_path: `${plugin}/lib/build.js` });
  const oldCall2 = call('write', { file_path: trackedFile });
  writeSession('--migrated-lossy-dir--', 'session-33333333-4444-4555-8666-777777777777', oldId, [
    oldCall, resultFor(oldCall),
    oldCall2, resultFor(oldCall2),
  ]);

  const env = { ...process.env, DSH_HOME: dshHome, HOME: fakeHome };
  delete env.DSH_INSTALL_DIR;

  const stats = execFileSync(process.execPath, ['tools/session-changes.mjs', uuid, '--stats'], { cwd: root, encoding: 'utf8', env });
  const statsJson = JSON.parse(stats);
  assert.ok(statsJson.results >= 1);
  assert.deepEqual(statsJson.errors, { 'invalid-pattern': 1 });
  assert.doesNotMatch(stats, /private-fixture|command-executed/);

  const prefixedStats = spawnSync(process.execPath, ['tools/session-changes.mjs', `session-${uuid}`, '--stats'], { cwd: root, encoding: 'utf8', env });
  assert.equal(prefixedStats.status, 0, prefixedStats.stderr);
  assert.ok(JSON.parse(prefixedStats.stdout).results >= 1);

  const oldStats = execFileSync(process.execPath, ['tools/session-changes.mjs', '33333333-4444-4555-8666-777777777777', '--stats'], { cwd: root, encoding: 'utf8', env });
  assert.ok(JSON.parse(oldStats).results >= 2);

  const stdout = execFileSync(process.execPath, ['tools/session-changes.mjs', uuid, '--json'], { cwd: root, encoding: 'utf8', env });
  const session0 = JSON.parse(stdout).sessions[0];
  assert.deepEqual(session0.files, ['src/edited.ts', 'src/redirect ok.ts', 'src/written.ts'].sort());
  assert.deepEqual(session0.files, session0.editedFiles);
  assert.ok(session0.mentionedFiles.includes('src/only-read.ts'));
  assert.ok(!session0.files.includes('src/failed.ts'));
  assert.ok(!session0.files.includes('src/unpaired.ts'));

  const oldOut = execFileSync(process.execPath, ['tools/session-changes.mjs', oldId, '--json'], { cwd: root, encoding: 'utf8', env });
  assert.deepEqual(JSON.parse(oldOut).sessions[0].files, [trackedFile], '只计成功写入且保留被 git 跟踪的 lib 手写文件，忽略生成 lib');

  const missing = spawnSync(process.execPath, ['tools/session-changes.mjs', '55555555-6666-4777-8888-999999999999', '--stats'], { cwd: root, encoding: 'utf8', env });
  assert.notEqual(missing.status, 0);
  assert.equal(existsSync(join(root, 'src/redirect ok.ts')), false, '工具只读会话日志，绝不执行会话里的 bash');
});
