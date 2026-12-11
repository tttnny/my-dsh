
import { readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';

import type { DoctorReport, KimiCuPlatform, KimiCuStatus } from '../shared/status.ts';
import { runDoctor, type DoctorRun } from './doctor.ts';
import { installPlan, resolveInstall, toPlatform } from './resolve.ts';

export interface StatusDeps {
  platform: string;
  env: Record<string, string | undefined>;
  exists: (path: string) => boolean;
  readVersion: (platform: KimiCuPlatform, path: string) => string | null;
  runDoctor: (platform: KimiCuPlatform, path: string) => Promise<DoctorRun>;
  now?: () => number;
  ttlMs?: number;
}

export type StatusRefresh = boolean | 'after-upgrade';
export type StatusDetector = (refresh?: StatusRefresh) => Promise<KimiCuStatus>;

function doctorUnavailable(error?: unknown): DoctorReport {
  return {
    ran: false,
    outcome: error === undefined ? 'not-run' : 'unknown',
    ok: false,
    checks: [],
    diagnosticChecks: [],
    raw: '',
    ...(error === undefined ? {} : { error: error instanceof Error ? error.message : String(error) }),
  };
}

export function parseMacosVersion(plist: string): string | null {
  const key = plist.indexOf('CFBundleShortVersionString');
  if (key === -1) return null;
  const open = plist.indexOf('<string>', key);
  if (open === -1) return null;
  const close = plist.indexOf('</string>', open);
  if (close === -1) return null;
  const value = plist.slice(open + '<string>'.length, close).trim();
  return value === '' ? null : value;
}

function readMacosVersion(binaryPath: string): string | null {
  try {
    return parseMacosVersion(readFileSync(join(dirname(dirname(binaryPath)), 'Info.plist'), 'utf8'));
  } catch {
    return null;
  }
}

export function createStatusDetector(deps: StatusDeps): StatusDetector {
  const ttl = deps.ttlMs ?? 10_000;
  const now = deps.now ?? Date.now;
  let cached: { at: number; value: KimiCuStatus } | undefined;
  let inflight: Promise<KimiCuStatus> | undefined;

  const failedStatus = (error: unknown): KimiCuStatus => {
    const platform = toPlatform(deps.platform);
    return {
      platform,
      supported: platform !== 'other',
      installed: false,
      path: null,
      version: null,
      doctor: doctorUnavailable(error),
      mcp: null,
      install: installPlan(platform),
      notes: ['detection-failed'],
      checkedAt: now(),
    };
  };

  const build = async (): Promise<KimiCuStatus> => {
    try {
      const resolved = resolveInstall({ platform: deps.platform, env: deps.env, exists: deps.exists });

      let version: string | null = null;
      if (resolved.path !== null) {
        try {
          version = deps.readVersion(resolved.platform, resolved.path);
        } catch {
          version = null;
        }
      }

      let doctor = doctorUnavailable();
      if (resolved.supported && resolved.path !== null) {
        try {
          const { version: doctorVersion, ...report } = await deps.runDoctor(resolved.platform, resolved.path);
          doctor = report;
          version = version ?? doctorVersion;
        } catch (error) {
          doctor = doctorUnavailable(error);
        }
      }

      return {
        platform: resolved.platform,
        supported: resolved.supported,
        installed: resolved.installed,
        path: resolved.path,
        version,
        doctor,
        mcp: resolved.mcp,
        install: resolved.install,
        notes: resolved.notes,
        checkedAt: now(),
      };
    } catch (error) {
      return failedStatus(error);
    }
  };

  return async (refresh = false) => {
    if (refresh === 'after-upgrade' && inflight !== undefined) await inflight;
    if (inflight !== undefined) return inflight;
    if (!refresh && cached !== undefined && now() - cached.at < ttl) return cached.value;
    inflight = build()
      .then((value) => {
        cached = { at: now(), value };
        return value;
      })
      .finally(() => {
        inflight = undefined;
      });
    return inflight;
  };
}

export function defaultStatusDetector(): StatusDetector {
  return createStatusDetector({
    platform: process.platform,
    env: process.env,
    exists: (path) => statSync(path, { throwIfNoEntry: false })?.isFile() ?? false,
    readVersion: (platform, path) => (platform === 'darwin' ? readMacosVersion(path) : null),
    runDoctor,
  });
}
