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
const root = (name) => dirname(require.resolve(`${name}/package.json`));

function replace(source, before, after, count = 1) {
  if (source.split(before).length !== count + 1) throw new Error(`Official translation source changed: ${before}`);
  return source.replaceAll(before, after);
}

const addProvider = (source) => replace(source, "'deepseek-official'] as const", `'deepseek-official', '${provider}'] as const`);
const patchTranslator = (source) => {
  source = addProvider(source);
  source = replace(source, "super(ctx, 'translator')", `super(ctx, '${translatorService}')`);
  source = replace(source, "import { TranslationStorage }", "import { openAITranslationConfig, openAITranslationRecipe, translateOpenAI } from 'native-plus:openai'\nimport { TranslationStorage }");
  source = replace(source, "const task = Promise.resolve().then(() => availablePaidProviders(this.ctx, this.config, combined, (work) => { this.track(work) }))", `const task = Promise.resolve().then(async () => {
      const providers = await availablePaidProviders(this.ctx, this.config, combined, (work) => { this.track(work) })
      return openAITranslationConfig() ? [...providers, '${provider}'] : providers
    })`);
  source = replace(source, "case 'google':", `case '${provider}':\n      case 'google':`, 3);
  source = replace(source, 'async translate(spec: TranslationSpec, signal?: AbortSignal)', 'async translate(spec: TranslationSpec, signal?: AbortSignal, openAISettings?: { baseUrl: string; model: string })');
  source = replace(source, '    const identity: TranslationIdentity', `    const openAI = openAITranslationConfig(openAISettings)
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
  return source.replaceAll(controller, bundlePackage).replaceAll('cotTranslation', remoteNamespace);
};

const patches = new Map([
  [join(root(translator), 'src/index.ts'), patchTranslator],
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
  [join(root(controller), 'src/client/locales.ts'), (source) => replace(source, "export const NS = 'cotTranslation'", `export const NS = '${remoteNamespace}'`)],
  [join(root(controller), 'src/index.ts'), (source) => {
    source = replace(source, "'cotTranslation'", `'${remoteNamespace}'`, 2);
    source = replace(source, "'translator'", `'${translatorService}'`);
    source = replace(source, 'this.ctx.translator', `this.ctx.${translatorService}`, 5);
    source = replace(source, '    targetLanguage: z.string()', `    openAIBaseUrl: z.string().default(process.env.NATIVE_PLUS_TRANSLATION_OPENAI_BASE_URL ?? '').volatile(),
    openAIModel: z.string().default(process.env.NATIVE_PLUS_TRANSLATION_OPENAI_MODEL ?? '').volatile(),
    targetLanguage: z.string()`);
    source = replace(source, '    signal.throwIfAborted()\n    try {\n      const spec', `    signal.throwIfAborted()
    const openAISettings = { baseUrl: this.config.openAIBaseUrl.get(), model: this.config.openAIModel.get() }
    try {
      const spec`);
    source = replace(source, 'translate(spec, signal)', 'translate(spec, signal, openAISettings)');
    return replace(source, 'translate(this.resolveSelected(spec), signal)', 'translate(this.resolveSelected(spec), signal, openAISettings)');
  }],
  [join(root(controller), 'src/client/preferences-form.ts'), (source) => {
    source = replace(source, "    }])", `    }, settingsTextField('openAIBaseUrl'), settingsTextField('openAIModel')])`);
    return replace(source, "targetLanguage: this.form.field('targetLanguage')", `targetLanguage: this.form.field('targetLanguage'),
      openAIBaseUrl: this.form.field('openAIBaseUrl'), openAIModel: this.form.field('openAIModel')`);
  }],
  [join(root(controller), 'src/client/mount.ts'), (source) => replace(source, "('cot-translation')", `('${hostEntry}')`)
    .replace("name: 'conversation.chat.reasoning.body', locale:", "name: 'conversation.chat.reasoning.body', priority: -1, locale:")
    .replace("name: 'plugins.bundle.config', key:", "name: 'plugins.bundle.config', priority: -1, key:")
    .replaceAll('remote.cotTranslation', `remote.${remoteNamespace}`)],
  [join(root(controller), 'src/client/TranslationSettings.tsx'), (source) => {
    source = replace(source, "    default: return provider", `    case '${provider}': return 'OpenAI Chat'\n    default: return provider`);
    source = replace(source, "<p className={css.notice}>{t(paid ? 'paidNotice' : 'anonymousNotice')}</p>",
      `{state.provider.text !== '${provider}' && <p className={css.notice}>{t(paid ? 'paidNotice' : 'anonymousNotice')}</p>}`);
    return replace(source, '    <SettingsValueField id={languageId}', `    {state.provider.text === '${provider}' && <>
      <SettingsValueField id={providerId + '-base-url'} label="API Base URL" {...state.openAIBaseUrl}
        overriddenLabel={t('overridden')} resetLabel={t('reset')} invalidLabel={t('invalidProvider')}
        disabled={disabled} onEdit={value => edit('openAIBaseUrl', value)} onReset={() => resetField('openAIBaseUrl')} />
      <SettingsValueField id={providerId + '-model'} label="Model ID" {...state.openAIModel}
        overriddenLabel={t('overridden')} resetLabel={t('reset')} invalidLabel={t('invalidProvider')}
        disabled={disabled} onEdit={value => edit('openAIModel', value)} onReset={() => resetField('openAIModel')} />
    </>}
    <SettingsValueField id={languageId}`);
  }],
  [require.resolve(`${controller}/remote`), patchRemote],
  [require.resolve(`${controller}/typert`), patchRemote],
]);

const compatibility = {
  name: 'dsh-translation-compatibility',
  setup(builder) {
    builder.onResolve({ filter: /^native-plus:openai$/ }, () => ({ path: require.resolve('../src/openai-translation.ts') }));
    builder.onResolve({ filter: /^@deepseek-ai\/dsh-experimental-translator$/ }, () => ({ path: '../translator/index.js', external: true }));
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
  for (const [directory, upstream] of [[translateDir, translator], [output, controller]]) {
    mkdirSync(directory, { recursive: true });
    writeFileSync(`${directory}/LICENSE`, readFileSync(join(root(upstream), 'LICENSE')));
  }
}
