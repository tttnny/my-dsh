import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

export async function runWithHome(home, argv, timeoutMs, findReady) {
  const child = spawn(argv[0], argv.slice(1), { env: { ...process.env, DSH_HOME: home }, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  let marker;
  let exited;
  let forceStop;
  const closed = new Promise((resolve) => {
    child.once('error', (error) => { output += `${error.message}\n`; });
    child.once('close', (code) => {
      clearTimeout(forceStop);
      exited = code ?? 1;
      resolve(exited);
    });
  });
  const kill = () => {
    if (exited !== undefined || forceStop !== undefined) return closed;
    child.kill('SIGTERM');
    forceStop = setTimeout(() => child.kill('SIGKILL'), 5_000).unref();
    return closed;
  };
  const onData = (chunk) => {
    output += chunk.toString();
    marker ??= findReady?.(output);
  };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
  const deadline = Date.now() + timeoutMs;
  while (exited === undefined && marker === undefined && Date.now() < deadline) await sleep(100);
  const status = exited ?? (marker === undefined ? null : 0);
  if (status === null) await kill();
  return { status, marker, get output() { return output; }, closed, kill };
}

export function bootWeb(bin, home, profile, overlayPath) {
  writeFileSync(overlayPath, [
    '- id: webserver',
    '  config:',
    '    host: 127.0.0.1',
    '    port: 0',
    '    compression: gzip',
    '- id: web-runtime',
    '  config:',
    '    openBrowser: false',
    '    printUrl: true',
    '',
  ].join('\n'));
  return runWithHome(home, [bin, '--profile', profile, '--patch', overlayPath], 90_000,
    (output) => /dsh web: (http\S+)(?=\s)/.exec(output)?.[1]);
}

export const redactLogin = (text) => text.replace(/([?&]token=)[^\s&#]+/g, '$1[已隐藏]');

export function bundleLoadErrors(output, { includeSkippedBundles = true } = {}) {
  const patterns = [
    /Cannot find package/, /plugin tree failed to load/, /failed to import:/, /never started/,
    /disabling profile plugin/,
    /startup failed/,
    /did not activate/,
    /skipping profile bundle "@lynn123411\//,
  ];
  if (includeSkippedBundles) patterns.push(/skipping profile bundle /);
  return output.split('\n').filter((line) => patterns.some((pattern) => pattern.test(line)));
}
