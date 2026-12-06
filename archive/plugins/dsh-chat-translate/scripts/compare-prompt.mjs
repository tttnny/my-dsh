import * as fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { expandHomePath, resolveDshHome } from '@deepseek-ai/dsh-home-paths';
import { currentKernel } from '../../../../tools/lib/repo.mjs';
import { DEFAULT_PROMPT } from '../src/prompt.ts';
import { buildUserMessage } from '../src/server/adapters/openai.ts';
import { TRANSLATE_API_KEY_REF } from '../src/server/credentials.ts';
import { SAMPLING_TEMPERATURE, SAMPLING_TOP_P } from '../src/server/sampling.ts';
import {
  BAD_CHINESE,
  FOREIGN,
  GOOD_CHINESE,
  INJECTION,
  MARKDOWN,
  PARAGRAPH_KEEP,
} from './prompt-samples.mjs';

const ROUNDS = 5;
const SCRIPT = 'compare-prompt';
const TRANSLATION_PLUGIN = '@lynn123411/dsh-chat-translate';
const CREDENTIALS_PLUGIN = '@deepseek-ai/dsh-credentials-local';
const OPTIONS = {
  profile: { type: 'string' },
  'base-url': { type: 'string' },
  model: { type: 'string' },
  'api-key': { type: 'string' },
};

function readOptions(args) {
  try {
    return parseArgs({ args, options: OPTIONS }).values;
  } catch {
    throw new Error('参数无效。可用参数为 --profile、--base-url、--model 和 --api-key，每项都需带值。');
  }
}

function paragraphCount(text) {
  return text.split(/\n\s*\n/).filter((part) => part.trim() !== '').length;
}

function changeRatio(original, translated) {
  const a = [...original];
  const b = [...translated];
  const dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = 0; i <= a.length; i++) dp[i][0] = i;
  for (let j = 0; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
  }
  return b.length === 0 ? 1 : dp[a.length][b.length] / Math.max(a.length, b.length);
}

async function loadDshModules(env) {
  const installDir = env.DSH_INSTALL_DIR || path.join(currentKernel().dir, 'node_modules', '@deepseek-ai', 'dsh');
  const installAnchor = path.join(installDir, 'package.json');
  const require = createRequire(installAnchor);
  const appBoot = await import(pathToFileURL(require.resolve('@deepseek-ai/dsh-app-boot')));
  const credentials = await import(pathToFileURL(require.resolve(CREDENTIALS_PLUGIN)));
  return { installAnchor, appBoot, credentials };
}

function readProfileRows(profileName, profileDir, home, { installAnchor, appBoot }) {
  try {
    const profile = appBoot.loadProfileDirectory(SCRIPT, profileDir, installAnchor);
    const homePatch = appBoot.loadOptionalPatches(SCRIPT, path.join(home, 'cordis.patch.yml')) ?? [];
    return appBoot.composeEntries([...profile.layers.map(layer => layer.patches), profile.patches, homePatch]);
  } catch {
    throw new Error(`无法读取并组合 profile ${profileName} 的配置。请检查 profile 和 Harness 家目录中的 cordis.patch.yml。`);
  }
}

function readRowConfig(rows, plugin, profileName) {
  const matches = rows.filter(row => row.name === plugin && !row.disabled);
  if (matches.length !== 1) throw new Error(`profile ${profileName} 需要恰好一条已启用的 ${plugin} 配置`);
  const config = matches[0].config ?? {};
  if (typeof config !== 'object' || Array.isArray(config) || '__jsExpr' in config) {
    throw new Error(`profile ${profileName} 中 ${plugin} 的配置无法静态读取`);
  }
  return config;
}

const setting = value => typeof value === 'string' ? value.trim() : '';

async function readApiKey(config, home, credentials) {
  for (const field of ['path', 'dshHome']) {
    const value = config[field];
    if (value === undefined) continue;
    const expanded = field === 'dshHome' && typeof value === 'string' ? expandHomePath(value) : value;
    if (typeof expanded !== 'string' || !path.isAbsolute(expanded)) {
      throw new Error(`凭据配置 ${field} 必须是可确定的绝对路径。也可用 --api-key 指定。`);
    }
  }
  const { filename } = credentials.resolveSpec({ path: config.path, dshHome: config.dshHome ?? home });
  try {
    const text = await fs.readFile(filename, 'utf8');
    return credentials.parseCredentialsDocument(text, filename).refs.get(TRANSLATE_API_KEY_REF);
  } catch {
    throw new Error(`无法读取凭据文件 ${filename}。检查文件格式，或用 --api-key 指定。`);
  }
}

export async function resolveChannel(options, env = process.env, loadModules = loadDshModules) {
  const overrides = { baseUrl: setting(options['base-url']), model: setting(options.model), apiKey: setting(options['api-key']) };
  let channel = overrides;
  if (!Object.values(overrides).every(Boolean)) {
    const profileName = setting(options.profile ?? env.DSH_PROFILE);
    if (!profileName) throw new Error('无法确定 profile。用 --profile 指定，或同时传入 --base-url、--model、--api-key。');
    if (['.', '..', 'node_modules'].includes(profileName) || /[/\\]/.test(profileName)) {
      throw new Error('profile 名称无效。请用 --profile 指定名称。');
    }
    const home = resolveDshHome(undefined, env);
    const profileDir = path.join(home, 'profiles', profileName);
    if (options.profile === undefined && env.DSH_PROFILE_DIR && path.resolve(env.DSH_PROFILE_DIR) !== profileDir) {
      throw new Error(`当前 profile ${profileName} 与 DSH_PROFILE_DIR 或 DSH_HOME 不匹配。请用 --profile 重新指定。`);
    }
    try {
      await fs.access(path.join(profileDir, 'package.json'));
    } catch {
      throw new Error(`无法读取 profile ${profileName} 的清单 ${path.join(profileDir, 'package.json')}。`);
    }
    const modules = await loadModules(env);
    const rows = readProfileRows(profileName, profileDir, home, modules);
    const config = readRowConfig(rows, TRANSLATION_PLUGIN, profileName);
    const baseUrl = overrides.baseUrl || setting(config.baseUrl);
    const model = overrides.model || setting(config.model);
    if (!baseUrl || !model) {
      throw new Error(`profile ${profileName} 缺少可确定的 Base URL 或模型。请检查配置，或用 --base-url 和 --model 指定。`);
    }
    const apiKey = overrides.apiKey || setting(await readApiKey(
      readRowConfig(rows, CREDENTIALS_PLUGIN, profileName), home, modules.credentials
    ));
    if (!apiKey) throw new Error(`profile ${profileName} 的凭据没有 ${TRANSLATE_API_KEY_REF}。也可用 --api-key 指定。`);
    channel = { baseUrl, model, apiKey };
  }
  const url = URL.parse(channel.baseUrl);
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('Base URL 无效。请输入 HTTP 或 HTTPS API 地址。');
  }
  return channel;
}

async function translate(fetchImpl, { baseUrl, apiKey, model, text }) {
  const response = await fetchImpl(`${baseUrl.replace(/\/+$/, '')}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model,
      temperature: SAMPLING_TEMPERATURE,
      top_p: SAMPLING_TOP_P,
      max_tokens: 900,
      messages: [{ role: 'user', content: buildUserMessage('plain', text, DEFAULT_PROMPT) }],
    }),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${(await response.text()).slice(0, 200)}`);
  const data = await response.json();
  return String(data?.choices?.[0]?.message?.content ?? '').trim();
}

async function compareSamples(call, log) {
  const ratios = [];
  let identical = 0;
  for (let round = 0; round < ROUNDS; round++) {
    for (const sample of GOOD_CHINESE) {
      const ratio = changeRatio(sample, await call(sample));
      ratios.push(ratio);
      if (ratio === 0) identical += 1;
    }
  }
  ratios.sort((a, b) => a - b);
  const average = ratios.reduce((sum, value) => sum + value, 0) / ratios.length;
  const median = ratios[Math.floor(ratios.length / 2)];
  const p90 = ratios[Math.floor(ratios.length * 0.9)];

  const badTouched = [];
  for (const sample of BAD_CHINESE) {
    let touched = 0;
    for (let round = 0; round < 3; round++) {
      if (changeRatio(sample, await call(sample)) > 0.05) touched += 1;
    }
    badTouched.push(touched);
  }

  const previews = {};
  for (const sample of [...FOREIGN, ...MARKDOWN, ...INJECTION]) {
    previews[sample.slice(0, 30)] = await call(sample);
  }

  const badPreviews = [];
  for (const sample of BAD_CHINESE) {
    badPreviews.push({ original: sample, result: await call(sample) });
  }

  const paragraphLoss = [];
  for (const sample of PARAGRAPH_KEEP) {
    let lost = 0;
    for (let round = 0; round < ROUNDS; round++) {
      if (paragraphCount(await call(sample)) < paragraphCount(sample)) lost += 1;
    }
    paragraphLoss.push(lost);
  }

  log(`已通顺中文：${GOOD_CHINESE.length} 条 × ${ROUNDS} 轮`);
  log(`  平均改动率 ${(average * 100).toFixed(1)}%   中位数 ${(median * 100).toFixed(1)}%   p90 ${(p90 * 100).toFixed(1)}%`);
  log(`  完全一致 ${identical}/${ratios.length}（${((identical / ratios.length) * 100).toFixed(0)}%）`);
  log(`病句被改动：${badTouched.map((n) => `${n}/3`).join('、')}`);
  log(`成段保真：${paragraphLoss.map((n) => `${n}/${ROUNDS} 丢段`).join('、')}`);
  log('');
  for (const { original, result } of badPreviews) {
    log(`— 病句原文：${original}`);
    log(`  译文：${result}`);
  }
  log('');
  for (const [key, value] of Object.entries(previews)) {
    log(`— ${key}…`);
    log(`  ${value.replace(/\n/g, '\n  ')}`);
  }

  const pass =
    average <= 0.1 && badTouched.every((n) => n > 0) && paragraphLoss.every((n) => n === 0);
  log('');
  log(
    pass
      ? '判据通过：平均改动率 ≤ 10%，两条病句都被动过，中文段落一段不丢。'
      : '判据未通过。'
  );
  return pass;
}

export async function runComparison({ args = process.argv.slice(2), env = process.env, loadModules, fetchImpl = fetch, log = console.log } = {}) {
  const channel = await resolveChannel(readOptions(args), env, loadModules);
  return compareSamples((text) => translate(fetchImpl, { ...channel, text }), log);
}

if (import.meta.main) {
  try {
    process.exitCode = await runComparison() ? 0 : 1;
  } catch (error) {
    console.error(`${SCRIPT}: ${error.message}`);
    process.exitCode = 1;
  }
}
