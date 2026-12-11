
import {
  DOCS_URL,
  DOCS_URL_EN,
  MACOS_BINARY,
  MACOS_MCP_LAUNCHER,
  MACOS_INSTALL_COMMAND,
  WINDOWS_DIR_NAME,
  WINDOWS_EXE_NAME,
  WINDOWS_INSTALL_COMMAND,
  WINDOWS_LEGACY_DIR_NAME,
  type InstallPlan,
  type KimiCuPlatform,
} from '../shared/status.ts';

export interface ResolveInput {
  platform: string;
  env: Record<string, string | undefined>;
  exists: (path: string) => boolean;
}

export interface ResolvedInstall {
  platform: KimiCuPlatform;
  supported: boolean;
  installed: boolean;
  path: string | null;
  mcp: { command: string; args: string[] } | null;
  install: InstallPlan | null;
  notes: string[];
}

export function toPlatform(platform: string): KimiCuPlatform {
  if (platform === 'darwin') return 'darwin';
  if (platform === 'win32') return 'win32';
  return 'other';
}

export function installPlan(platform: KimiCuPlatform): InstallPlan | null {
  if (platform === 'darwin') {
    return {
      command: MACOS_INSTALL_COMMAND,
      steps: ['install', 'grant-permissions', 'recheck'],
      docsUrl: DOCS_URL,
      docsUrlEn: DOCS_URL_EN,
    };
  }
  if (platform === 'win32') {
    return {
      command: WINDOWS_INSTALL_COMMAND,
      steps: ['install', 'recheck'],
      docsUrl: DOCS_URL,
      docsUrlEn: DOCS_URL_EN,
    };
  }
  return null;
}

export function resolveInstall(input: ResolveInput): ResolvedInstall {
  const platform = toPlatform(input.platform);

  if (platform === 'darwin') {
    const installed = input.exists(MACOS_BINARY);
    const launcher = installed && input.exists(MACOS_MCP_LAUNCHER);
    return {
      platform,
      supported: true,
      installed,
      path: installed ? MACOS_BINARY : null,
      mcp: launcher ? { command: MACOS_MCP_LAUNCHER, args: ['mcp', '-s', 'user', '--surface', 'codeact'] } : null,
      install: installPlan('darwin'),
      notes: installed && !launcher ? ['mcp-command-missing'] : [],
    };
  }

  if (platform === 'win32') {
    const base = input.env.LOCALAPPDATA || null;
    const primary = base === null ? null : base + '\\' + WINDOWS_DIR_NAME + '\\' + WINDOWS_EXE_NAME;
    const legacy = base === null ? null : base + '\\' + WINDOWS_LEGACY_DIR_NAME + '\\' + WINDOWS_EXE_NAME;
    const override = input.env.KIMI_CU_WINDOWS_EXE || null;
    const notes: string[] = [];
    let path: string | null = null;
    let command: string | null = null;
    if (override !== null && input.exists(override)) {
      path = command = override;
    } else {
      if (override !== null) notes.push('override-missing');
      if (base === null) notes.push('localappdata-missing');
      if (primary !== null && input.exists(primary)) {
        path = primary;
        if (override === null) command = primary;
      } else if (legacy !== null && input.exists(legacy)) {
        path = legacy;
        notes.push('legacy-install');
        if (override === null) notes.push('mcp-command-missing');
      }
    }

    const install = installPlan('win32');
    if (install !== null && notes.includes('legacy-install')) install.steps = ['upgrade', 'recheck'];

    return {
      platform,
      supported: true,
      installed: path !== null,
      path,
      mcp: command === null ? null : { command, args: ['mcp'] },
      install,
      notes,
    };
  }

  return {
    platform: 'other',
    supported: false,
    installed: false,
    path: null,
    mcp: null,
    install: null,
    notes: [],
  };
}
