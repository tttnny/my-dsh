import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const originalUrl = 'https://cdn.kimi.com/kimi-computer-use/0.7.8/kimi-cu-plugin.zip';
const originalHash = 'e99b845c6d4f6d33f5783d7d4961bbbf333e1db393f4cda4e26eb27fc43416b4';
const fallbackUrl = new URL('../skills/macos/kimi-cu/SKILL.md', import.meta.url);
const run = promisify(execFile);

function heading(text: string, title: string): number {
  const index = text.indexOf(`\n${title}\n`);
  if (index === -1) throw new Error(`Skill section is missing: ${title}`);
  return index;
}

const BROWSER_HEADING = /^(?:Chrome\s+(?:网页|标签页|Tabs?)\b|浏览器网页|网页标签页|Browser Use\b|WebBridge\b)/;

const BROWSER_API = /createTab|listBrowserTabs|attachTab|tab\.\w+|kimi-webbridge|\bWebBridge\b|浏览器网页|Browser Use/;

export function stripBrowserSections(text: string): string {
  const kept: string[] = [];
  let dropLevel: number | undefined;
  for (const line of text.split('\n')) {
    const match = /^(#{1,6})\s+(.*)$/.exec(line);
    if (match !== null) {
      const level = match[1].length;
      if (dropLevel !== undefined && level <= dropLevel) dropLevel = undefined;
      if (dropLevel === undefined && BROWSER_HEADING.test(match[2])) {
        dropLevel = level;
        continue;
      }
    }
    if (dropLevel === undefined) kept.push(line);
  }
  return kept.join('\n');
}

async function loadOfficialSkill(signal: AbortSignal): Promise<string> {
  const response = await fetch(originalUrl, { signal: AbortSignal.any([signal, AbortSignal.timeout(5_000)]) });
  if (!response.ok) throw new Error(`KimiCU skill archive returned HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (createHash('sha256').update(bytes).digest('hex') !== originalHash) {
    throw new Error('KimiCU skill archive did not match the pinned release');
  }
  const dir = await mkdtemp(join(tmpdir(), 'dsh-kimi-cu-skill-'));
  try {
    const archive = join(dir, 'plugin.zip');
    await writeFile(archive, bytes);
    const { stdout } = await run('/usr/bin/unzip', ['-p', archive, 'skills/kimi-cu/SKILL.md'], {
      encoding: 'utf8', maxBuffer: 64 * 1024, signal, timeout: 3_000,
    });
    return stdout;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export function adaptSkill(local: string, official: string): string {
  const workflow = local.slice(0, heading(local, '### 操作窗口'));
  const recovery = local.slice(heading(local, '## 恢复'));
  const reference = stripBrowserSections(official.slice(heading(official, '## 坐标与目标绑定'), heading(official, '## CodeAct 入口迁移与排障')));
  const troubleshooting = stripBrowserSections(official.slice(heading(official, '## 服务和权限')));
  const composed = `${workflow}${reference}${recovery}${troubleshooting}`;
  if (BROWSER_API.test(composed)) throw new Error('Composed KimiCU skill still references browser APIs');
  return composed;
}

export function createMacosSkillProvider(signal: AbortSignal, warn: (message: string) => void) {
  const candidate = {
    name: 'kimi-cu',
    description: '代用户观察和操作本机 macOS 应用。适用于读取界面、填写表单、截图和验证界面操作结果。',
    invocation: { modelInvocable: true, userInvocable: true },
    provider: 'kimi-cu',
    source: 'custom',
    path: fileURLToPath(fallbackUrl),
    rank: 300,
    locator: 'macos',
  };
  let content: Promise<string> | undefined;

  return {
    name: candidate.provider,
    list: async () => [candidate],
    get: async () => {
      content ??= readFile(fallbackUrl, 'utf8').then(async (text) => {
        const local = text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n+/, '');
        try {
          return adaptSkill(local, await loadOfficialSkill(signal));
        } catch (error) {
          content = undefined;
          if (!signal.aborted) warn(`KimiCU skill: ${String(error)}`);
          return local;
        }
      }).catch((error: unknown) => {
        content = undefined;
        throw error;
      });
      return { ...candidate, content: await content };
    },
  };
}
