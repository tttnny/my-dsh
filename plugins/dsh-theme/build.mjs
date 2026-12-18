import { mkdirSync, readFileSync } from 'node:fs';
import { relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import { buildTranslation } from './scripts/build-translation.mjs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const pkgName = pkg.name;
const pkgVersion = pkg.version;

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
  setup(buildInstance) {
    buildInstance.onResolve({ filter: /\?inline$/ }, (args) => ({
      path: relative(process.cwd(), fileURLToPath(new URL(args.path.replace(/\?inline$/, ''), pathToFileURL(args.importer)))).split(sep).join('/'),
      namespace: 'inline-css',
    }));
    buildInstance.onLoad({ filter: /.*/, namespace: 'inline-css' }, (args) => ({
      contents: readFileSync(resolve(args.path), 'utf8'),
      loader: 'text',
    }));
  },
};

const clientPurity = {
  name: 'dsh-client-bundle-purity',
  setup(buildInstance) {
    buildInstance.onResolve({ filter: /^@deepseek-ai\// }, (args) => {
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
      import { apply as themeApply } from './src/client/index.ts';
      import { applyTranslation } from './src/client/conversation/translation-extension.ts';
      import * as translation from './lib/cot-translation/client.js';
      export function apply(ctx) {
        themeApply(ctx);
        applyTranslation(ctx, translation);
      }`,
  },
  outfile: 'lib/client.js',
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: ['es2022'],
  jsx: 'automatic',
  define: { __DSH_THEME_VERSION__: JSON.stringify(pkgVersion) },
  loader: { '.css': 'text' },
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
