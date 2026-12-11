
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import type { DoctorCheck, DoctorOutcome, DoctorReport, KimiCuPlatform } from '../shared/status.ts';

const execFileAsync = promisify(execFile);

const MACOS_CHECK_IDS: Record<string, string> = {
  'accessibility (ax)': 'accessibility',
  'screen recording': 'screen-recording',
  'skylight post-to-pid': 'skylight',
  'bg-input (window-location spi)': 'bg-input',
  'signed keyboard': 'signed-keyboard',
};

const MACOS_PERMISSIONS = [
  { id: 'accessibility', label: 'Accessibility (AX)' },
  { id: 'screen-recording', label: 'Screen Recording' },
];
const MACOS_CONTROL_CHANNEL = { id: 'runtime-control', label: 'Runtime control channel' };

export interface ParsedDoctor extends Pick<DoctorReport, 'ok' | 'outcome' | 'checks' | 'diagnosticChecks'> {
  version: string | null;
}

function parseMacosCheck(line: string, index: number): DoctorCheck | null {
  const mark = line.slice(0, 1);
  if (mark !== '✅' && mark !== '❌') return null;
  const label = line.slice(1).trim();
  if (label === '') return null;
  const lower = label.toLowerCase();
  const id = /^runtime control channel(?:$|:)/.test(lower)
    ? MACOS_CONTROL_CHANNEL.id
    : MACOS_CHECK_IDS[lower] ?? 'check-' + String(index + 1);
  return { id, label, ok: mark === '✅' };
}

function doctorOutcome(checks: DoctorCheck[]): DoctorOutcome {
  if (checks.some((check) => check.ok === false)) return 'failed';
  return checks.length > 0 && checks.every((check) => check.ok === true) ? 'passed' : 'unknown';
}

export function parseDoctor(platform: KimiCuPlatform, raw: string): ParsedDoctor {
  const lines = raw.split('\n').map((line) => line.trim());

  if (platform === 'darwin') {
    const checks: DoctorCheck[] = [];
    const diagnosticChecks: DoctorCheck[] = [];
    const isServiceHeading = (line: string): boolean => /^Service \(authoritative/i.test(line);
    const isProcessHeading = (line: string): boolean => /^This process \(diagnostic/i.test(line);
    const scoped = lines.some((line) => isServiceHeading(line) || isProcessHeading(line));
    let section = scoped ? undefined : checks;
    for (const line of lines) {
      if (isServiceHeading(line)) { section = checks; continue; }
      if (isProcessHeading(line)) { section = diagnosticChecks; continue; }
      if (section === undefined) continue;
      const check = parseMacosCheck(line, section.length);
      if (check !== null) section.push(check);
    }
    const required = scoped ? [...MACOS_PERMISSIONS, MACOS_CONTROL_CHANNEL] : MACOS_PERMISSIONS;
    for (const check of required) {
      if (!checks.some(({ id }) => id === check.id)) checks.push({ ...check, ok: null });
    }
    const outcome = doctorOutcome(checks);
    return { outcome, ok: outcome === 'passed', checks, diagnosticChecks, version: null };
  }

  if (platform === 'win32') {
    let version: string | null = null;
    const mcpValues = new Set<string>();
    for (const line of lines) {
      if (line.startsWith('version=')) version = line.slice('version='.length).trim() || null;
      else if (line.startsWith('mcp=')) mcpValues.add(line.slice('mcp='.length).trim());
    }
    const mcp = mcpValues.size === 1 ? mcpValues.values().next().value : undefined;
    const checks = [{ id: 'mcp', label: 'MCP', ok: mcp === 'true' ? true : mcp === 'false' ? false : null }];
    const outcome = doctorOutcome(checks);
    return { outcome, ok: outcome === 'passed', checks, diagnosticChecks: [], version };
  }

  return { outcome: 'not-run', ok: false, checks: [], diagnosticChecks: [], version: null };
}

export interface DoctorRun extends DoctorReport {
  version: string | null;
}

export async function runDoctor(platform: KimiCuPlatform, binaryPath: string): Promise<DoctorRun> {
  if (platform === 'other' || binaryPath === '') {
    return { ...parseDoctor('other', ''), ran: false, raw: '' };
  }
  try {
    const { stdout, stderr } = await execFileAsync(binaryPath, ['doctor'], {
      timeout: 15000,
      windowsHide: true,
      encoding: 'utf8',
    });
    const raw = [stdout, stderr].filter(Boolean).join('\n');
    return { ran: true, ...parseDoctor(platform, raw), raw };
  } catch (error) {
    const record = error as { stdout?: string; stderr?: string; code?: unknown; killed?: boolean; signal?: string | null };
    const raw = [record.stdout, record.stderr].filter(Boolean).join('\n');
    const parsed = parseDoctor(platform, raw);
    const exited = typeof record.code === 'number' && !record.killed && record.signal == null;
    const outcome = exited && parsed.outcome === 'failed' ? 'failed' : 'unknown';
    return {
      ...parsed,
      ran: exited || record.killed === true || record.signal != null || raw !== '',
      outcome,
      ok: false,
      raw,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
