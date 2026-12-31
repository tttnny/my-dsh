import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build, transformSync } from 'esbuild';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const pkgName = pkg.name;
const pkgVersion = pkg.version;
const fontHashes = Object.fromEntries(
  readdirSync(new URL('./assets/fonts/', import.meta.url))
    .filter((name) => /\.(?:ttf|woff2)$/i.test(name))
    .map((name) => [name, createHash('sha256').update(readFileSync(new URL(`./assets/fonts/${name}`, import.meta.url))).digest('base64url')]),
);
const fontEtags = Object.fromEntries(Object.entries(fontHashes).map(([name, hash]) => [name, `"${hash}"`]));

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
      contents: transformSync(readFileSync(resolve(args.path), 'utf8'), { loader: 'css', target: 'chrome120' }).code.trim(),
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

rmSync('lib', { recursive: true, force: true });
mkdirSync('lib', { recursive: true });

await build({
  entryPoints: ['src/index.ts'],
  outfile: 'lib/index.js',
  bundle: true,
  format: 'esm',
  platform: 'node',
  target: ['node22'],
  external: KERNEL_MODULES,
  define: { __DSH_FONT_ETAGS__: JSON.stringify(fontEtags) },
  sourcemap: true,
  logLevel: 'info',
});


await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: `export * from './src/client/index.ts';
      import { apply as themeApply } from './src/client/index.ts';
      export function apply(ctx) {
        themeApply(ctx);
      }`,
  },
  outfile: 'lib/client.js',
  bundle: true,
  format: 'cjs',
  platform: 'browser',
  target: ['es2022'],
  jsx: 'automatic',
  define: { __DSH_THEME_VERSION__: JSON.stringify(pkgVersion), __DSH_FONT_HASHES__: JSON.stringify(fontHashes) },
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
