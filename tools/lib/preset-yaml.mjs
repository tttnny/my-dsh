import { realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { currentKernel } from './repo.mjs';

export const presetPlugin = '@deepseek-ai/dsh-agent-preset';

function resolveInclude(pkgPath) {
  return createRequire(realpathSync(pkgPath)).resolve('@deepseek-ai/cordis-plugin-include');
}

function resolveKernelInclude(kernel) {
  const anchor = kernel.pkgDir ? join(kernel.pkgDir, 'package.json') : join(kernel.dir, 'node_modules/@deepseek-ai/dsh/package.json');
  return resolveInclude(anchor);
}

export async function loadPresetYamlParser(root, kernel) {
  let includePath;
  if (kernel !== undefined) {
    includePath = resolveKernelInclude(kernel);
  } else {
    try {
      includePath = resolveInclude(join(root, 'plugins/dsh-model-submenu/package.json'));
    } catch (error) {
      if (error.code !== 'MODULE_NOT_FOUND') throw error;
      try {
        includePath = resolveKernelInclude(currentKernel());
      } catch (cause) {
        throw new Error('缺少 YAML 解析器，请先在 plugins/dsh-model-submenu 运行 corepack pnpm install --frozen-lockfile', { cause });
      }
    }
  }
  const { parseEntryYaml } = await import(pathToFileURL(includePath));
  if (typeof parseEntryYaml !== 'function') throw new Error(`${includePath} 没有导出 parseEntryYaml`);
  return parseEntryYaml;
}

export function parsePresetYaml(parseEntryYaml, source, path) {
  try {
    return parseEntryYaml(source);
  } catch (cause) {
    throw new Error(`无法解析 ${path} 的 YAML：${cause.message}`, { cause });
  }
}

export function findPresetPatchConfig(patches, id) {
  if (!Array.isArray(patches)) return undefined;
  for (const patch of patches) {
    if (!Array.isArray(patch?.insert)) continue;
    const entry = patch.insert.find((row) => row?.name === presetPlugin && row.config?.id === id);
    if (entry !== undefined) return entry.config;
  }
  return undefined;
}
