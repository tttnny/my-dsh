#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const offline = process.argv.includes('--offline');
const failOnUpdate = process.argv.includes('--fail-on-update');
const meta = JSON.parse(readFileSync(join(root, 'UPSTREAM.json'), 'utf8'));
const upstream = meta.upstream;
const current = upstream.commit;
let latest;
let error;

if (!offline) {
  try {
    latest = execFileSync('git', ['ls-remote', upstream.repository, 'refs/heads/main'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
      .trim().split(/\s+/)[0];
  } catch (cause) {
    error = String(cause?.message ?? cause);
  }
}

const installed = process.env.DSH_VERSION
  ?? (() => { try { return execFileSync('dsh', ['--version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(); } catch { return undefined; } })();
const dshDrift = installed !== undefined && installed !== meta.dshBaseline;

console.log(`pstack upstream: ${upstream.repository} (${upstream.path})`);
console.log(`pinned: ${upstream.version} @ ${current}`);
if (offline) console.log('upstream check: skipped (--offline)');
else if (error !== undefined) console.log(`upstream check: unavailable (${error})`);
else console.log(`latest main: ${latest}${latest === current ? ' (pinned)' : ' (update available)'}`);
console.log(`dsh baseline: ${meta.dshBaseline}${installed === undefined ? ' (installed version unknown)' : `; installed: ${installed}`}`);
if (dshDrift) console.log('DSH baseline changed: review docs/pstack-upstream.md and the DSH API mappings.');

const updateAvailable = error === undefined && latest !== undefined && latest !== current;
if (failOnUpdate && (updateAvailable || dshDrift)) process.exitCode = 1;
