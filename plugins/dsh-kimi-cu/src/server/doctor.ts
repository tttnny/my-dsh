/**
 * doctor 探测与解析：macOS 看辅助功能/屏幕录制等检查项，Windows 看 mcp=true。
 *
 * 解析是纯函数，spawn 只在 runDoctor 里发生；测试用固定输出验解析，真机验收验 spawn。
 */

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import type { DoctorCheck, DoctorOutcome, DoctorReport, KimiCuPlatform } from '../shared/status.ts';

const execFileAsync = promisify(execFile);

/** macOS doctor 标签到机器可读 id 的映射。 */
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

/** 解析出来的 doctor 结果。 */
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

/**
 * 解析 doctor 的原始输出。
 * @param platform - 三分类平台。
 * @param raw - stdout 与 stderr 拼起来的文本。
 * @returns 检查项、是否全绿、版本号。
 */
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

/** 一次真实 doctor 调用的结果。 */
export interface DoctorRun extends DoctorReport {
  version: string | null;
}

/**
 * 跑一次 doctor。
 * @param platform - 三分类平台。
 * @param binaryPath - 要执行的 KimiCU 二进制。
 * @returns 解析后的结果；跑不起来时 error 有值，不抛。
 */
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
    // doctor 可以用非零退出报告明确的检查失败。异常中断或全绿后退出失败都无法确认整体状态。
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
