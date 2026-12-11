
import { spawn } from 'node:child_process';

import type { UpgradeRun } from './update.ts';

export const UPDATE_TIMEOUT_MS = 300_000;

const MANIFEST_TIMEOUT_MS = 5_000;

export async function fetchManifestText(url: string): Promise<string> {
  const response = await fetch(url, { signal: AbortSignal.timeout(MANIFEST_TIMEOUT_MS) });
  if (!response.ok) throw new Error('HTTP ' + String(response.status));
  return response.text();
}

export interface RunUpgradeProcessInput {
  binaryPath: string;
  args: string[];
  onLine: (line: string) => void;
  timeoutMs?: number;
}

export function runUpgradeProcess(input: RunUpgradeProcessInput): Promise<UpgradeRun> {
  const timeoutMs = input.timeoutMs ?? UPDATE_TIMEOUT_MS;
  return new Promise<UpgradeRun>((resolve) => {
    let raw = '';
    let pending = '';
    let settled = false;
    let timer: NodeJS.Timeout | undefined;
    let markExited = (_result: { code: number | null; raw: string }): void => {};
    const whenExited = new Promise<{ code: number | null; raw: string }>((done) => {
      markExited = done;
    });

    const finish = (run: Omit<UpgradeRun, 'whenExited'>): void => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      resolve({ ...run, whenExited });
    };

    const push = (chunk: string): void => {
      raw += chunk;
      pending += chunk;
      const lines = pending.split('\n');
      pending = lines.pop() ?? '';
      for (const line of lines) input.onLine(line);
    };

    let child;
    try {
      child = spawn(input.binaryPath, input.args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    } catch (error) {
      markExited({ code: null, raw: error instanceof Error ? error.message : String(error) });
      finish({ code: null, raw: error instanceof Error ? error.message : String(error), timedOut: false });
      return;
    }

    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => push(chunk));
    child.stderr?.on('data', (chunk: string) => push(chunk));
    child.on('error', (error) => {
      markExited({ code: null, raw: raw + error.message });
      finish({ code: null, raw: raw + (error instanceof Error ? error.message : String(error)), timedOut: false });
    });
    child.on('close', (code) => {
      if (pending !== '') input.onLine(pending);
      markExited({ code, raw });
      finish({ code, raw, timedOut: false });
    });

    timer = setTimeout(() => finish({ code: null, raw, timedOut: true }), timeoutMs);
  });
}
