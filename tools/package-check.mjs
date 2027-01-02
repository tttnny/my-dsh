#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';

const cwd = process.cwd();
const testsOnly = process.argv.includes('--tests');
const limit = Math.max(1, Number(process.env.DSH_TASK_CONCURRENCY) || (availableParallelism?.() ?? 1));

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function buildTask() {
  if (existsSync(join(cwd, 'build.mjs'))) {
    return { label: 'build', command: process.execPath, args: ['build.mjs'] };
  }
  if (existsSync(join(cwd, 'tsdown.config.ts'))) {
    const manifest = join(cwd, 'node_modules/tsdown/package.json');
    const bin = existsSync(manifest) ? readJson(manifest).bin?.tsdown ?? './dist/run.mjs' : './dist/run.mjs';
    return { label: 'build', command: process.execPath, args: [join('node_modules/tsdown', bin)] };
  }
  return undefined;
}

function typecheckTask() {
  if (!existsSync(join(cwd, 'tsconfig.json')) || !existsSync(join(cwd, 'node_modules/typescript/bin/tsc'))) return undefined;
  const cacheDir = join(cwd, 'node_modules/.cache');
  mkdirSync(cacheDir, { recursive: true });
  return {
    label: 'typecheck',
    command: process.execPath,
    args: [
      'node_modules/typescript/bin/tsc', '-p', 'tsconfig.json', '--noEmit', '--pretty', 'false',
      '--incremental', '--tsBuildInfoFile', join('node_modules/.cache', 'tsconfig.tsbuildinfo'),
    ],
  };
}

function testTasks() {
  const tasks = [];
  const scriptsDir = join(cwd, 'scripts');
  if (existsSync(scriptsDir)) {
    for (const name of readdirSync(scriptsDir).sort()) {
      if (/^(?:smoke|test)-.*\.mjs$/u.test(name)) {
        tasks.push({ label: `scripts/${name}`, command: process.execPath, args: [join('scripts', name)] });
      }
    }
  }
  const testDir = join(cwd, 'test');
  if (existsSync(testDir)) {
    for (const name of readdirSync(testDir).sort()) {
      if (/\.test\.mjs$/u.test(name)) {
        tasks.push({ label: `test/${name}`, command: process.execPath, args: [join('test', name)] });
      }
    }
  }
  return tasks;
}

function assertTask() {
  if (!existsSync(join(cwd, 'scripts/assert-lib-untracked.mjs'))) return undefined;
  return {
    label: 'assert:lib-untracked',
    command: process.execPath,
    args: ['scripts/assert-lib-untracked.mjs'],
  };
}

function runTask(task) {
  return new Promise((resolve) => {
    const child = spawn(task.command, task.args, { cwd, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
    const stdout = [];
    const stderr = [];
    child.stdout.on('data', (chunk) => stdout.push(chunk));
    child.stderr.on('data', (chunk) => stderr.push(chunk));
    child.on('error', (error) => {
      resolve({ ...task, status: 2, stdout: Buffer.concat(stdout).toString('utf8'), stderr: Buffer.concat(stderr).toString('utf8') + error.message });
    });
    child.on('close', (code) => {
      resolve({
        ...task,
        status: code ?? 1,
        stdout: Buffer.concat(stdout).toString('utf8'),
        stderr: Buffer.concat(stderr).toString('utf8'),
      });
    });
  });
}

async function runTasks(tasks) {
  const results = new Array(tasks.length);
  let next = 0;
  const width = Math.max(1, Math.min(limit, tasks.length));
  await Promise.all(Array.from({ length: width }, async () => {
    for (;;) {
      const index = next;
      next += 1;
      if (index >= tasks.length) return;
      results[index] = await runTask(tasks[index]);
    }
  }));
  return results;
}

function report(results) {
  let failed = 0;
  for (const result of results) {
    if (result.stdout) process.stdout.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
    if (result.status !== 0) {
      failed += 1;
      console.error(`${result.label}: 退出码 ${result.status}`);
    }
  }
  return failed;
}

if (testsOnly) {
  const results = await runTasks(testTasks());
  process.exitCode = report(results) === 0 ? 0 : 1;
} else {
  const phaseOne = [typecheckTask(), buildTask()].filter(Boolean);
  const first = await runTasks(phaseOne);
  const firstFailures = report(first);
  if (firstFailures !== 0) {
    process.exitCode = 1;
  } else {
    const phaseTwo = [...testTasks(), assertTask()].filter(Boolean);
    const second = await runTasks(phaseTwo);
    process.exitCode = report(second) === 0 ? 0 : 1;
  }
}
