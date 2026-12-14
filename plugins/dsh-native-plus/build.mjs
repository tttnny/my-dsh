
import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { buildTranslation } from './scripts/build-translation.mjs';

const pkgName = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).name;

const PLATFORM_MODULES = [
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client',
  '@deepseek-ai/cordis',
  '@deepseek-ai/dsh-client-store',
  '@deepseek-ai/dsh-client-ui-slots',
  '@deepseek-ai/dsh-client-ui-primitives',
  '@deepseek-ai/dsh-client-ui-primitives/client',
  '@deepseek-ai/dsh-client-locale',
  'zod',
];

const KERNEL_MODULES = [
  '@deepseek-ai/cordis',
  '@deepseek-ai/schemastery',
];

const inlineCss = {
  name: 'dsh-inline-css',
  setup(build) {
    build.onResolve({ filter: /\?inline$/ }, (args) => ({
      path: fileURLToPath(new URL(args.path.replace(/\?inline$/, ''), pathToFileURL(args.importer))),
      namespace: 'inline-css',
    }));
    build.onLoad({ filter: /.*/, namespace: 'inline-css' }, (args) => ({
      contents: readFileSync(args.path, 'utf8'),
      loader: 'text',
    }));
  },
};

const clientPurity = {
  name: 'dsh-client-bundle-purity',
  setup(build) {
    build.onResolve({ filter: /^@deepseek-ai\// }, (args) => {
      if (PLATFORM_MODULES.includes(args.path)) return null;
      throw new Error(`client bundle purity: "${args.path}" is not a platform module`);
    });
  },
};

mkdirSync('lib', { recursive: true });

await build({
  entryPoints: ['src/index.ts'],
  outfile: 'lib/index.js',
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: ['node22'],
  external: KERNEL_MODULES,
  sourcemap: true,
  logLevel: 'info',
});

await buildTranslation();

await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: `export * from './src/client/index.ts';
      import { apply as nativePlus, readSettings, SETTINGS_NAMESPACE } from './src/client/index.ts';
      import * as translation from './lib/cot-translation/client.js';
      export function apply(ctx) {
        let currentPanel;
        const panelListeners = new Set();
        const panelSource = {
          getSnapshot: () => currentPanel,
          subscribe: (listener) => { panelListeners.add(listener); return () => { panelListeners.delete(listener); }; },
        };
        const setPanel = (panel) => {
          currentPanel = panel;
          for (const listener of [...panelListeners]) listener();
        };
        nativePlus(ctx, translation.TranslationPanel, panelSource);
        const forms = ctx.configForms;
        ctx.effect(() => forms.whileServed(['native-plus-cot-translation'], () =>
          forms.whileServed(['cot-translation'], () => {
            const form = forms.get(SETTINGS_NAMESPACE);
            let mounted;
            let releasePanel;
            const stop = () => {
              releasePanel?.();
              releasePanel = undefined;
              const current = mounted;
              mounted = undefined;
              void current?.dispose();
            };
            const sync = () => {
              if (!readSettings(form)?.thirdPartyTranslation) return stop();
              if (mounted !== undefined) return;
              mounted = ctx.inject(translation.inject, async child => {
                const panel = translation.createPanel(child);
                let released = false;
                const release = () => {
                  if (released) return;
                  released = true;
                  if (currentPanel === panel) setPanel(undefined);
                  panel.dispose();
                };
                releasePanel = release;
                setPanel(panel);
                try {
                  const dispose = await translation.apply(child);
                  return async () => {
                    release();
                    if (releasePanel === release) releasePanel = undefined;
                    await dispose();
                  };
                } catch (error) {
                  release();
                  if (releasePanel === release) releasePanel = undefined;
                  throw error;
                }
              });
            };
            const off = form.subscribe(sync);
            sync();
            return () => { off(); stop(); };
          })));
      }`,
  },
  outfile: 'lib/client.js',
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: ['es2022'],
  jsx: 'automatic',
  external: PLATFORM_MODULES,
  plugins: [inlineCss, clientPurity],
  sourcemap: true,
  banner: {
    js: `window.__ModuleLoader__.load({ id: ${JSON.stringify(pkgName)}, factory: (require) => { var module = { exports: {} }; var exports = module.exports;`,
  },
  footer: {
    js: 'return module.exports; } });',
  },
  logLevel: 'info',
});
