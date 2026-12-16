#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

function run(label, args) {
  console.log(`\n== ${label} ==`);
  const result = spawnSync(process.execPath, args, { cwd: root, stdio: 'inherit' });
  if (result.error) {
    console.error(`failed: ${result.error.message}`);
    return false;
  }
  if (result.status !== 0) {
    console.error(`failed with exit code ${result.status}`);
    return false;
  }
  return true;
}

const testFiles = readdirSync(join(root, 'test'))
  .filter(name => name.endsWith('.test.js'))
  .sort()
  .map(name => join('test', name));
const syntaxFiles = [
  'index.js',
  'workflow.js',
  'build.mjs',
  'scripts/check.mjs',
  'test/runtime.mjs',
  ...testFiles,
];
for (const file of syntaxFiles) {
  if (!run(`syntax ${file}`, ['--check', file])) process.exit(1);
}
if (!run('unit tests', ['--test', ...testFiles])) process.exit(1);

let kernelAvailable = true;
try {
  const { kernelAnchor } = await import('../build.mjs');
  kernelAnchor();
} catch (error) {
  kernelAvailable = false;
  console.log(`\n== skip upstream preset check ==\nNo DSH kernel available (${error.message}). Set DSH_INSTALL_DIR or install DSH >=0.3.0-rc.3 and retry`);
  console.log('\n== skip runtime check ==\nNo DSH kernel available; skipped test/runtime.mjs.');
}

if (kernelAvailable) {
  if (!run('upstream preset check', ['build.mjs', '--check'])) process.exit(1);
  if (!run('runtime check', ['test/runtime.mjs'])) process.exit(1);
  console.log('\ncheck passed: unit tests, upstream preset, runtime');
} else {
  console.log('\ncheck passed (offline): unit tests; upstream/runtime skipped: no DSH kernel');
}
