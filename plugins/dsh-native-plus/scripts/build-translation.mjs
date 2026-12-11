import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { build } from 'esbuild';

const require = createRequire(import.meta.url);
const translator = '@deepseek-ai/dsh-experimental-translator';
const controller = '@deepseek-ai/dsh-experimental-client-ui-cot-translation';
const provider = 'openai-chat';
const hostEntry = 'native-plus-cot-translation';
const output = 'lib/cot-translation';
const bundlePackage = '@lynn123411/dsh-native-plus';
const remoteNamespace = 'nativePlusCotTranslation';
const translatorService = 'nativePlusTranslator';
const translationGate = 'nativePlusTranslation';
const root = (name) => dirname(require.resolve(`${name}/package.json`));
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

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
  source = replace(source, "  'sessionId': z.string()", "  'configRevision': z.string().optional(),\n  'sessionId': z.string()", 2);
  source = replace(source, '"sessionId":{"type":"string"', '"configRevision":{"type":"string"},"sessionId":{"type":"string"', 2);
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
    'FiberState.ACTIVE', '2 /* Cordis 4.2.0-alpha.4 FiberState.ACTIVE */', 2,
  )],
  [join(root(controller), 'src/preferences.ts'), (source) => replace(source, "'deepseek-official',", `'deepseek-official', '${provider}',`)],
  [join(root(controller), 'src/client/locales.ts'), (source) => {
    source = replace(source, "export const NS = 'cotTranslation'", `export const NS = '${remoteNamespace}'`);
    source = replace(source, "  provider: 'Translation service'", "  keyStored: 'Saved', keyEmpty: 'No saved key', keyUnknown: 'Optional', keyRemoving: 'Removal pending', keyPending: 'Unsaved', keyRemove: 'Remove saved key', keyUndo: 'Undo removal', keyHint: 'Saved for this API Base URL only. Leave blank to keep the key. A matching environment key is used if no key is saved.', followOfficial: 'Use DSH setting', openAIRequired: 'Enter an HTTP(S) API base URL and a model ID.', openAIKeyHint: 'A Host API key can only be used with its configured API base URL.',\n  provider: 'Translation service'");
    return replace(source, "  provider: '翻译服务'", "  keyStored: '已保存', keyEmpty: '未保存', keyUnknown: '选填', keyRemoving: '待移除', keyPending: '待保存', keyRemove: '移除已保存的密钥', keyUndo: '撤销移除', keyHint: '密钥只用于当前 API 地址，留空保留已保存的密钥。未保存时沿用匹配该地址的环境变量。', followOfficial: '沿用 DSH 设置', openAIRequired: '请填写 HTTP(S) API 基础地址和模型 ID。', openAIKeyHint: '宿主 API Key 只用于与它绑定的 API 基础地址。',\n  provider: '翻译服务'");
  }],
  [join(root(controller), 'src/index.ts'), (source) => {
    source = replace(source, "'cotTranslation'", `'${remoteNamespace}'`, 2);
    source = replace(source, "import { TranslationError } from '@deepseek-ai/dsh-experimental-translator'", "import { openAITranslationConfig, openAITranslationRecipe } from 'native-plus:openai'\nimport { openAIEndpoint, OPENAI_BASE_URL_PATTERN } from 'native-plus:endpoint'");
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
    source = replace(source, 'async translate(request: TranslationRequest, signal:', 'async translate(request: TranslationRequest & { configRevision?: string }, signal:');
    source = replace(source, '    try {\n      const spec = this.resolveSelected(request)', `    try {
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
    return optionalService(source, 'CotTranslationController', settings);
  }],
  [join(root(controller), 'src/client/preferences-form.ts'), (source) => {
    source = `import { openAIEndpoint } from 'native-plus:endpoint'\nimport { TranslationKey } from 'native-plus:key'\n${source}`;
    source = replace(source, 'constructor(scope: SettingsFormScope<CotTranslationPreferences>) {', `constructor(scope, credentials) {
    this.key = new TranslationKey(credentials, () => scope.getSnapshot().value?.openAIBaseUrl ?? '')`);
    source = replace(source, '...this.form.actions()', '...this.key.actions(this.form)');
    source = replace(source, "    }])", `    }, {
      ...settingsTextField('openAIBaseUrl'),
      parse: text => !text.trim() ? { kind: 'clear' } : openAIEndpoint(text) ? { kind: 'set', value: text.trim() } : undefined,
    }, settingsTextField('openAIModel')], this.key.specs())`);
    return replace(source, "targetLanguage: this.form.field('targetLanguage')", `targetLanguage: this.form.field('targetLanguage'),
      openAIBaseUrl: this.form.field('openAIBaseUrl'), openAIModel: this.form.field('openAIModel'),
      openAIKey: this.form.field('openAIKey'), removeOpenAIKey: this.form.field('removeOpenAIKey')`);
  }],
  [join(root(controller), 'src/client/mount.ts'), (source) => replace(
    `import { translationScope } from 'native-plus:scope'\n${source}`,
    "ctx.configForms.get<CotTranslationPreferences>('cot-translation')",
    `translationScope(ctx.configForms.get('${hostEntry}'), ctx.configForms.get('cot-translation'))`,
  )
    .replace("['remote', 'slots'", "['remote', 'remote.credentials', 'slots'")
    .replace('new TranslationPreferencesForm(scope)', 'new TranslationPreferencesForm(scope, ctx.remote.credentials)')
    .replace("name: 'conversation.chat.reasoning.body', locale:", "name: 'conversation.chat.reasoning.body', priority: -1, locale:")
    .replace("name: 'plugins.bundle.config', key:", "name: 'plugins.bundle.config', priority: -1, key:")
    .replaceAll('remote.cotTranslation', `remote.${remoteNamespace}`)
    .replace('|| request.text.length > translationLimit', '|| request.configRevision !== accepted.configRevision\n        || request.text.length > translationLimit')],
  [join(root(controller), 'src/client/TranslationBody.tsx'), (source) => {
    source = replace(source, 'preferences.provider, targetLanguage, maxTextChars, translate]',
      'preferences.provider, preferences.configRevision, targetLanguage, maxTextChars, translate]', 2);
    return replace(source, 'maxTextChars, translate, setState)', `maxTextChars,
      (request, signal) => translate({ ...request, configRevision: preferences.configRevision }, signal), setState)`);
  }],
  [join(root(controller), 'src/client/TranslationSettings.tsx'), (source) => {
    source = `import { TranslationKeyField } from 'native-plus:key-field'\n${source}`;
    source = replace(source, "    default: return provider", `    case '${provider}': return 'OpenAI Chat'\n    default: return provider`);
    source = replace(source, "  const missingProvider = state.provider.text !== ''", `  const openAI = state.provider.text === '${provider}'
  const missingOpenAIFields = openAI && (!state.openAIBaseUrl.text.trim() || !state.openAIModel.text.trim())
  const missingProvider = state.provider.text !== '' && !openAI`);
    source = replace(source, 'state={state} onSave={props.save}', 'state={{ ...state, invalid: state.invalid || missingOpenAIFields }} onSave={props.save}');
    source = replace(source, '{availableProviders.map(provider =>', `<option value="">{t('followOfficial')}</option>
        {[...availableProviders.filter(provider => provider !== '${provider}'), '${provider}'].map(provider =>`);
    source = replace(source, "<p className={css.notice}>{t(paid ? 'paidNotice' : 'anonymousNotice')}</p>",
      `{state.provider.text !== '${provider}' && <p className={css.notice}>{t(paid ? 'paidNotice' : 'anonymousNotice')}</p>}`);
    return replace(source, '    <SettingsValueField id={languageId}', `    {state.provider.text === '${provider}' && <>
      <SettingsValueField id={providerId + '-base-url'} label="API Base URL" {...state.openAIBaseUrl}
        overriddenLabel={t('overridden')} resetLabel={t('reset')} invalidLabel={t('openAIRequired')}
        disabled={disabled} onEdit={value => edit('openAIBaseUrl', value)} onReset={() => resetField('openAIBaseUrl')} />
      <SettingsValueField id={providerId + '-model'} label="Model ID" {...state.openAIModel}
        overriddenLabel={t('overridden')} resetLabel={t('reset')} invalidLabel={t('invalidProvider')}
        disabled={disabled} onEdit={value => edit('openAIModel', value)} onReset={() => resetField('openAIModel')} />
      <TranslationKeyField id={providerId + '-key'} base={state.openAIBaseUrl.text} text={state.openAIKey.text}
        removing={!!state.removeOpenAIKey.text} disabled={disabled} saving={state.saving}
        describe={props.describeKey} edit={edit} t={t} />
      {missingOpenAIFields && <p role="status" className={css.notice}>{t('openAIRequired')}</p>}
      {!missingOpenAIFields && !state.dirty && !availableProviders.includes('${provider}') &&
        <p role="status" className={css.notice}>{t('openAIKeyHint')}</p>}
    </>}
    <SettingsValueField id={languageId}`);
  }],
  [require.resolve(`${controller}/remote`), patchRemote],
  [require.resolve(`${controller}/typert`), patchRemote],
]);

const compatibility = {
  name: 'dsh-translation-compatibility',
  setup(builder) {
    builder.onResolve({ filter: /^native-plus:scope$/ }, () => ({ path: require.resolve('../src/client/translation-scope.ts') }));
    builder.onResolve({ filter: /^native-plus:key$/ }, () => ({ path: require.resolve('../src/client/translation-key.ts') }));
    builder.onResolve({ filter: /^native-plus:key-field$/ }, () => ({ path: require.resolve('../src/client/translation-key-field.tsx') }));
    builder.onResolve({ filter: /^native-plus:openai$/ }, () => ({ path: require.resolve('../src/openai-translation.ts') }));
    builder.onResolve({ filter: /^native-plus:endpoint$/ }, () => ({ path: require.resolve('../src/openai-endpoint.ts') }));
    builder.onLoad({ filter: /\.[jt]sx?$/ }, (args) => {
      const patch = patches.get(args.path);
      if (patch) return { contents: patch(readFileSync(args.path, 'utf8')), loader: args.path.split('.').pop() };
    });
  },
};

export async function buildTranslation() {
  const translateDir = 'lib/translator';
  const hostOptions = {
    bundle: true, format: 'esm', platform: 'node', target: 'node22', plugins: [compatibility],
    external: ['@deepseek-ai/*', 'zod'],
  };
  await build({ ...hostOptions, entryPoints: [join(root(translator), 'src/index.ts')], outfile: `${translateDir}/index.js` });
  await build({ ...hostOptions, entryPoints: [join(root(controller), 'src/index.ts')], outfile: `${output}/index.js` });
  await build({ ...hostOptions, entryPoints: [require.resolve(`${controller}/typert`)], outfile: 'lib/translation-typert.js' });
  const browser = await build({
    stdin: {
      contents: `import { apply as mount, inject } from './index.ts';
        export { inject };
        export async function apply(ctx) {
          const dispose = await mount(ctx);
          const style = document.createElement('style');
          style.dataset.plugin = '${bundlePackage}';
          style.dataset.pluginCss = '${bundlePackage}/translation.css';
          style.textContent = __TRANSLATION_CSS__;
          document.head.append(style);
          return async () => { style.remove(); await dispose(); };
        }`,
      resolveDir: join(root(controller), 'src/client'),
    },
    bundle: true, format: 'esm', platform: 'browser', target: 'es2022', jsx: 'automatic',
    external: ['react', 'react/jsx-runtime', '@deepseek-ai/dsh-client-store', '@deepseek-ai/dsh-client-ui-primitives/client', 'zod'],
    outfile: `${output}/client.js`, plugins: [compatibility], write: false,
  });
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
