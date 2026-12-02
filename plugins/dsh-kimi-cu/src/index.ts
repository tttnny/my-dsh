
import { defineTool } from '@deepseek-ai/dsh-tools';
import type { Context } from '@deepseek-ai/cordis';
import type { HostConnectionHandle } from '@deepseek-ai/dsh-client-connection';

import type { KimiCuStatus } from './shared/status.ts';

import { createStatusRoute } from './server/router.ts';
import { createMacosSkillProvider } from './server/macos-skill.ts';
import { createMcpConnection, type ComputerUse, type McpManager } from './server/mcp.ts';
import { toPlatform } from './server/resolve.ts';
import { defaultStatusDetector, type StatusDetector } from './server/status.ts';
import { createUpdater } from './server/update.ts';
import { createUpdateRoute } from './server/update-router.ts';
import { fetchManifestText, runUpgradeProcess } from './server/update-runtime.ts';

export const name = 'dsh-kimi-cu';

export const inject = ['tools'];

const TOOL_NAME = 'kimi_cu_status';

type Detector = (refresh?: boolean) => Promise<KimiCuStatus>;

export function apply(ctx: Context, options?: { detect?: StatusDetector }): void {
  const detectBase = options?.detect ?? defaultStatusDetector();

  if (process.platform === 'darwin') {
    ctx.inject(['skills'], (injected) => {
      const { skills } = injected as Context & {
        skills: { registerProvider(create: (control: { signal: AbortSignal }) => ReturnType<typeof createMacosSkillProvider>): () => void };
      };
      return skills.registerProvider(({ signal }) => createMacosSkillProvider(signal, (message) => ctx.logger.warn(message)));
    });
  }

  const mcp = createMcpConnection((message) => ctx.logger.warn(message));
  const detect: Detector = async (refresh) => {
    const status = await detectBase(refresh);
    if (refresh) await mcp.sync(status);
    return { ...status, mcpStatus: mcp.read() };
  };

  const updater = createUpdater({
    platform: toPlatform(process.platform),
    current: async (refresh) => {
      const status = await detectBase(refresh);
      return { path: status.path, version: status.version };
    },
    fetchManifest: fetchManifestText,
    runUpgrade: (input) => runUpgradeProcess({
      binaryPath: input.binaryPath,
      args: input.version === null ? ['upgrade'] : ['upgrade', input.version],
      onLine: input.onLine,
    }),
    reconnect: async () => mcp.restart(await detectBase()),
  });

  ctx.tools.register(defineTool({
    name: TOOL_NAME,
    description: 'Check whether KimiCU (Kimi Computer Use) is installed and ready on this machine, and get the platform-specific install or repair steps. Call this when the mcp__kimi-cu__* tools are missing or a KimiCU call fails with a connection error.',
    parameters: {
      refresh: {
        type: 'boolean',
        description: 'Re-run detection instead of using the cached result and reconcile the MCP connection.',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          status: {
            type: 'string',
            description: 'JSON-encoded KimiCuStatus: platform, installed, path, version, doctor, mcp command, install plan and notes.',
          },
        },
      },
      render: (_args, value) => [{ type: 'text', text: value.status ?? '' }],
    },
    isConcurrencySafe: () => true,
    async execute(args) {
      const status = await detect(args.refresh === true);
      return { status: JSON.stringify(status) };
    },
  }));

  ctx.inject(['connection'], (connectionCtx) => {
    const connection = (connectionCtx as Context & { connection: HostConnectionHandle }).connection;
    const disposers = [
      connection.fetch.register(createStatusRoute(detect)),
      connection.fetch.register(createUpdateRoute(updater)),
    ];
    return () => {
      for (const dispose of disposers) void Promise.resolve(dispose()).catch(() => {});
    };
  });

  const logFailure = (error: unknown): void => ctx.logger.warn('KimiCU MCP: ' + String(error));
  ctx.inject(['computerUse'], (injected) => {
    const registry = (injected as Context & { computerUse: ComputerUse }).computerUse;
    void mcp.setRegistry(registry).catch(logFailure);
    return () => mcp.setRegistry(undefined).catch(logFailure);
  });
  ctx.inject(['mcpManager'], (injected) => {
    const manager = (injected as Context & { mcpManager: McpManager }).mcpManager;
    void mcp.setManager(manager).catch(logFailure);
    return () => mcp.setManager(undefined).catch(logFailure);
  });

  void detectBase()
    .then(async (status) => {
      await mcp.sync(status);
      if (!status.supported) return;
      if (status.notes.includes('detection-failed')) {
        ctx.logger.warn('KimiCU detection failed: ' + (status.doctor.error ?? 'unknown error'));
      } else if (status.notes.includes('override-missing')) {
        ctx.logger.warn('KIMI_CU_WINDOWS_EXE does not point to an installed KimiCU executable.');
      } else if (status.notes.includes('localappdata-missing')) {
        ctx.logger.warn('KimiCU cannot check the default Windows install path because LOCALAPPDATA is missing.');
      } else if (!status.installed) {
        ctx.logger.warn('KimiCU is not installed. Install it with: ' + (status.install?.command ?? ''));
      }
    })
    .catch(logFailure);
}
