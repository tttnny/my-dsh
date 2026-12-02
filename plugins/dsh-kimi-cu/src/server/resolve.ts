/**
 * 安装位置与 MCP 启动入口解析。存在安装和入口可用分别判定。
 *
 * macOS 的二进制固定在 app 包里；Windows 的运行时默认装在
 * %LOCALAPPDATA%/Kimi Computer Use/kimi-cu.exe，KIMI_CU_WINDOWS_EXE 覆盖默认路径。
 */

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

/** 解析所需的三样外部输入，测试里可以全部替身。 */
export interface ResolveInput {
  /** process.platform 的值。 */
  platform: string;
  /** process.env。 */
  env: Record<string, string | undefined>;
  /** 文件是否存在。 */
  exists: (path: string) => boolean;
}

/** 解析结果：检测状态与 MCP 行要用的命令。 */
export interface ResolvedInstall {
  platform: KimiCuPlatform;
  supported: boolean;
  installed: boolean;
  /** 实际找到的安装路径；没找到是 null。 */
  path: string | null;
  /** 可供 MCP 管理器启动的命令。 */
  mcp: { command: string; args: string[] } | null;
  /** 当前平台的安装引导。 */
  install: InstallPlan | null;
  /** 机器可读的附注。 */
  notes: string[];
}

/**
 * 把 process.platform 归到三分类。
 * @param platform - process.platform。
 * @returns darwin / win32 / other。
 */
export function toPlatform(platform: string): KimiCuPlatform {
  if (platform === 'darwin') return 'darwin';
  if (platform === 'win32') return 'win32';
  return 'other';
}

/**
 * 当前平台的官方安装引导。
 * @param platform - 三分类平台。
 * @returns 安装计划；不支持的平台是 null。
 */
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

/**
 * 解析当前平台的安装位置与 MCP 命令。
 * @param input - 平台、环境变量与文件存在性判定。
 * @returns 解析结果。
 */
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
