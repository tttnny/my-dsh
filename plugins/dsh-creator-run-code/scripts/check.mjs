#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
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
function listSyntaxFiles(dir = root) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...listSyntaxFiles(path));
    else if (/\.(?:js|mjs)$/.test(entry.name)) files.push(relative(root, path));
  }
  return files.sort();
}
for (const file of listSyntaxFiles()) {
  if (!run(`syntax ${file}`, ['--check', file])) process.exit(1);
}
if (!run('unit tests', ['--test', ...testFiles])) process.exit(1);

const record = JSON.parse(readFileSync(new URL('../preset-baseline.json', import.meta.url), 'utf8'));
let kernelAvailable = true;
try {
  const { kernelAnchor } = await import('../build.mjs');
  kernelAnchor();
} catch (error) {
  kernelAvailable = false;
  console.log(`\n== skip upstream preset check ==\nNo DSH kernel available (${error.message}). Set DSH_INSTALL_DIR or install DSH >=${record.version} and retry`);
  console.log('\n== skip runtime check ==\nNo DSH kernel available; skipped test/runtime.mjs.');
}

if (kernelAvailable) {
  if (!run('upstream preset check', ['build.mjs', '--check'])) process.exit(1);
  if (!run('runtime check', ['test/runtime.mjs'])) process.exit(1);
  console.log('\ncheck passed: unit tests, upstream preset, runtime');
} else {
  console.log('\ncheck passed (offline): unit tests; upstream/runtime skipped: no DSH kernel');
}
