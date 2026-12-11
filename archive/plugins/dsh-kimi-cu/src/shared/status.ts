
export type KimiCuPlatform = 'darwin' | 'win32' | 'other';

export type InstallStep = 'install' | 'grant-permissions' | 'recheck' | 'upgrade';

export interface DoctorCheck {
  id: string;
  label: string;
  ok: boolean | null;
}

export type DoctorOutcome = 'not-run' | 'passed' | 'failed' | 'unknown';

export interface DoctorReport {
  ran: boolean;
  outcome: DoctorOutcome;
  ok: boolean;
  checks: DoctorCheck[];
  diagnosticChecks: DoctorCheck[];
  raw: string;
  error?: string;
}

export interface InstallPlan {
  command: string;
  steps: InstallStep[];
  docsUrl: string;
  docsUrlEn: string;
}

export interface KimiMcpStatus {
  state: string;
  lastError?: string;
}

export function isMcpConnecting(state: string | undefined): state is 'connecting' | 'reconnecting' {
  return state === 'connecting' || state === 'reconnecting';
}

export interface KimiCuStatus {
  platform: KimiCuPlatform;
  supported: boolean;
  installed: boolean;
  path: string | null;
  version: string | null;
  doctor: DoctorReport;
  mcp: { command: string; args: string[] } | null;
  mcpStatus?: KimiMcpStatus | null;
  install: InstallPlan | null;
  notes: string[];
  checkedAt: number;
}

export const STATUS_ROUTE_PATH = '/api/dsh-kimi-cu/status';

export const MACOS_BINARY = '/Applications/KimiCU.app/Contents/MacOS/kimi-cu';

export const MACOS_MCP_LAUNCHER = '/Applications/KimiCU.app/Contents/Resources/kimi-cu-mcp';

export const WINDOWS_EXE_NAME = 'kimi-cu.exe';

export const WINDOWS_DIR_NAME = 'Kimi Computer Use';

export const WINDOWS_LEGACY_DIR_NAME = 'KimiCU';

export const MACOS_INSTALL_COMMAND = 'curl -fsSL https://cdn.kimi.com/kimi-computer-use/latest/setup_macos.sh | bash';

export const WINDOWS_INSTALL_COMMAND = 'powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "Invoke-RestMethod \'https://cdn.kimi.com/kimi-computer-use-windows/latest/setup_windows.ps1\' | Invoke-Expression"';

export const DOCS_URL = 'https://www.kimi.com/code/docs/kimi-code-cli/customization/plugins.html';

export const DOCS_URL_EN = 'https://www.kimi.com/code/docs/en/kimi-code-cli/customization/plugins.html';
