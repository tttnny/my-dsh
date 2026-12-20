import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { build } from 'esbuild';

const require = createRequire(import.meta.url);
const translator = '@deepseek-ai/dsh-experimental-translator';
const controller = '@deepseek-ai/dsh-experimental-client-ui-cot-translation';
const provider = 'openai-chat';
const hostEntry = 'native-plus-cot-translation';
const output = 'lib/cot-translation';
const bundlePackage = '@lynn123411/dsh-cot-translation';
const remoteNamespace = 'nativePlusCotTranslation';
const translatorService = 'nativePlusTranslator';
const translationGate = 'nativePlusTranslation';
const root = (name) => dirname(require.resolve(`${name}/package.json`));
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

export const PINNED_UPSTREAM_VERSION = '0.3.0-rc.4';

export const UPSTREAM_SOURCE_HASHES = {
  '@deepseek-ai/dsh-experimental-client-ui-cot-translation/lib/typert.host.js': '93af90604d06043cc3ca6f9c411dd402a5d477b8db496712905e93540bca59f6',
  '@deepseek-ai/dsh-experimental-client-ui-cot-translation/lib/typert.remote-client.js': 'd1e919b88d0d62f2aad4bfae7684d10c0384e7f3589a390e7fc18a523c304387',
  '@deepseek-ai/dsh-experimental-client-ui-cot-translation/src/client/Translation.module.css': 'f14c9e930223868be340e44d31bc6140a772efba0bc986b701e70dd00d7ad412',
  '@deepseek-ai/dsh-experimental-client-ui-cot-translation/src/client/TranslationBody.tsx': '8cbb0dec09859a88a6318597d3b28a2541b6359e954325d245d7af612ab6d550',
  '@deepseek-ai/dsh-experimental-client-ui-cot-translation/src/client/TranslationSettings.tsx': 'bb84f4b0901a24ab0f39c203cece9fecd7708894ac013435f407560d60a3dd53',
  '@deepseek-ai/dsh-experimental-client-ui-cot-translation/src/client/index.ts': '78ae896a3f75061b40f280da25baa3a57ec5d6c6c32d0f26534d3cf500fb1732',
  '@deepseek-ai/dsh-experimental-client-ui-cot-translation/src/client/locales.ts': '372868854e61a9ff0ce342450eef9d2f6b3f9b785655fd9817f868d57b0c1933',
  '@deepseek-ai/dsh-experimental-client-ui-cot-translation/src/client/mount.ts': 'e2db0fb8e3aac85e00ba509be763f89d9cc30ab4ec1f0209c4390c17d3ad9428',
  '@deepseek-ai/dsh-experimental-client-ui-cot-translation/src/client/preferences-form.ts': 'd4e3cc93c213423c905e1f51b7a378a770d09e0892cf91ebf3a2d2feabfa147c',
  '@deepseek-ai/dsh-experimental-client-ui-cot-translation/src/client/translation.ts': '8cec529394bd29f7306d0679abb8b405e3780b6c6a00f81e3b23393028d319c1',
  '@deepseek-ai/dsh-experimental-client-ui-cot-translation/src/index.ts': '4bb291d8d1c8b72a2c5080f7f3114ccc660594d0252fa59f43df6815a24ad585',
  '@deepseek-ai/dsh-experimental-client-ui-cot-translation/src/preferences.ts': '5422dc2f9dbada4c87f7c4d3d7ea4de36754bd009b34ca0fa88f34f108586145',
  '@deepseek-ai/dsh-experimental-client-ui-cot-translation/src/types.ts': 'cd8f123d96a40564c705352b090e287ecec10e6bfd40e44d707a960173c12d15',
  '@deepseek-ai/dsh-experimental-translator/src/deepseek.ts': '86b2a51cd31c60392be6c312c46ffbef32f364073f30403e4c0ef8943afa76ed',
  '@deepseek-ai/dsh-experimental-translator/src/error.ts': '8b0d131bd375f9a57a0eb26ea5c22874ab068682809d04a945697e1dba4269b8',
  '@deepseek-ai/dsh-experimental-translator/src/index.ts': '195be853258f1a20f2b6cdfdb8bd9915cf4c8256b725fcda9125fb20b0b1a291',
  '@deepseek-ai/dsh-experimental-translator/src/provider.ts': '0d71278dfedf9c33d8e04cc0cd56f303e506790cbb8d9bf6dab9a27989d3c05f',
  '@deepseek-ai/dsh-experimental-translator/src/storage.ts': 'e734e58ebdc7d7a8673ad98336071c2069e9b33964fc71c090f23e43e836d9c1',
  '@deepseek-ai/dsh-experimental-translator/src/types.ts': '3fb41bf69bb00d443c8821a0f6474423aaf0080280b995659fe167104e940dd5',
};

const hostManifest = (name) => `${JSON.stringify({
  name,
  version,
  type: 'module',
  main: './index.js',
}, null, 2)}\n`;

function replace(source, before, after, count = 1) {
  if (source.split(before).length !== count + 1) throw new Error(`Official translation source changed: ${before}`);
  return source.replaceAll(before, after);
}

const addProvider = (source) => replace(source, "'deepseek-official'] as const", `'deepseek-official', '${provider}'] as const`);

function optionalService(source, service, settings = '') {
  return replace(source, `export default class ${service} `, `class ${service} `) + `
export default {
  Config: ${service}.Config,
  apply(ctx, config) {
    ${settings}
    ctx.inject(${service}.inject, child => { new ${service}(child, config) })
  },
}`;
}

const patchTranslator = (source) => {
  source = addProvider(source);
  source = replace(source, "super(ctx, 'translator')", `super(ctx, '${translatorService}')`);
  source = replace(source, '  static Config =', `  static inject = ['${translationGate}']
  static Config =`);
  source = replace(source, '  private readonly lifetime =', `  private readonly featureSignal: AbortSignal
  private readonly lifetime =`);
  source = replace(source, '    this.storage =', `    this.featureSignal = ctx.${translationGate}
    this.storage =`);
  source = replace(source, 'const signal = caller === undefined ? this.lifetime.signal : AbortSignal.any([caller, this.lifetime.signal])', `const signals = [this.lifetime.signal, this.featureSignal]
    if (caller !== undefined) signals.push(caller)
    const signal = AbortSignal.any(signals)`);
  source = replace(source, "import { TranslationStorage }", "import { openAITranslationConfig, openAITranslationRecipe, translateOpenAI } from 'native-plus:openai'\nimport { TranslationStorage }");
  source = replace(source, "const task = Promise.resolve().then(() => availablePaidProviders(this.ctx, this.config, combined, (work) => { this.track(work) }))", `const task = Promise.resolve().then(async () => {
      const providers = await availablePaidProviders(this.ctx, this.config, combined, (work) => { this.track(work) })
      return await openAITranslationConfig({}, this.ctx.get('credentials')) ? [...providers, '${provider}'] : providers
    })`);
  source = replace(source, "case 'google':", `case '${provider}':\n      case 'google':`, 3);
  source = replace(source, 'async translate(spec: TranslationSpec, signal?: AbortSignal)', 'async translate(spec: TranslationSpec, signal?: AbortSignal, openAISettings?: { baseUrl: string; model: string })');
  source = replace(source, '    const identity: TranslationIdentity', `    const openAI = spec.provider === '${provider}' ? await openAITranslationConfig(openAISettings, this.ctx.get('credentials')) : undefined
    const dispatch = () => spec.provider === '${provider}'
      ? translateOpenAI(spec, openAI, combined, this.config.deepseekTimeoutMs, this.config.maxResponseBytes)
      : translateText(spec, this.config, combined)
    const identity: TranslationIdentity`);
  source = replace(source, "recipe: spec.provider === 'google'", `recipe: spec.provider === '${provider}' ? openAITranslationRecipe(openAI) : spec.provider === 'google'`);
  source = replace(source, 'const text = await translateText(spec, this.config, combined)', 'const text = await dispatch()');
  return replace(source, '? translateText(spec, this.config, combined) : inSession', '? dispatch() : inSession');
};

const patchRemote = (source) => {
  source = replace(source, 'z.literal("deepseek-official")', `z.literal("deepseek-official"), z.literal("${provider}")`, 4);
  source = replace(source, '"deepseek-official"]', `"deepseek-official","${provider}"]`, 4);
  source = replace(source, "  'preferences': z.object({", "  'preferences': z.object({\n  'configRevision': z.string().optional(),");
  source = replace(source, '"preferences":{"type":"object","properties":{', '"preferences":{"type":"object","properties":{"configRevision":{"type":"string"},');
  source = replace(source, "  'sessionId': z.string()", "  'probe': z.boolean().optional(),\n  'configRevision': z.string().optional(),\n  'sessionId': z.string()", 2);
  source = replace(source, '"sessionId":{"type":"string"', '"probe":{"type":"boolean"},"configRevision":{"type":"string"},"sessionId":{"type":"string"', 2);
  return source.replaceAll(controller, bundlePackage).replaceAll('cotTranslation', remoteNamespace);
};

const patches = new Map([
  [join(root(translator), 'src/index.ts'), source => optionalService(patchTranslator(source), 'Translator')],
  [join(root(translator), 'src/storage.ts'), (source) => {
    source = replace(source, "import { appendPluginRecord, pluginRecordOf } from '@deepseek-ai/dsh-session-store'", `import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { appendPluginRecord, pluginRecordOf, SessionStore } from '@deepseek-ai/dsh-session-store'

async function sessionWriter(ctx: Context, sessions: unknown): Promise<typeof appendPluginRecord> {
  if (sessions instanceof SessionStore) return appendPluginRecord
  const entry = ctx.get('pluginPackages')?.resolution?.entries.find(entry =>
    entry.scope === 'installation' && entry.name === '@deepseek-ai/dsh-session-store')
  if (entry !== undefined) {
    const resolve = createRequire(join(entry.packageDir, 'package.json')).resolve
    const hostStore = await import(pathToFileURL(resolve(entry.name)).href)
    if (sessions instanceof hostStore.SessionStore) return hostStore.appendPluginRecord
  }
  throw invalid()
}`);
    source = replace(source, '        const live = (): void => {', `        const writePluginRecord = await sessionWriter(this.ctx, sessions)
        const live = (): void => {`);
    return replace(source, 'const seq = appendPluginRecord(session, type, snapshot)', 'const seq = writePluginRecord(session, type, snapshot)');
  }],
  [join(root(translator), 'src/deepseek.ts'), (source) => replace(
    replace(source, 'import { FiberState, type Context, type Fiber }', 'import type { Context, Fiber }'),
    'FiberState.ACTIVE', '2', 2,
  )],
  [join(root(controller), 'src/preferences.ts'), (source) => replace(source, "'deepseek-official',", `'deepseek-official', '${provider}',`)],
  [join(root(controller), 'src/client/locales.ts'), (source) => {
    source = replace(source, "export const NS = 'cotTranslation'", `export const NS = '${remoteNamespace}'`);
    source = replace(source, "  provider: 'Translation service'", "  keyStored: 'Saved', keyEmpty: 'No saved key', keyUnknown: 'Optional', keyRemoving: 'Removal pending', keyPending: 'Unsaved', keyRemove: 'Remove saved key', keyUndo: 'Undo removal', keyHint: 'Saved for this API Base URL only. Leave blank to keep the key. A matching environment key is used if no key is saved.', openAIRequired: 'Enter an HTTP or HTTPS API base URL and a model ID.', openAIKeyHint: 'A Host API key can only be used with its configured API base URL.',\n  provider: 'Translation service'");
    return replace(source, "  provider: '翻译服务'", "  keyStored: '已保存', keyEmpty: '未保存', keyUnknown: '选填', keyRemoving: '待移除', keyPending: '待保存', keyRemove: '移除密钥', keyUndo: '撤销移除', keyHint: '密钥绑定当前地址。留空保留原密钥，未保存时使用匹配的环境变量。', openAIRequired: '请填写 HTTP 或 HTTPS API 基础地址和模型 ID。', openAIKeyHint: '宿主 API Key 只用于与它绑定的 API 基础地址。',\n  provider: '翻译服务'");
  }],
  [join(root(controller), 'src/index.ts'), (source) => {
    source = replace(source, "'cotTranslation'", `'${remoteNamespace}'`, 2);
    source = replace(source, "import { TranslationError } from '@deepseek-ai/dsh-experimental-translator'", "import { openAITranslationConfig, openAITranslationRecipe, translationFailureOf } from 'native-plus:openai'\nimport { openAIEndpoint, OPENAI_BASE_URL_PATTERN } from 'native-plus:endpoint'");
    source = replace(source, "'translator', 'typert'", `'translator', 'cotTranslation', '${translatorService}', '${translationGate}', 'typert'`);
    source = replace(source, '  constructor(ctx: Context, private readonly config: Config) {', `  private readonly featureSignal: AbortSignal

  constructor(ctx: Context, private readonly config: Config) {`);
    const settings = "ctx.inject(['settings'], (child) => { child.effect(() => child.settings.configure({ auto: false }, ctx.fiber)) })";
    source = replace(source, settings, `this.featureSignal = ctx.${translationGate}`);
    source = replace(source, 'async limits(signal: AbortSignal): Promise<CotTranslationSnapshot> {', `async limits(signal: AbortSignal): Promise<CotTranslationSnapshot> {
    signal = AbortSignal.any([signal, this.featureSignal])`);
    source = replace(source, 'signal: AbortSignal): Promise<string> {', `signal: AbortSignal): Promise<string> {
    signal = AbortSignal.any([signal, this.featureSignal])`);
    source = replace(source, "z.union(PROVIDER_PREFERENCES).default('bing')", "z.union(['', ...PROVIDER_PREFERENCES]).default('')");
    source = replace(source, "    targetLanguage: z.string().pattern(LANGUAGE_PREFERENCE_PATTERN).default('auto').volatile(),", `    openAIBaseUrl: z.string().pattern(OPENAI_BASE_URL_PATTERN)
      .default(openAIEndpoint(process.env.NATIVE_PLUS_TRANSLATION_OPENAI_BASE_URL ?? '') ? process.env.NATIVE_PLUS_TRANSLATION_OPENAI_BASE_URL.trim() : '').volatile(),
    openAIModel: z.string().default(process.env.NATIVE_PLUS_TRANSLATION_OPENAI_MODEL ?? '').volatile(),`);
    source = replace(source, `    const availableProviders = await this.ctx.translator.availableProviders(signal)
    signal.throwIfAborted()
    return { maxTextChars: this.ctx.translator.maxTextChars,
      preferences: { provider: this.config.provider.get(), targetLanguage: this.config.targetLanguage.get() }, availableProviders }`, `    const official = await this.ctx.cotTranslation.limits(signal)
    signal.throwIfAborted()
    const provider = this.config.provider.get() || official.preferences.provider
    const targetLanguage = official.preferences.targetLanguage
    const openAI = await openAITranslationConfig(this.openAISettings(), this.ctx.get('credentials'))
    const useOpenAI = provider === '${provider}'
    return { maxTextChars: useOpenAI ? this.ctx.${translatorService}.maxTextChars : official.maxTextChars,
      preferences: { provider, targetLanguage, ...(useOpenAI ? { configRevision: openAITranslationRecipe(openAI) } : {}) },
      availableProviders: openAI ? [...official.availableProviders, '${provider}'] : official.availableProviders }`);
    source = replace(source, 'async translate(request: TranslationRequest, signal:', 'async translate(request: TranslationRequest & { probe?: boolean; configRevision?: string }, signal:');
    source = replace(source, '    try {\n      const spec = this.resolveSelected(request)', `    try {
      if (request.probe === true) {
        const translator = this.ctx.${translatorService}
        const sample = translator.resolve({ provider: '${provider}', text: 'Hello', targetLanguage: 'zh-CN' })
        await translator.translate(sample, signal, this.openAISettings())
        return 'ok'
      }
      const selected = await this.limits(signal)
      const spec = this.resolveSelected(request, selected.preferences)
      const openAISettings = this.openAISettings()
      if (spec.provider === '${provider}' && openAITranslationRecipe(await openAITranslationConfig(openAISettings, this.ctx.get('credentials'))) !== selected.preferences.configRevision) {
        throw new Error('Translation configuration changed')
      }
      const dispatch = (spec: TranslationSpec) => spec.provider === '${provider}'
        ? this.ctx.${translatorService}.translate(spec, signal, openAISettings)
        : this.ctx.translator.translate(spec, signal)`);
    source = replace(source, 'return await this.ctx.translator.translate(spec, signal)', 'return await dispatch(spec)');
    source = replace(source, "!(error instanceof TranslationError) || error.code !== 'TRANSLATION_SESSION_INACTIVE'", "(error as { code?: string } | null)?.code !== 'TRANSLATION_SESSION_INACTIVE'");
    source = replace(source, 'return await this.ctx.translator.translate(this.resolveSelected(spec), signal)', `const current = await this.limits(signal)
      if (current.preferences.configRevision !== selected.preferences.configRevision) throw new Error('Translation configuration changed')
      return await dispatch(this.resolveSelected(request, current.preferences))`);
    source = replace(source, 'private resolveSelected(request: TranslationRequest): TranslationSpec {\n    const accepted = this.config.provider.get()', `private openAISettings() {
    return { baseUrl: this.config.openAIBaseUrl.get(), model: this.config.openAIModel.get() }
  }

  private resolveSelected(request: TranslationRequest & { configRevision?: string }, preferences): TranslationSpec {
    const accepted = preferences.provider
    if (request.configRevision !== undefined && request.configRevision !== preferences.configRevision) throw new Error('Translation configuration changed')`);
    source = replace(source, 'const targetLanguage = this.config.targetLanguage.get()\n', 'const targetLanguage = preferences.targetLanguage\n');
    source = replace(source, 'return this.ctx.translator.resolve({ ...request, provider })', `return provider === '${provider}'
      ? this.ctx.${translatorService}.resolve({ ...request, provider }) : this.ctx.translator.resolve({ ...request, provider })`);
    source = replace(source, "      throw new RemoteError('cotTranslation/failed', 'Translation failed', {})", "      throw new RemoteError('cotTranslation/failed', 'Translation failed', (translationFailureOf(_error) ?? {}) as never)");
    return optionalService(source, 'CotTranslationController', settings);
  }],
  [join(root(controller), 'src/client/mount.ts'), (source) => {
    source = `import { translationScope } from 'native-plus:scope'\n${source}`;
    source = replace(source, "const scope = ctx.configForms.get<CotTranslationPreferences>('cot-translation')",
      `const local = ctx.configForms.get('${hostEntry}')
  const official = ctx.configForms.get('cot-translation')
  const scope = extension.enabled ? translationScope(local, official) : official`);
    source = replace(source, 'async function registerUi(ctx: Context, lifetime: AbortController)',
      'export async function registerUi(ctx: Context, lifetime: AbortController, extension)');
    source = replace(source, 'contribution: TypertRemoteContribution)', 'contribution: TypertRemoteContribution, extension)');
    source = replace(source, 'registerUi(child, lifetime)', 'registerUi(child, lifetime, extension.withRemote(child))');
    source = replace(source, 'ctx.remote.cotTranslation.limits(lifetime.signal)',
      `(extension.enabled ? ctx.remote.${remoteNamespace} : ctx.remote.cotTranslation).limits(lifetime.signal)`);
    source = replace(source, "  ctx.slots.inject('conversation.chat.reasoning.body'", "  if (extension.enabled) ctx.slots.inject('conversation.chat.reasoning.body'");
    source = replace(source, '...face.hooks, availableProviders }, refreshProviders:',
      '...face.hooks, availableProviders, configuration: extension.configuration }, extension, refreshProviders:');
    return source.replace("['remote', 'slots'", "['remote', 'remote.credentials', 'slots'")
    .replace("name: 'conversation.chat.reasoning.body', locale:", "name: 'conversation.chat.reasoning.body', priority: -1, locale:")
    .replace("name: 'plugins.bundle.config', key:", "name: 'plugins.bundle.config', priority: -1, key:")
    .replaceAll('remote.cotTranslation.translate', `remote.${remoteNamespace}.translate`)
    .replace("'remote.cotTranslation'", `'remote.${remoteNamespace}'`)
    .replace('|| request.text.length > translationLimit', '|| request.configRevision !== accepted.configRevision\n        || request.text.length > translationLimit');
  }],
  [join(root(controller), 'src/client/TranslationBody.tsx'), (source) => {
    source = replace(source, 'preferences.provider, targetLanguage, maxTextChars, translate]',
      'preferences.provider, preferences.configRevision, targetLanguage, maxTextChars, translate]', 2);
    return replace(source, 'maxTextChars, translate, setState)', `maxTextChars,
      (request, signal) => translate({ ...request, configRevision: preferences.configRevision }, signal), setState)`);
  }],
  [join(root(controller), 'src/client/TranslationSettings.tsx'), (source) => {
    source = replace(source, '    default: return provider', `    case '${provider}': return 'OpenAI Chat'\n    default: return provider`);
    source = replace(source, "  const missingProvider = state.provider.text !== ''",
      `  const missingProvider = state.provider.text !== '' && state.provider.text !== '${provider}'`);
    source = replace(source, '{availableProviders.map(provider =>',
      `{(props.extension.enabled ? [...availableProviders.filter(provider => provider !== '${provider}'), '${provider}'] : availableProviders).map(provider =>`);
    source = replace(source, '    <SettingsValueField id={languageId}',
      `    {props.extension.render(props.useConfiguration, state, props.extension.panel)}
    <SettingsValueField id={languageId}`);
    return replace(source, "<p className={css.notice}>{t(paid ? 'paidNotice' : 'anonymousNotice')}</p>",
      `{state.provider.text !== '${provider}' && <p className={css.notice}>{t(paid ? 'paidNotice' : 'anonymousNotice')}</p>}`);
  }],
  [require.resolve(`${controller}/remote`), patchRemote],
  [require.resolve(`${controller}/typert`), patchRemote],
]);

function sourceKey(file) {
  for (const [name, directory] of [[translator, root(translator)], [controller, root(controller)]]) {
    const path = relative(directory, file).split(sep).join('/');
    if (!path.startsWith('..')) return `${name}/${path}`;
  }
  throw new Error(`Official translation source is outside the pinned packages: ${file}`);
}

function upstreamSourceFiles() {
  const files = [];
  const visit = (directory) => {
    for (const entry of readdirSync(directory)) {
      const path = join(directory, entry);
      if (statSync(path).isDirectory()) visit(path);
      else if (/\.(ts|tsx|css)$/.test(entry) && !entry.endsWith('.d.ts')) files.push(path);
    }
  };
  for (const name of [translator, controller]) visit(join(root(name), 'src'));
  for (const name of ['lib/typert.remote-client.js', 'lib/typert.host.js']) files.push(join(root(controller), name));
  return files;
}

export function readUpstreamFingerprint() {
  const versions = {};
  for (const name of [translator, controller]) {
    versions[name] = JSON.parse(readFileSync(join(root(name), 'package.json'), 'utf8')).version;
  }
  const files = {};
  for (const file of upstreamSourceFiles()) files[sourceKey(file)] = readFileSync(file, 'utf8');
  return { versions, files };
}

export function verifyUpstream(
  { versions, files },
  expectedVersion = PINNED_UPSTREAM_VERSION,
  hashes = UPSTREAM_SOURCE_HASHES,
) {
  for (const name of [translator, controller]) {
    const installed = versions[name];
    if (installed !== expectedVersion) {
      throw new Error(`Official translation upstream version changed for ${name}: expected ${expectedVersion}, found ${installed}. Pin the compatible versions, review the upstream diff, update the compatibility build, then retry.`);
    }
  }
  for (const [key, content] of Object.entries(files)) {
    if (!Object.hasOwn(hashes, key)) {
      throw new Error(`Official translation source is not listed in UPSTREAM_SOURCE_HASHES: ${key}. Add the upstream file and its sha256 hash, then retry.`);
    }
    const digest = createHash('sha256').update(content).digest('hex');
    const expected = hashes[key];
    if (expected !== digest) {
      throw new Error(`Official translation source changed for ${key}: expected sha256 ${expected}, found ${digest}. Review the upstream diff, update the compatibility patches and UPSTREAM_SOURCE_HASHES, then retry.`);
    }
  }
  for (const key of Object.keys(hashes)) {
    if (!Object.hasOwn(files, key)) throw new Error(`Official translation source is missing from the compatibility patch set: ${key}`);
  }
}

export function verifyBundledInputs(metafiles, hashes = UPSTREAM_SOURCE_HASHES) {
  const keys = new Set();
  for (const metafile of metafiles) {
    for (const input of Object.keys(metafile.inputs)) {
      let key;
      try { key = sourceKey(resolve(input)); } catch { continue; }
      keys.add(key);
    }
  }
  for (const key of keys) {
    if (!Object.hasOwn(hashes, key)) {
      throw new Error(`Official translation source is not listed in UPSTREAM_SOURCE_HASHES: ${key}. Add the upstream file and its sha256 hash, then retry.`);
    }
  }
  return keys;
}

const compatibility = {
  name: 'dsh-translation-compatibility',
  setup(builder) {
    builder.onResolve({ filter: /^native-plus:scope$/ }, () => ({ path: require.resolve('../src/client/conversation/translation-scope.ts') }));
    builder.onResolve({ filter: /^native-plus:panel$/ }, () => ({ path: require.resolve('../src/client/conversation/translation-panel.tsx') }));
    builder.onResolve({ filter: /^native-plus:openai$/ }, () => ({ path: require.resolve('../src/openai-translation.ts') }));
    builder.onResolve({ filter: /^native-plus:endpoint$/ }, () => ({ path: require.resolve('../src/openai-endpoint.ts') }));
    builder.onLoad({ filter: /\.[jt]sx?$/ }, (args) => {
      const patch = patches.get(args.path);
      if (patch) return { contents: patch(readFileSync(args.path, 'utf8')), loader: args.path.split('.').pop() };
    });
  },
};

export async function buildTranslation() {
  verifyUpstream(readUpstreamFingerprint());
  const translateDir = 'lib/translator';
  const hostOptions = {
    bundle: true, format: 'esm', platform: 'node', target: 'node22', plugins: [compatibility],
    external: ['@deepseek-ai/*', 'zod'], metafile: true,
  };
  const metafiles = [];
  metafiles.push((await build({ ...hostOptions, entryPoints: [join(root(translator), 'src/index.ts')], outfile: `${translateDir}/index.js` })).metafile);
  metafiles.push((await build({ ...hostOptions, entryPoints: [join(root(controller), 'src/index.ts')], outfile: `${output}/index.js` })).metafile);
  metafiles.push((await build({ ...hostOptions, entryPoints: [require.resolve(`${controller}/typert`)], outfile: 'lib/translation-typert.js' })).metafile);
  const browser = await build({
    stdin: {
      contents: `import { mountTranslation, registerUi, inject } from './mount.ts';
        import remote from '${controller}/remote';
        import { NS } from './locales.ts';
        import { createTranslationPanel } from 'native-plus:panel';
        export { inject };
        export const officialInject = [...inject.filter(name => name !== 'remote.credentials'), 'remote.cotTranslation'];
        function createPanel(ctx) {
          const local = ctx.configForms.get('native-plus-cot-translation');
          return createTranslationPanel(local, ctx.remote.credentials, ctx.locale.bind(NS),
            signal => ctx.remote.nativePlusCotTranslation.translate({
              probe: true, text: 'Hello', provider: 'openai-chat', targetLanguage: 'zh-CN',
            }, signal));
        }
        export async function apply(ctx, extension) {
          function withRemote(child) {
            const panel = createPanel(child);
            child.effect(() => () => panel.dispose());
            return { ...extension, panel };
          }
          const dispose = extension.enabled
            ? await mountTranslation(ctx, remote, { ...extension, withRemote })
            : await registerUi(ctx, new AbortController(), extension);
          const style = document.createElement('style');
          style.dataset.plugin = '${bundlePackage}';
          style.dataset.pluginCss = '${bundlePackage}/translation.css';
          style.textContent = __TRANSLATION_CSS__;
          document.head.append(style);
          return async () => { style.remove(); await dispose?.(); };
        }`,
      resolveDir: join(root(controller), 'src/client'),
    },
    bundle: true, format: 'esm', platform: 'browser', target: 'es2022', jsx: 'automatic',
    external: ['react', 'react/jsx-runtime', '@deepseek-ai/dsh-client-store', '@deepseek-ai/dsh-client-ui-primitives/client', 'zod'],
    outfile: `${output}/client.js`, plugins: [compatibility], write: false, metafile: true,
  });
  metafiles.push(browser.metafile);
  verifyBundledInputs(metafiles);
  const css = browser.outputFiles.find((file) => file.path.endsWith('.css')).text;
  const client = browser.outputFiles.find((file) => file.path.endsWith('.js')).text;
  writeFileSync(`${output}/client.js`, replace(client, '__TRANSLATION_CSS__', JSON.stringify(css)));
  for (const [directory, upstream, host] of [
    [translateDir, translator, `${bundlePackage}-translator-host`],
    [output, controller, `${bundlePackage}-cot-translation-host`],
  ]) {
    mkdirSync(directory, { recursive: true });
    writeFileSync(`${directory}/LICENSE`, readFileSync(join(root(upstream), 'LICENSE')));
    writeFileSync(join(directory, 'package.json'), hostManifest(host));
  }
}