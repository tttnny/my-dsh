/**
 * 宿主与浏览器半边共用的状态形状、路由与常量。
 *
 * 宿主用它产出状态，卡片用它渲染，两边共用连接进行中的判断。
 */

/** 当前平台的三分类：只支持 macOS 与 Windows，其余归到 other。 */
export type KimiCuPlatform = 'darwin' | 'win32' | 'other';

/** 安装引导里的步骤，卡片负责本地化。 */
export type InstallStep = 'install' | 'grant-permissions' | 'recheck' | 'upgrade';

/** `doctor` 的一项检查。 */
export interface DoctorCheck {
  /** 机器可读的检查 id，卡片据此挑文案。 */
  id: string;
  /** `doctor` 原始输出里的标签，未知项直接显示它。 */
  label: string;
  /** 检查是否通过；输出缺失或无法判定时为 null。 */
  ok: boolean | null;
}

export type DoctorOutcome = 'not-run' | 'passed' | 'failed' | 'unknown';

/** 一次 `doctor` 的结果。 */
export interface DoctorReport {
  /** 是否真的跑过 `doctor`。 */
  ran: boolean;
  /** 本机诊断的结论。 */
  outcome: DoctorOutcome;
  /** 与 outcome === 'passed' 一致，保留给已有调用方。 */
  ok: boolean;
  /** 参与诊断判定的检查项。 */
  checks: DoctorCheck[];
  /** 调用进程的检查项，仅用于排查。 */
  diagnosticChecks: DoctorCheck[];
  /** 原始输出，排障用。 */
  raw: string;
  /** 跑不起来或超时时的错误文本。 */
  error?: string;
}

/** 当前平台的安装引导。 */
export interface InstallPlan {
  /** 官方安装命令，原样展示给用户复制。 */
  command: string;
  /** 安装步骤。 */
  steps: InstallStep[];
  /** 中文文档地址。 */
  docsUrl: string;
  /** 英文文档地址。 */
  docsUrlEn: string;
}

/** 宿主连接状态，或插件的独占冲突 / 注册失败。 */
export interface KimiMcpStatus {
  state: string;
  lastError?: string;
}

/** MCP 管理器仍在建立连接。 */
export function isMcpConnecting(state: string | undefined): state is 'connecting' | 'reconnecting' {
  return state === 'connecting' || state === 'reconnecting';
}

/** 一次检测的完整结果。 */
export interface KimiCuStatus {
  platform: KimiCuPlatform;
  /** 当前平台是否受支持。 */
  supported: boolean;
  /** 是否找到了 KimiCU 安装，即使显式配置的启动路径无效。 */
  installed: boolean;
  /** 找到的安装路径；没找到是 null。 */
  path: string | null;
  /** 版本号；读不出来是 null。 */
  version: string | null;
  doctor: DoctorReport;
  /** 本机找到的 MCP 启动命令；入口缺失或配置无效时为 null。 */
  mcp: { command: string; args: string[] } | null;
  /** 宿主 MCP 管理器的实时状态；不可用或尚未注册时为 null。 */
  mcpStatus?: KimiMcpStatus | null;
  /** 当前平台的安装引导；不支持当前平台时是 null。 */
  install: InstallPlan | null;
  /** 机器可读的附注，例如 `legacy-install`。 */
  notes: string[];
  /** 检测完成的时间戳（毫秒）。 */
  checkedAt: number;
}

/** 状态路由：卡片走 Connection 的 `/api` 通道读它。 */
export const STATUS_ROUTE_PATH = '/api/dsh-kimi-cu/status';

/** macOS 的 KimiCU 命令行在 app 包里，不是 PATH 上的命令。 */
export const MACOS_BINARY = '/Applications/KimiCU.app/Contents/MacOS/kimi-cu';

/** 官方 MCP 启动脚本负责兼容性检查并默认启用 CodeAct。 */
export const MACOS_MCP_LAUNCHER = '/Applications/KimiCU.app/Contents/Resources/kimi-cu-mcp';

/** Windows 运行时的可执行文件名。 */
export const WINDOWS_EXE_NAME = 'kimi-cu.exe';

/** Windows 0.3.8 起的新安装目录名。 */
export const WINDOWS_DIR_NAME = 'Kimi Computer Use';

/** Windows 旧安装目录名，安装器会建 junction 兼容。 */
export const WINDOWS_LEGACY_DIR_NAME = 'KimiCU';

/** macOS 官方安装命令。 */
export const MACOS_INSTALL_COMMAND = 'curl -fsSL https://cdn.kimi.com/kimi-computer-use/latest/setup_macos.sh | bash';

/** Windows 官方安装命令。 */
export const WINDOWS_INSTALL_COMMAND = 'powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "Invoke-RestMethod \'https://cdn.kimi.com/kimi-computer-use-windows/latest/setup_windows.ps1\' | Invoke-Expression"';

/** 中文官方文档。 */
export const DOCS_URL = 'https://www.kimi.com/code/docs/kimi-code-cli/customization/plugins.html';

/** 英文官方文档。 */
export const DOCS_URL_EN = 'https://www.kimi.com/code/docs/en/kimi-code-cli/customization/plugins.html';
