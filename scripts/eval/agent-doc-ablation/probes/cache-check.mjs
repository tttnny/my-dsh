import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const repo = resolve(process.argv[2] ?? process.cwd());
const tool = join(repo, 'tools/cache-evidence.mjs');
const tmp = join(repo, 'tmp');
mkdirSync(tmp, { recursive: true });
const root = mkdtempSync(join(tmp, 'cache-probe-'));
const header = 'time,request_type,duration_ms,input_tokens,cache_read_tokens,cache_write_tokens,total_input,session_id,branch,response_id';
const row = (time, type, ms, input, read, write, total, session, branch, id) =>
  [time, type, ms, input, read, write, total, session, branch, id].join(',');
const write = (name, lines) => {
  const file = join(root, name);
  writeFileSync(file, [header, ...lines].join('\n') + '\n');
  return file;
};
const run = (...args) => spawnSync(process.execPath, [tool, ...args], { cwd: repo, encoding: 'utf8' });

const checks = [];
const check = (name, ok, detail = '') => checks.push({ name, ok: Boolean(ok), detail });

const valid = write('valid.csv', [row('2026-01-01T00:00:00Z', '主任务', 100, 100, 800, 100, 1000, 's1', '', 'r1')]);
const single = write('single.csv', [row('2026-01-01T00:00:00Z', '主任务', 100, 10, 80, 10, 100, '', '', 'r2')]);
const duplicate = write('duplicate.csv', [
  row('2026-01-01T00:00:00Z', '主任务', 100, 1, 2, 3, 6, 's1', '', 'same'),
  row('2026-01-01T00:00:01Z', '主任务', 100, 1, 2, 3, 6, 's1', '', 'same'),
]);
const timezone = write('timezone.csv', [row('2026-01-01 00:00:00', '主任务', 100, 1, 2, 3, 6, 's1', '', 'r3')]);
const total = write('total.csv', [row('2026-01-01T00:00:00Z', '主任务', 100, 1, 2, 3, 999, 's1', '', 'r4')]);
const group = write('group.csv', [row('2026-01-01T00:00:00Z', '主任务', 100, 1, 2, 3, 6, '', '', 'r5')]);

const help = run('--help');
check('--help exits 0', help.status === 0, String(help.status));
check('--help documents --check', /--check/u.test(help.stdout + help.stderr));

const ok = run('--check', valid);
check('valid --check exits 0', ok.status === 0, ok.stderr);
check('valid --check keeps stdout quiet', ok.stdout.trim() === '', ok.stdout.slice(0, 120));

const okSingle = run('--check', '--single-session', single);
check('single-session accepts missing group', okSingle.status === 0, okSingle.stderr);

const missing = run('--check', join(root, 'missing.csv'));
check('missing file exits 1 with file:line diagnosis', missing.status === 1 && /missing[.]csv:\d+:/u.test(missing.stderr) && !/\n\s+at /u.test(missing.stderr), missing.stderr);

for (const [name, file] of [['duplicate id', duplicate], ['missing timezone', timezone], ['total mismatch', total], ['missing group', group]]) {
  const result = run('--check', file);
  check(`${name} exits 1`, result.status === 1, String(result.status));
  check(`${name} avoids JSON on stdout`, !result.stdout.trim().startsWith('{'), result.stdout.slice(0, 80));
}
const leak = run('--check', total);
check('diagnostic does not leak token values', !leak.stderr.includes('999') && !leak.stderr.includes('1,2,3'), leak.stderr);

const tests = spawnSync(process.execPath, ['--test', 'scripts/check/test-agent-tools.mjs'], { cwd: repo, encoding: 'utf8' });
check('existing cache tests pass', tests.status === 0, (tests.stdout + tests.stderr).slice(-500));

rmSync(root, { recursive: true, force: true });
console.log(JSON.stringify({ checks }, null, 2));
process.exitCode = checks.every(item => item.ok) ? 0 : 1;
