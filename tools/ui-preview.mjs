#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

import { listPackages, repoRoot } from './lib/repo.mjs';

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (!key.startsWith('--')) continue;
    const next = argv[i + 1];
    out[key.slice(2)] = next === undefined || next.startsWith('--') ? true : ((i += 1), next);
  }
  return out;
}

function findChrome() {
  const cache = join(homedir(), 'Library/Caches/ms-playwright');
  if (existsSync(cache)) {
    const versions = readdirSyncSafe(cache)
      .filter((name) => /^chromium-\d+$/.test(name))
      .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
    for (const version of versions) {
      const bin = join(cache, version, 'chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing');
      if (existsSync(bin)) return bin;
    }
  }
  for (const bin of [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
  ]) {
    if (existsSync(bin)) return bin;
  }
  return undefined;
}

function readdirSyncSafe(dir) {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

const args = parseArgs(process.argv.slice(2));
const root = repoRoot(join(import.meta.dirname, '..'));

if (typeof args.pkg !== 'string') {
  console.error('ui-preview: 要 --pkg <plugins/dsh-xxx>');
  process.exit(2);
}
const pkg = listPackages(root).find((entry) => entry.rel === String(args.pkg).replace(/\/$/, ''));
if (pkg === undefined) {
  console.error(`ui-preview: 认不得的包 ${args.pkg}`);
  process.exit(2);
}

const entry = join(pkg.dir, String(args.entry ?? 'src/client/index.js'));
if (!existsSync(entry)) {
  console.error(`ui-preview: 入口不存在 ${entry}`);
  process.exit(2);
}

const esbuildPath = join(pkg.dir, 'node_modules', 'esbuild', 'lib', 'main.js');
if (!existsSync(esbuildPath)) {
  console.error(`ui-preview: ${pkg.rel} 没装 esbuild（先在该包目录 pnpm install）`);
  process.exit(2);
}
const { build } = await import(esbuildPath);

const outDir = join(root, 'tmp', 'ui-preview');
rmSync(outDir, { recursive: true, force: true });
mkdirSync(outDir, { recursive: true });

const sheets = [];

const cssPlugin = {
  name: 'ui-preview-css',
  setup(ctx) {
    ctx.onResolve({ filter: /\.css$/ }, (arg) => ({
      path: resolve(arg.resolveDir, arg.path),
      namespace: 'ui-preview-css',
    }));
    ctx.onLoad({ filter: /.*/, namespace: 'ui-preview-css' }, (arg) => {
      sheets.push(`/* ${arg.path} */\n${readFileSync(arg.path, 'utf8').replace(/:global\(([^)]*)\)/g, '$1')}`);
      return {
        contents: 'export default new Proxy({}, { get: (_t, key) => String(key) });',
        loader: 'js',
      };
    });
  },
};

const stubPlugin = {
  name: 'ui-preview-primitives-stub',
  setup(ctx) {
    ctx.onResolve({ filter: /^@deepseek-ai\/dsh-client-ui-primitives$/ }, () => ({
      path: join(import.meta.dirname, 'ui-preview', 'primitives.jsx'),
    }));
  },
};

let buildEntry = entry;
let siblingCss;
if (typeof args.mount === 'string') {
  const propsPath = typeof args.props === 'string' ? resolve(root, args.props) : undefined;
  const propsIsModule = propsPath !== undefined && /\.mjs$/.test(propsPath);
  const propsImport = propsIsModule
    ? `import propsFromModule from ${JSON.stringify(propsPath)};\n`
    : '';
  const propsSource = propsIsModule
    ? 'propsFromModule'
    : (propsPath === undefined ? '{}' : readFileSync(propsPath, 'utf8'));
  siblingCss = entry.replace(/\.(jsx?|tsx?)$/, '.css');
  const cssImport = existsSync(siblingCss) ? `import ${JSON.stringify(siblingCss)};\n` : '';
  writeFileSync(join(outDir, 'entry.jsx'), `import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
${cssImport}${propsImport}import { ${String(args.mount)} as Component } from ${JSON.stringify(entry)};

const props = ${propsSource};
createRoot(document.getElementById('root')).render(createElement(Component, props));
`);
  buildEntry = join(outDir, 'entry.jsx');
}

await build({
  entryPoints: [buildEntry],
  outfile: join(outDir, 'preview.js'),
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['es2022'],
  jsx: 'automatic',
  absWorkingDir: pkg.dir,
  nodePaths: [join(pkg.dir, 'node_modules')],
  define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [stubPlugin, cssPlugin],
  logLevel: 'warning',
});

const dshRoot = process.env.DSH_SOURCE ?? resolve(root, '..', 'github', 'deepseek-harness');
const primitivesRoot = join(pkg.dir, 'node_modules/@deepseek-ai/dsh-client-ui-primitives/lib');
const hostSheets = [
  join(dshRoot, 'packages/client/ui-theme/src/styles/design-platform.css'),
  join(dshRoot, 'packages/client/ui-theme/src/styles/gradient-shadow-text.css'),
  join(dshRoot, 'packages/client/ui-theme/src/styles/base.css'),
  join(dshRoot, 'packages/client/ui-theme/src/styles/corner-shape.css'),
  join(dshRoot, 'packages/client/ui-theme/src/styles/focus.css'),
  join(dshRoot, 'packages/client/ui-theme/src/styles/scrollbar.css'),
  join(primitivesRoot, 'markdown/MarkdownText.module.css'),
  join(primitivesRoot, 'markdown/CodeBlock.module.css'),
  join(primitivesRoot, 'Tag.module.css'),
  join(primitivesRoot, 'Pill.module.css'),
  join(primitivesRoot, 'Button.module.css'),
  join(primitivesRoot, 'Input.module.css'),
  join(primitivesRoot, 'Switch.module.css'),
  join(primitivesRoot, 'Modal.module.css'),
  join(primitivesRoot, 'SegmentedTabs.module.css'),
  join(primitivesRoot, 'SegmentedControl.module.css'),
  join(primitivesRoot, 'Menu.module.css'),
  join(primitivesRoot, 'MenuSurface.module.css'),
  join(primitivesRoot, 'Tooltip.module.css'),
].filter((path) => existsSync(path));

const flatten = (text) => text.replace(/:global\(([^)]*)\)/g, '$1');
writeFileSync(join(outDir, 'preview.css'), [
  ...hostSheets.map((path) => `/* ${path} */\n${flatten(readFileSync(path, 'utf8'))}`),
  ...sheets,
].join('\n\n'));

const pluginSheets = sheets.length;
console.log(`ui-preview: 样式表 宿主 ${hostSheets.length} 份，插件 ${pluginSheets} 份`);
if (siblingCss !== undefined && existsSync(siblingCss) && pluginSheets === 0) {
  console.error(`ui-preview: ${siblingCss} 存在，但没被收进预览——布局会失真`);
  process.exit(1);
}

writeFileSync(join(outDir, 'index.html'), `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<title>ui-preview · ${pkg.rel}</title>
<link rel="stylesheet" href="./preview.css" />
<style>
  html, body { margin: 0; background: var(--dsw-alias-bg-base, #fff); }
  body {
    color: var(--dsw-alias-label-primary, #0f1115);
    font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif;
    font-size: 14px;
  }
  /* 对话流那一条的宽度：插件多半长在这么宽的一列里。 */
  #root { max-width: 720px; margin: 0 auto; padding: 40px 24px 80px; }
</style>
</head>
<body>
<div id="root"></div>
<script src="./preview.js"></script>
</body>
</html>
`);

if (typeof args.shot !== 'string') {
  console.log('ui-preview: 出好了 tmp/ui-preview/index.html（没给 --shot，不截图）');
  process.exit(0);
}

const chrome = findChrome();
if (chrome === undefined) {
  console.error('ui-preview: 找不到 Chrome（装 playwright 的 chromium，或装系统 Chrome）');
  process.exit(2);
}

const shotPath = resolve(root, args.shot);
mkdirSync(dirname(shotPath), { recursive: true });
const child = spawn(chrome, [
  '--headless=new',
  '--disable-gpu',
  '--hide-scrollbars',
  `--window-size=${String(args.width ?? 900)},${String(args.height ?? 1200)}`,
  '--virtual-time-budget=2500',
  `--screenshot=${shotPath}`,
  `file://${join(outDir, 'index.html')}`,
], { stdio: 'ignore' });
const code = await new Promise((done) => child.on('exit', done));
if (code !== 0 || !existsSync(shotPath)) {
  console.error(`ui-preview: 截图失败（Chrome 退出码 ${String(code)}）`);
  process.exit(1);
}
console.log(`ui-preview: ${args.shot}`);
