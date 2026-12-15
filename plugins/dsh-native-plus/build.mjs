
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
      import { createElement } from 'react';
      import { apply as nativePlus, NativePlusCard, NS, readSettings, SETTINGS_NAMESPACE } from './src/client/index.ts';
      import * as translation from './lib/cot-translation/client.js';
      export function apply(ctx) {
        nativePlus(ctx);
        const forms = ctx.configForms;
        ctx.effect(() => forms.whileServed(['native-plus-cot-translation'], () =>
          forms.whileServed(['cot-translation'], () => {
            const form = forms.get(SETTINGS_NAMESPACE);
            let mounted, enabled;
            const sync = () => {
              const next = readSettings(form)?.thirdPartyTranslation;
              if (next === enabled) return;
              enabled = next;
              void mounted?.dispose();
              if (next === undefined) return;
              mounted = ctx.inject(next ? translation.inject : translation.officialInject, child => {
                const t = child.locale.bind(NS);
                const extension = {
                  enabled: next, configuration: form,
                  render: (useConfiguration, preferences, panel) => createElement(NativePlusCard, {
                    preferences, panel, t, useConfiguration,
                    setField: (key, value) => form.set(key, value),
                  }),
                };
                return translation.apply(child, extension);
              });
            };
            const off = form.subscribe(sync);
            sync();
            return () => { off(); void mounted?.dispose(); };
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
