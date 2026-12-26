#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

import { DEV_PROFILE, currentKernel, kernelBaselines, listPackages, repoRoot } from './lib/repo.mjs';

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    if (!key.startsWith('--')) {
      out._.push(key);
      continue;
    }
    const next = argv[i + 1];
    out[key.slice(2)] = next === undefined || next.startsWith('--') ? true : ((i += 1), next);
  }
  return out;
}

const USAGE = `用法：node tools/new-plugin.mjs dsh-<name> [选项]

按仓库约定铺一个新插件目录；默认同时生成宿主半边与浏览器半边。

位置参数：
  dsh-<name>           目录名：dsh- 加小写字母、数字、连字符

选项：
  -h, --help           显示本帮助并退出
  --title <中文名>      locale 里的显示名，默认取目录名去掉 dsh-
  --description <文本>  包描述，默认 TODO 占位
  --tool <工具名>       注册的工具名，默认把目录名的连字符换成下划线
  --host-only          只生成宿主半边
  --config-ui          生成配置页入口（需要浏览器半边，不能与 --host-only 同用）
  --out <目录>          输出目录，默认 <仓库>/plugins
  --dsh <版本>          按指定 DSH 内核版本取依赖基线，默认当前内核
  --link               装进开发 profile ${DEV_PROFILE}
  --profile <名字>      配合 --link 的 profile，默认 ${DEV_PROFILE}
  --no-install         只铺文件，不跑 pnpm install 与 pnpm check

会写文件：新包目录；不加 --no-install 会启动 pnpm 子进程，--link 还会调用 dsh plugin。`;

const argv = process.argv.slice(2);
if (argv.includes('--help') || argv.includes('-h')) {
  console.log(USAGE);
  process.exit(0);
}

const args = parseArgs(argv);
const knownOptions = new Set(['title', 'description', 'tool', 'host-only', 'config-ui', 'out', 'dsh', 'link', 'profile', 'no-install']);
for (const key of Object.keys(args)) {
  if (key === '_' || knownOptions.has(key)) continue;
  console.error(`new-plugin: 认不得的参数 --${key}；用 --help 看用法`);
  process.exit(2);
}
const root = repoRoot(resolve(join(import.meta.dirname, '..')));
const dirName = args._[0];
if (dirName === undefined || !/^dsh-[a-z0-9][a-z0-9-]*$/.test(dirName)) {
  console.error(`用法：node tools/new-plugin.mjs dsh-<name> [--title 中文名] [--tool 工具名] [--host-only | --config-ui] [--no-install] [--link [--profile ${DEV_PROFILE}]] [--out 目录]`);
  console.error('  目录名要写成 dsh-<name>（小写字母、数字、连字符）；用 --help 看全部选项');
  process.exit(2);
}

const link = args.link === true;
const profile = args.profile ?? process.env.DSH_PROFILE ?? DEV_PROFILE;
if (link && profile !== DEV_PROFILE) {
  console.error(`new-plugin: --link 只用于开发 profile ${DEV_PROFILE}。请指定 --profile ${DEV_PROFILE}。`);
  process.exit(2);
}

let kernel;
try {
  kernel = currentKernel(typeof args.dsh === 'string' ? args.dsh : undefined);
} catch (error) {
  console.error(`new-plugin: 找不到目标内核，请设置 DSH_INSTALL_DIR 或用 --dsh <版本> 指定已装内核（${error.message}）`);
  process.exit(2);
}
const baselines = kernelBaselines(kernel);
const dshRange = `^${baselines.dsh}`;
const snapshotPath = join(root, 'tools/lib/host-baseline-snapshot.json');
const platformModules = existsSync(snapshotPath) && Array.isArray(JSON.parse(readFileSync(snapshotPath, 'utf8')).platformModules)
  ? JSON.parse(readFileSync(snapshotPath, 'utf8')).platformModules
  : ['react', 'react/jsx-runtime', 'react-dom', 'react-dom/client', '@deepseek-ai/cordis', 'zod', '@tanstack/react-virtual', '@deepseek-ai/dsh-client-store', '@deepseek-ai/dsh-client-ui-slots', '@deepseek-ai/dsh-client-ui-primitives', '@deepseek-ai/dsh-client-ui-dockkit'];
const cordisRange = baselines.cordis;
if (cordisRange === undefined) {
  console.error(`new-plugin: 内核 ${kernel.version} 没有声明 @deepseek-ai/cordis，读不到要跟随的独立基线`);
  process.exit(2);
}
const short = dirName.replace(/^dsh-/, '');
const pkgName = `@lynn123411/${dirName}`;
const rowId = dirName;
const toolName = typeof args.tool === 'string' ? args.tool : short.replaceAll('-', '_');
const title = typeof args.title === 'string' ? args.title : short;
const description = typeof args.description === 'string' ? args.description : 'TODO 一句话说这个插件干什么。';
const withClient = args['host-only'] !== true;
const configUI = args['config-ui'] === true;
if (configUI && !withClient) {
  console.error('new-plugin: --config-ui 需要浏览器半边，不能与 --host-only 同用');
  process.exit(2);
}
const existingPackageManager = listPackages(root).map((entry) => entry.pkg.packageManager).find((pin) => typeof pin === 'string' && /^pnpm@\d+\.\d+\.\d+$/.test(pin)) ?? 'pnpm@11.7.0';
const outRoot = typeof args.out === 'string' ? resolve(args.out) : join(root, 'plugins');
const dir = join(outRoot, dirName);
if (existsSync(dir)) {
  console.error(`new-plugin: ${dir} 已经存在，不覆盖`);
  process.exit(2);
}

const pkg = {
  name: pkgName,
  version: '0.1.0',
  description,
  type: 'module',
  main: 'lib/index.js',
  exports: {
    '.': './lib/index.js',
    ...(withClient ? { './client': './lib/client.js' } : {}),
    './cordis.patch.yml': './cordis.patch.yml',
    './locale/en.json': './locale/en.json',
    './locale/zh.json': './locale/zh.json',
    './package.json': './package.json',
  },
  files: ['lib', 'cordis.patch.yml', 'README.md', 'locale', 'assets', 'docs'],
  license: 'MIT',
  keywords: ['deepseek-harness', 'dsh', 'dsh-plugin', 'cordis'],
  repository: {
    type: 'git',
    url: 'git+https://github.com/tttnny/my-dsh.git',
    directory: `plugins/${dirName}`,
  },
  scripts: {
    build: 'node build.mjs',
    prepack: 'pnpm run build',
    typecheck: 'tsc -p tsconfig.json --noEmit',
    test: `node build.mjs && node scripts/smoke-host.mjs${withClient ? ' && node scripts/smoke-client.mjs' : ''}`,
    'assert:lib-untracked': 'node scripts/assert-lib-untracked.mjs',
    check: 'pnpm typecheck && pnpm test && pnpm assert:lib-untracked',
  },
  dsh: {
    bundle: { patch: './cordis.patch.yml' },
    ...(withClient ? { client: { platform: 'web', inject: ['@deepseek-ai/dsh-client-locale', ...(configUI ? ['@deepseek-ai/dsh-client-ui-primitives'] : [])] } } : {}),
  },
  peerDependencies: {
    '@deepseek-ai/cordis': cordisRange,
    '@deepseek-ai/dsh-tools': dshRange,
  },
  devDependencies: {
    ...(configUI ? { '@deepseek-ai/dsh-client-ui-primitives': dshRange, react: '^19.3.1', '@types/react': '~19.3.3' } : {}),
    '@deepseek-ai/cordis': cordisRange,
    '@deepseek-ai/dsh-system-prompt': dshRange,
    '@deepseek-ai/dsh-tools': dshRange,
    ...(withClient ? { '@deepseek-ai/dsh-client-locale': dshRange } : {}),
    '@types/node': '^22.20.0',
    esbuild: '^0.25.0',
    typescript: '^6.0.0',
  },
  engines: { dsh: dshRange, node: '^22.19 || >=24' },
  packageManager: existingPackageManager,
  publishConfig: { access: 'public' },
  icon: './assets/icon.svg',
};

const readmeText = [
  `# ${pkgName}`,
  '',
  description,
  '',
  '## 概述',
  '',
  'TODO 一段话讲清这个插件替用户做了什么。',
  '',
  '## 安装与开关',
  '',
  '```sh',
  `dsh plugin --profile web add ${pkgName}`,
  '```',
  '',
  'TODO 写装完在哪里开、在哪里关，开关存在哪。',
  '',
  '## 配置',
  '',
  'TODO 列配置字段（字段 / 默认 / 范围 / 说明）；没有配置面就写「没有配置面」。',
  '',
  '## 实现',
  '',
  'TODO 写装配形态、注册的座位与关键判据。',
  '',
  '## 模型体验',
  '',
  'TODO 写模型看到什么：工具描述、参数、注入的文案；没有模型面就写「无」。',
  '',
  '## 限制',
  '',
  'TODO 写已知边界。',
  '',
  '## 验证',
  '',
  '```sh',
  `cd plugins/${dirName} && pnpm check`,
  '```',
  '',
  'TODO 写清 `check` 链上每一步断言什么。',
  '',
].join('\n')

const files = {
  'package.json': `${JSON.stringify(pkg, null, 2)}\n`,
  '.gitignore': [
    'node_modules',
    '/lib/',
    '*.tgz',
    '.DS_Store',
    '',
  ].join('\n'),
  'pnpm-workspace.yaml': [
    'minimumReleaseAgeExclude:',
    '  - "@deepseek-ai/*"',
    'allowBuilds:',
    '  esbuild: true',
    '',
  ].join('\n'),
  'tsconfig.json': `${JSON.stringify({
    compilerOptions: {
      strict: true,
      noImplicitAny: true,
      target: 'ES2022',
      lib: ['ES2022', 'DOM'],
      module: 'NodeNext',
      moduleResolution: 'NodeNext',
      jsx: 'react-jsx',
      ...(configUI ? { paths: {
        'react': ['./node_modules/@types/react/index.d.ts'],
        'react/jsx-runtime': ['./node_modules/@types/react/jsx-runtime.d.ts'],
        '@deepseek-ai/dsh-client-ui-primitives': ['./node_modules/@deepseek-ai/dsh-client-ui-primitives'],
      } } : {}),
      noEmit: true,
      skipLibCheck: true,
      forceConsistentCasingInFileNames: true,
      types: ['node'],
    },
    include: ['src'],
  }, null, 2)}\n`,
  'cordis.patch.yml': [
    '- insert:',
    `    - id: ${rowId}`,
    `      name: '${pkgName}'`,
    '',
  ].join('\n'),
  'assets/icon.svg': [
    '<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 36 36" fill="none">',
    '  <path d="M18 9v18M9 18h18" stroke="#5186E8" stroke-width="3.5" stroke-linecap="round"/>',
    '</svg>',
    '',
  ].join('\n'),
  'docs/DETAIL.md': `![${title.replace(/[\[\]\r\n]/gu, '')} 功能示意](preview.svg)\n`,
  'docs/preview.svg': [
    '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">',
    '  <rect width="640" height="360" fill="#F2F5FA"/>',
    '  <rect x="40" y="78" width="560" height="204" rx="16" fill="#FFFFFF" stroke="#D7E3F7" stroke-width="2"/>',
    '  <circle cx="92" cy="130" r="22" fill="#4176E6"/>',
    '  <rect x="132" y="118" width="220" height="10" rx="5" fill="#262523"/>',
    '  <rect x="132" y="138" width="150" height="8" rx="4" fill="#8A93A3"/>',
    '  <rect x="64" y="180" width="512" height="72" rx="10" fill="#F2F5FA"/>',
    '  <rect x="80" y="202" width="180" height="28" rx="6" fill="#4176E6"/>',
    '</svg>',
    '',
  ].join('\n'),
  'locale/en.json': `${JSON.stringify({
    meta: { title, description, detail: 'docs/DETAIL.md' },
  }, null, 2)}\n`,
  'locale/zh.json': `${JSON.stringify({
    meta: { title, description },
  }, null, 2)}\n`,
  'README.md': readmeText,
  'src/index.ts': [
    `import { defineTool } from '@deepseek-ai/dsh-tools';`,
    `import type { Context } from '@deepseek-ai/cordis';`,
    '',
    `export const name = '${rowId}';`,
    `export const inject = ['tools'];`,
    '',
    `const TOOL_NAME = '${toolName}';`,
    '',
    'export function apply(ctx: Context): void {',
    '  ctx.tools.register(defineTool({',
    '    name: TOOL_NAME,',
    "    description: 'TODO: what this tool does, in one line for the model.',",
    '    parameters: {',
    '      text: {',
    "        type: 'string',",
    '        required: true,',
    "        description: 'TODO: what this argument is.',",
    '      },',
    '    },',
    '    output: {',
    '      schema: {',
    "        type: 'object',",
    '        additionalProperties: false,',
    '        properties: {',
    "          echoed: { type: 'string', description: 'TODO: what came back.' },",
    '        },',
    '      },',
    "      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],",
    '    },',
    '    async execute(args) {',
    '      return { echoed: args.text };',
    '    },',
    '  }));',
    '}',
    '',
  ].join('\n'),
  'scripts/assert-lib-untracked.mjs': [
    "import { execFileSync } from 'node:child_process';",
    "import { dirname, join, resolve } from 'node:path';",
    "import { fileURLToPath } from 'node:url';",
    '',
    "const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'));",
    "const tracked = execFileSync('git', ['ls-files', 'lib'], { cwd: root, encoding: 'utf8' })",
    "  .split('\\n')",
    '  .filter((line) => line.length > 0);',
    '',
    'if (tracked.length > 0) {',
    "  console.error('assert-lib-untracked: lib/ 是构建镜像，不能入 git：');",
    '  for (const path of tracked) console.error(`  ${path}`);',
    '  process.exit(1);',
    '}',
    "console.log('assert-lib-untracked: ok（lib/ 下无跟踪文件）');",
    '',
  ].join('\n'),
  'scripts/smoke-host.mjs': [
    "import assert from 'node:assert/strict';",
    "import { readFileSync } from 'node:fs';",
    "import { dirname, join, resolve } from 'node:path';",
    "import { fileURLToPath } from 'node:url';",
    '',
    "import { Context } from '@deepseek-ai/cordis';",
    "import SystemPrompt from '@deepseek-ai/dsh-system-prompt';",
    "import ToolRuntime from '@deepseek-ai/dsh-tools';",
    '',
    "import * as plugin from '../lib/index.js';",
    '',
    "const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'));",
    "const pkgName = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).name;",
    '',
    'let passed = 0;',
    'let total = 0;',
    'async function test(label, fn) {',
    '  total += 1;',
    '  try {',
    '    await fn();',
    '    passed += 1;',
    '    console.log(`  ok   ${label}`);',
    '  } catch (error) {',
    '    console.error(`  FAIL ${label}: ${error.message}`);',
    '    throw error;',
    '  }',
    '}',
    '',
    'function host() {',
    '  const ctx = new Context();',
    '  new SystemPrompt(ctx, {});',
    '  new ToolRuntime(ctx);',
    '  return ctx;',
    '}',
    '',
    'const ctx = host();',
    'plugin.apply(ctx);',
    `const tool = ctx.tools.registered('${toolName}');`,
    '',
    `await test('导出的行身份与包内 cordis.patch.yml 那条装配行同名', () => {`,
    `  assert.equal(plugin.name, '${rowId}');`,
    '  assert.deepEqual(plugin.inject, [\'tools\']);',
    '});',
    '',
    `await test('工具注册得上，名字与 schema 齐全', () => {`,
    '  assert.ok(tool !== undefined, \'工具没注册上\');',
    `  assert.equal(tool.name, '${toolName}');`,
    '  assert.ok(tool.parameters.properties.text.type === \'string\');',
    '});',
    '',
    `await test('执行与 render：回显原样返回', async () => {`,
    '  const value = await tool.execute({ text: \'hello\' }, { signal: new AbortController().signal });',
    '  assert.deepEqual(value, { echoed: \'hello\' });',
    '  assert.deepEqual(tool.output.render({ text: \'hello\' }, value), [{ type: \'text\', text: JSON.stringify(value) }]);',
    '});',
    '',
    `await test('包内 cordis.patch.yml 只有一条装配行，id 与包名各自独立地对上', () => {`,
    '  const patch = readFileSync(join(root, \'cordis.patch.yml\'), \'utf8\')',
    '    .split(\'\\n\')',
    '    .map((line) => line.replace(/(^|\\s)#.*$/, \'\'))',
    '    .filter((line) => line.trim() !== \'\')',
    '    .join(\'\\n\');',
    '  const rows = [...patch.matchAll(/-\\s*id:\\s*(\\S+)\\s*\\n\\s*name:\\s*\'([^\']+)\'/g)];',
    '  assert.equal(rows.length, 1, \'包内 cordis.patch.yml 应当只有一条装配行\');',
    '  assert.equal(rows[0][1], plugin.name);',
    '  assert.equal(rows[0][2], pkgName);',
    '});',
    '',
    'console.log(`${passed}/${total} passed`);',
    '',
  ].join('\n'),
  'build.mjs': [
    "import { mkdirSync, readFileSync } from 'node:fs';",
    "import { build } from 'esbuild';",
    '',
    "const pkgName = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).name;",
    '',
    'const PLATFORM_MODULES = [',
    ...platformModules.map((name) => `  ${JSON.stringify(name)},`),
    '];',
    '',
    'const KERNEL_MODULES = [',
    "  '@deepseek-ai/cordis',",
    "  '@deepseek-ai/dsh-tools',",
    '];',
    '',
    'const clientPurity = {',
    "  name: 'dsh-client-bundle-purity',",
    '  setup(build) {',
    '    build.onResolve({ filter: /^@deepseek-ai\\// }, (args) => {',
    '      if (PLATFORM_MODULES.includes(args.path)) return null;',
    '      throw new Error(`client bundle purity: "${args.path}" is not a platform module`);',
    '    });',
    '  },',
    '};',
    '',
    "mkdirSync('lib', { recursive: true });",
    '',
    'await build({',
    "  entryPoints: ['src/index.ts'],",
    "  outfile: 'lib/index.js',",
    '  bundle: true,',
    "  format: 'esm',",
    "  platform: 'node',",
    "  target: ['node22'],",
    '  external: KERNEL_MODULES,',
    '  sourcemap: true,',
    "  logLevel: 'info',",
    '});',
    '',
    ...(withClient ? [
      'await build({',
      "  entryPoints: ['src/client/index.ts'],",
      "  outfile: 'lib/client.js',",
      '  bundle: true,',
      "  format: 'cjs',",
      "  platform: 'browser',",
      "  target: ['es2022'],",
      "  jsx: 'automatic',",
      '  external: PLATFORM_MODULES,',
      '  plugins: [clientPurity],',
      '  sourcemap: true,',
      '  banner: {',
      '    js: `window.__ModuleLoader__.load({ id: ${JSON.stringify(pkgName)}, factory: (require) => { var module = { exports: {} }; var exports = module.exports;`,',
      '  },',
      '  footer: {',
      "    js: 'return module.exports; } });',",
      '  },',
      "  logLevel: 'info',",
      '});',
      '',
    ] : []),
  ].join('\n'),
};

if (configUI) {
  const path = relative(join(dir, 'src/client'), join(root, 'tools/ui/config-page.js')).replaceAll('\\', '/');
  files['src/client/config-ui.ts'] = `export * from '${path.startsWith('.') ? path : './' + path}';\n`;
}

if (withClient) {
  files['src/client/locales.ts'] = [
    `export const NS = '${short.replaceAll('-', '')}';`,
    '',
    'export const en = {',
    `  'panel.title': '${title}',`,
    '};',
    '',
    'export const zh = {',
    `  'panel.title': '${title}',`,
    '};',
    '',
  ].join('\n');
  files['src/client/index.ts'] = [
    `import type { Context as ClientContext } from '@deepseek-ai/cordis';`,
    `import type {} from '@deepseek-ai/dsh-client-locale/client';`,
    `import { NS, en, zh } from './locales.js';`,
    '',
    `export { NS } from './locales.js';`,
    '',
    `export const name = '${pkgName}';`,
    `export const inject = ['locale'];`,
    '',
    'export function apply(ctx: ClientContext): void {',
    `  ctx.effect(() => ctx.locale.register(NS, { zh, en }), '${dirName}: dictionaries');`,
    '}',
    '',
  ].join('\n');
  files['scripts/smoke-client.mjs'] = [
    "import { createRequire } from 'node:module';",
    "import { fileURLToPath } from 'node:url';",
    "import { dirname, join, resolve } from 'node:path';",
    '',
    'const require = createRequire(import.meta.url);',
    "const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'));",
    '',
    'const failures = [];',
    'const check = (label, ok) => {',
    '  if (ok) console.log(`  ok   ${label}`);',
    '  else { console.error(`  FAIL ${label}`); failures.push(label); }',
    '};',
    '',
    'let exported;',
    'const requires = [];',
    'globalThis.window = {',
    '  __ModuleLoader__: {',
    '    load: ({ id, factory }) => {',
    '      requires.push(id);',
    '      exported = factory((spec) => {',
    '        if (spec === \'react\') return require(\'react\');',
    '        if (spec === \'react/jsx-runtime\') return require(\'react/jsx-runtime\');',
    '        if (spec === \'react-dom\') return require(\'react-dom\');',
    ...(configUI ? ["        if (spec === '@deepseek-ai/dsh-client-ui-primitives') return { Button: 'button', Switch: 'button' };"] : []),
    '        throw new Error(`module table miss: ${spec}`);',
    '      });',
    '    },',
    '  },',
    '};',
    '',
    'const locales = [];',
    'const errors = [];',
    'const services = () => ({',
    '  locale: {',
    '    register: (ns, dictionaries) => { locales.push({ ns, dictionaries }); return () => {}; },',
    '    bind: () => (key) => key,',
    '  },',
    '});',
    '',
    'function makeCtx(label, declared = []) {',
    '  const table = services();',
    '  const base = {',
    '    label,',
    '    effect: (fn) => { fn(); return () => {}; },',
    '    on: () => () => {},',
    '    inject: (names, callback) => {',
    '      const list = Array.isArray(names) ? names : [names];',
    '      try {',
    '        const dispose = callback(makeCtx(`${label}/${list.join(\',\')}`, [...declared, ...list]));',
    '        if (typeof dispose === \'function\') dispose();',
    '      } catch (error) {',
    '        errors.push(`${label} inject[${list.join(\',\')}] threw: ${error?.message}`);',
    '      }',
    '      return () => {};',
    '    },',
    '    get: (name) => table[name],',
    '  };',
    '  return new Proxy(base, {',
    '    get(target, prop) {',
    '      if (typeof prop === \'symbol\' || prop === \'then\') return undefined;',
    '      if (prop in target) return target[prop];',
    '      if (declared.includes(prop)) return table[prop];',
    '      throw new Error(`cannot get property "${prop}" without inject`);',
    '    },',
    '  });',
    '}',
    '',
    'await import(`${join(root, \'lib/client.js\')}?smoke=${Date.now()}`);',
    '',
    `check('bundle 以包 id 自注册', requires[0] === '${pkgName}');`,
    `check('导出 name / apply / inject', exported?.name === '${pkgName}' && typeof exported?.apply === 'function' && Array.isArray(exported?.inject));`,
    `check('inject 写的就是它真正读的服务', JSON.stringify(exported?.inject) === '["locale"]');`,
    '',
    'try {',
    '  makeCtx(\'teeth\').locale;',
    '  check(\'守卫拒绝未声明的服务读取\', false);',
    '} catch (error) {',
    '  check(\'守卫拒绝未声明的服务读取\', /cannot get property "locale" without inject/.test(error.message));',
    '}',
    '',
    'try {',
    '  exported.apply(makeCtx(\'root\', exported.inject ?? []));',
    '  check(\'apply() 过得了 inject 守卫\', true);',
    '} catch (error) {',
    '  check(\'apply() 过得了 inject 守卫\', false);',
    '  console.error(`       ${error.message}`);',
    '}',
    '',
    'const dictionary = locales.find((entry) => entry.ns !== undefined)?.dictionaries;',
    'check(\'字典注册上了\', dictionary !== undefined);',
    'const zhKeys = Object.keys(dictionary?.zh ?? {}).sort();',
    'const enKeys = Object.keys(dictionary?.en ?? {}).sort();',
    'check(\'zh/en 键集一致且非空\', zhKeys.length > 0 && JSON.stringify(zhKeys) === JSON.stringify(enKeys));',
    'check(\'每条文案都非空\', enKeys.every((key) => typeof dictionary.en[key] === \'string\' && dictionary.en[key].length > 0));',
    'check(\'apply 期间没有接线错误\', errors.length === 0);',
    'for (const error of errors) console.error(`       ${error}`);',
    '',
    'console.log(failures.length === 0 ? \'\\nsmoke: PASS\' : `\\nsmoke: FAIL (${failures.length})`);',
    'process.exit(failures.length === 0 ? 0 : 1);',
    '',
  ].join('\n');
}

mkdirSync(join(dir, 'src/client'), { recursive: true });
mkdirSync(join(dir, 'scripts'), { recursive: true });
mkdirSync(join(dir, 'locale'), { recursive: true });
mkdirSync(join(dir, 'assets'), { recursive: true });
mkdirSync(join(dir, 'docs'), { recursive: true });
for (const [rel, content] of Object.entries(files)) {
  writeFileSync(join(dir, rel), content);
}
console.log(`new-plugin: ${dir.replace(`${root}/`, '')} 已铺好（${Object.keys(files).length} 个文件，宿主半边${withClient ? ' + 浏览器半边' : ''}）`);

if (args['no-install'] !== true) {
  console.log('new-plugin: pnpm install');
  try {
    execFileSync('pnpm', ['install'], { cwd: dir, stdio: ['ignore', 'inherit', 'inherit'] });
  } catch {
    console.error('new-plugin: pnpm install 失败——修好网络/registry 后在包目录重跑一次');
    process.exit(1);
  }
  console.log('new-plugin: pnpm check');
  try {
    execFileSync('pnpm', ['check'], { cwd: dir, stdio: ['ignore', 'inherit', 'inherit'] });
  } catch {
    console.error('new-plugin: pnpm check 没过——上面是失败的那几条');
    process.exit(1);
  }
}

if (link) {
  console.log(`new-plugin: dsh plugin --profile ${profile} add ${dir}`);
  try {
    execFileSync(kernel.bin, ['plugin', '--profile', profile, 'add', dir], { cwd: root, stdio: ['ignore', 'inherit', 'inherit'] });
  } catch {
    console.error(`new-plugin: 装进开发 profile ${profile} 失败，请检查 dsh plugin 的报错。`);
    process.exit(1);
  }
}

console.log('');
if (configUI) console.log('配置页从 ./config-ui.js 引入 ConfigPage、ConfigGroup、ConfigRow、ConfigSwitch 和 ConfigError；用法见 tools/ui/config-page.tsx 与 scripts/check/config-controls.test.mjs');
console.log('new-plugin: 还差两步收尾');
console.log(`  1. 根 README.md 的插件表加一行（同域行相邻并同步更新 rowspan，npm run check 会校验）：`);
console.log(`     <td><a href="./plugins/${dirName}"><code>${pkgName}</code></a></td>`);
console.log(`  2. 在 src/index.ts${withClient ? ' 与 src/client/index.ts' : ''} 实现插件功能，再跑 pnpm check`);
