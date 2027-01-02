#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { DetailValidationError, pluginDetails } from '../../tools/lib/plugin-details.mjs';
import { firstDifference, loadCopies, normalize } from '../../tools/lib/preset-copies.mjs';
import { declaredVersionOfRange, validDshEngineRange, versionInRange } from './dsh-range.mjs';
import {
  DEV_PROFILE,
  currentKernel,
  devCopyState,
  dshHome,
  hasDependencies,
  kernelPresetsDir,
  kernelBaselines,
  listPackages,
  profiles,
  readJson,
  repoRoot,
  SOURCE_PATCHED_DEV_DEPENDENCIES,
} from '../../tools/lib/repo.mjs';

function cnNumber(text) {
  const digits = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  if (/^\d+$/.test(text)) return Number(text);
  if (text === '十') return 10;
  if (text.startsWith('十')) return 10 + (digits[text.slice(1)] ?? 0);
  if (text.endsWith('十')) return (digits[text.slice(0, -1)] ?? 0) * 10;
  if (text.includes('十')) {
    const [tens, ones] = text.split('十');
    return (digits[tens] ?? 0) * 10 + (digits[ones] ?? 0);
  }
  return digits[text];
}

function documentedTools(entry, fail) {
  const claims = [];
  for (const name of ['README.md', 'DETAILS.md']) {
    const path = join(entry.dir, name);
    if (!existsSync(path)) continue;
    for (const [lineNumber, line] of readFileSync(path, 'utf8').split('\n').entries()) {
      for (const match of line.matchAll(/([一二三四五六七八九十\d]+)个字段[、，]\s*([一二三四五六七八九十\d]+)条描述/g)) {
        const tool = /`([^`\s]+)`\s*的工具面是\s*$/u.exec(line.slice(0, match.index))?.[1];
        const file = `${entry.rel}/${name}:${lineNumber + 1}`;
        if (tool === undefined) {
          fail(file, `「${match[0]}」缺工具名，请写成「\`工具名\` 的工具面是${match[0]}」`);
          continue;
        }
        claims.push({ file, tool, raw: match[0], fields: cnNumber(match[1]), descriptions: cnNumber(match[2]) });
      }
    }
  }
  return claims;
}

let bundleLoadSeq = 0;
async function registeredTools(bundle) {
  if (!existsSync(bundle)) throw new Error('缺构建产物，请先在包目录运行 pnpm check');
  bundleLoadSeq += 1;
  const plugin = await import(`${pathToFileURL(bundle).href}?load=${bundleLoadSeq}`);
  const apply = plugin.apply ?? plugin.default?.apply;
  if (typeof apply !== 'function') throw new Error('插件入口没有导出 apply');

  const definitions = new Set();
  const tools = {
    register(tool) {
      definitions.add(tool);
      return () => definitions.delete(tool);
    },
  };
  const dispose = () => {};
  const ctx = {
    tools,
    get: (service) => service === 'tools' ? tools : undefined,
    inject(services, callback) {
      if (services.every((service) => service === 'tools')) return callback(ctx);
      return dispose;
    },
    effect: (callback) => callback(),
    on: () => dispose,
  };
  await apply(ctx, {});
  return [...definitions];
}

function schemaShape(schema) {
  if (schema === undefined) return { fields: 0, descriptions: 0 };
  const properties = Object.values(schema.properties ?? {});
  let fields = properties.length;
  let descriptions = Number(typeof schema.description === 'string');
  for (const child of [...properties, schema.items, ...(schema.oneOf ?? [])]) {
    const shape = schemaShape(child);
    fields += shape.fields;
    descriptions += shape.descriptions;
  }
  return { fields, descriptions };
}

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function toolShapeOf(definitions, name) {
  const matches = definitions.filter((tool) => tool?.name === name);
  if (matches.length === 0) throw new Error('未注册此工具');
  if (matches.length > 1) throw new Error('同名工具注册了多次');
  const [tool] = matches;
  if (typeof tool.description !== 'string' || !isRecord(tool.parameters) || !isRecord(tool.output?.schema)) {
    throw new Error('注册的工具缺描述、输入 schema 或输出 schema');
  }
  const input = schemaShape(tool.parameters);
  const output = schemaShape(tool.output.schema);
  return { fields: input.fields, descriptions: 1 + input.descriptions + output.descriptions };
}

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

export async function runLedger({ root: rootDir, argv = process.argv.slice(2), quiet: quietOption } = {}) {
const args = parseArgs(argv);
const root = rootDir ?? repoRoot(resolve(join(import.meta.dirname, '..')));
const quiet = quietOption ?? args.quiet === true;

const findings = [];
const fail = (file, message) => findings.push({ file, message });
const rel = (path) => path.slice(root.length + 1);

const packages = listPackages(root);
const pluginPackages = packages.filter((entry) => entry.kind === 'plugin');
const presetPackages = packages.filter((entry) => entry.kind === 'preset');

for (const entry of packages) {
  const dirName = entry.rel.split('/')[1];
  const expected = entry.kind === 'plugin'
    ? `@lynn123411/dsh-${dirName.replace(/^dsh-/, '')}`
    : `@lynn123411/dsh-preset-${dirName}`;
  if (entry.kind === 'plugin' && !dirName.startsWith('dsh-')) {
    fail(entry.rel, `插件目录名要以 dsh- 开头（现为 ${dirName}）`);
  }
  if (entry.name !== expected) {
    fail(`${entry.rel}/package.json`, `包名 ${entry.name} 与目录名不符，应为 ${expected}`);
  }
  if (entry.kind === 'preset' && entry.name !== `@lynn123411/dsh-preset-${dirName}`) {
    fail(`${entry.rel}/package.json`, `preset 目录名必须是 preset id（= patch 里的 config.id），包名应为 @lynn123411/dsh-preset-${dirName}`);
  }
}

const DEP_FIELDS = ['dependencies', 'peerDependencies', 'devDependencies', 'optionalDependencies'];
const declaredRangesAll = (pkg, match) => {
  const out = [];
  for (const field of DEP_FIELDS) {
    for (const [name, range] of Object.entries(pkg[field] ?? {})) {
      if (match(name)) out.push({ field, name, range });
    }
  }
  return out;
};

const snapshotPath = join(root, 'tools/lib/host-baseline-snapshot.json');
const baselineSnapshot = existsSync(snapshotPath) ? readJson(snapshotPath) : undefined;
const safeHostExports = baselineSnapshot?.safeHostDependencyExports ?? {};

const wantKernelVersion = typeof args.dsh === 'string' ? args.dsh : undefined;
let targetKernel;
let kernelError;
try {
  targetKernel = currentKernel(wantKernelVersion);
} catch (error) {
  kernelError = error;
}
const requireKernel = args['require-kernel'] === true;
if (requireKernel && targetKernel === undefined) {
  fail('（目标内核）', `要求内核可用（--require-kernel），但无法定位目标 DSH 内核：${kernelError?.message ?? '未知错误'}（不回退离线快照版本）`);
}
const kernelBase = targetKernel === undefined ? undefined : kernelBaselines(targetKernel);
const offlineBase = baselineSnapshot?.baselines;
const targetDsh = targetKernel !== undefined
  ? targetKernel.version
  : requireKernel ? undefined : (wantKernelVersion ?? baselineSnapshot?.dshVersion);
const dshRangeExpected = targetDsh ? `^${targetDsh}` : undefined;
const cordisExpected = typeof args.cordis === 'string' ? args.cordis : (kernelBase?.cordis ?? offlineBase?.cordis ?? '^4.3.1-alpha.3');
const schemasteryExpected = typeof args.schemastery === 'string' ? args.schemastery : (kernelBase?.schemastery ?? offlineBase?.schemastery ?? '^3.21.1-alpha.3');
const cordisPluginExpected = new Set(['~1.3.0', '1.3.0']);
const CORDIS_PLUGIN_BASELINE_KEYS = {
  '@deepseek-ai/cordis-plugin-include': 'cordisInclude',
  '@deepseek-ai/cordis-plugin-loader': 'cordisLoader',
  '@deepseek-ai/cordis-plugin-group': 'cordisGroup',
};
const majorMinorOf = range => /^\D*(\d+\.\d+)/u.exec(range)?.[1];

function rootNameOf(spec) {
  const parts = spec.split('/');
  return parts.length > 2 ? `${parts[0]}/${parts[1]}` : spec;
}

function valueImportsInPackage(entry) {
  const found = new Map();
  const record = (spec, names, hasDefaultOrNamespace) => {
    const rootName = rootNameOf(spec);
    if (!rootName.startsWith('@deepseek-ai/dsh-') || rootName.startsWith('@deepseek-ai/dsh-client-')) return;
    const cur = found.get(rootName) ?? { names: new Set(), other: false };
    for (const name of names) cur.names.add(name);
    if (hasDefaultOrNamespace) cur.other = true;
    found.set(rootName, cur);
  };
  const walk = (dir) => {
    if (!existsSync(dir)) return;
    for (const item of readdirSync(dir, { withFileTypes: true })) {
      if (item.name.startsWith('.') || ['node_modules', 'lib', 'dist', 'tmp'].includes(item.name)) continue;
      const full = join(dir, item.name);
      if (item.isDirectory()) walk(full);
      else if (/\.[cm]?[jt]sx?$/u.test(item.name)) {
        const relFile = full.slice(entry.dir.length + 1);
        if (/\/(?:scripts|test|tests|__tests__)\//u.test(`/${relFile}`) || /\.(?:test|spec)\.[cm]?[jt]sx?$/u.test(item.name)) continue;
        const text = readFileSync(full, 'utf8').replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
        for (const match of text.matchAll(/\bimport\s+(?!type\b)([^;]*?)\s+from\s*['"]([^'"]+)['"]/g)) {
          const clause = match[1].trim();
          if (clause.startsWith('type ') || clause.startsWith('type{')) continue;
          const names = [];
          let other = false;
          const brace = /\{([\s\S]*)\}/u.exec(clause);
          if (brace) {
            for (const part of brace[1].split(',')) {
              const token = part.trim();
              if (!token || /^type\s/u.test(token)) continue;
              names.push(token.split(/\s+as\s+/u)[0].trim());
            }
            if (clause.slice(0, brace.index).replace(/,$/, '').trim()) other = true;
          } else other = true;
          record(match[2], names, other);
        }
        for (const match of text.matchAll(/\brequire\(\s*['"]([^'"]+)['"]\s*\)/g)) record(match[1], [], true);
        for (const match of text.matchAll(/\bimport\(\s*['"]([^'"]+)['"]/g)) record(match[1], [], true);
      }
    }
  };
  walk(entry.dir);
  return found;
}

for (const entry of packages) {
  const file = `${entry.rel}/package.json`;
  const engine = entry.pkg.engines?.dsh;
  const engineOk = typeof targetDsh === 'string' && validDshEngineRange(engine, targetDsh);
  if (targetDsh !== undefined && !engineOk) {
    fail(file, `engines.dsh 须指向目标内核 ${targetDsh ?? '（未确定目标基线）'} 的有界区间 ^${targetDsh} 或 >=${targetDsh} <下一大版本-0（不接受无上限 >= 或跨 minor 范围），现为 ${JSON.stringify(engine)}`);
  }

  const valueImports = valueImportsInPackage(entry);
  const safeValueImport = (name, usage) => {
    const safe = safeHostExports[name];
    return Array.isArray(safe) && !usage.other && usage.names.size > 0
      && [...usage.names].every(item => safe.includes(item));
  };
  for (const [name, usage] of valueImports) {
    if (usage.other || usage.names.size > 0) {
      const safe = safeValueImport(name, usage);
      const peer = entry.pkg.peerDependencies?.[name];
      const dev = entry.pkg.devDependencies?.[name];
      if (!safe && (!peer || !dev)) {
        fail(file, `源码 value import 了 ${name}（非 safe 列表）但未同时声明 peerDependencies + devDependencies（当前 peer=${peer ?? '无'}，dev=${dev ?? '无'}）`);
      }
    }
  }

  const allDecls = declaredRangesAll(entry.pkg, (name) => name.startsWith('@deepseek-ai/dsh-') || name === 'react' || name === 'react-dom' || name.startsWith('@deepseek-ai/cordis-plugin-') || name === '@deepseek-ai/cordis' || name === '@deepseek-ai/schemastery');
  for (const name of [...new Set(allDecls.map(d => d.name))]) {
    if (targetDsh === undefined) continue;
    const decls = allDecls.filter(d => d.name === name);
    if (name === '@deepseek-ai/cordis') {
      const ranges = new Set(decls.map(d => d.range));
      const hasPeer = decls.some(d => d.field === 'peerDependencies');
      const hasDev = decls.some(d => d.field === 'devDependencies');
      const badField = decls.some(d => d.field !== 'peerDependencies' && d.field !== 'devDependencies');
      if (!hasPeer || !hasDev || badField || ranges.size !== 1 || !ranges.has(cordisExpected)) {
        fail(file, `${name} 若声明须在 peerDependencies + devDependencies 且同为 ${cordisExpected}（现为 ${decls.map(d => `${d.field}=${d.range}`).join('、')}）`);
      }
      continue;
    }
    if (name === '@deepseek-ai/schemastery') {
      for (const d of decls) {
        if (d.field === 'optionalDependencies' || d.range !== schemasteryExpected) {
          fail(file, `${d.field}.${name} = ${d.range}，应为 ${schemasteryExpected}（dependencies/peerDependencies/devDependencies 且多字段同串）`);
        }
      }
      continue;
    }
    if (name === 'react' || name === 'react-dom' || name.startsWith('@deepseek-ai/dsh-client-')) {
      for (const d of decls) {
        if (d.field !== 'devDependencies') {
          fail(file, `${d.field}.${name} 只能放在 devDependencies（浏览器共享模块禁止放入 dependencies/peerDependencies/optionalDependencies 制造私有副本）`);
        } else if (name.startsWith('@deepseek-ai/dsh-client-') && d.range !== dshRangeExpected) {
          fail(file, `devDependencies.${name} = ${d.range}，应为 ${dshRangeExpected}`);
        }
      }
      continue;
    }
    if (name.startsWith('@deepseek-ai/cordis-plugin-')) {
      const baseKey = CORDIS_PLUGIN_BASELINE_KEYS[name];
      const baseRange = baseKey === undefined ? undefined : (kernelBase?.[baseKey] ?? offlineBase?.[baseKey]);
      for (const d of decls) {
        if (baseRange !== undefined && majorMinorOf(d.range) !== majorMinorOf(baseRange)) {
          fail(file, `${d.field}.${name} = ${d.range}，主/次版本须匹配内核基线 ${baseRange}`);
        } else if (baseRange === undefined && d.field === 'devDependencies' && !cordisPluginExpected.has(d.range)) {
          fail(file, `devDependencies.${name} = ${d.range}，主/次版本须匹配内核基线（~1.3.0 或 1.3.0）`);
        }
      }
      continue;
    }
    const usage = valueImports.get(name);
    const safe = usage && safeValueImport(name, usage);
    for (const d of decls) {
      if (d.field === 'dependencies' || d.field === 'optionalDependencies') {
        fail(file, `${d.field}.${name} 禁止声明非 safe 的 @deepseek-ai/dsh-* 包（制造私有副本；应放 peerDependencies+devDependencies 或仅 devDependencies）`);
        continue;
      }
      if (d.field === 'devDependencies' && SOURCE_PATCHED_DEV_DEPENDENCIES.has(name) && d.range === targetDsh) continue;
      if (d.range !== dshRangeExpected) {
        fail(file, `${d.field}.${name} = ${d.range}，应统一写 ${dshRangeExpected}（例外源码补丁包 ${[...SOURCE_PATCHED_DEV_DEPENDENCIES].join('、')} 仅 devDependencies 可写精确版本）`);
      }
    }
    if (usage && !safe && !SOURCE_PATCHED_DEV_DEPENDENCIES.has(name)) {
      if (entry.pkg.peerDependencies?.[name] !== dshRangeExpected || entry.pkg.devDependencies?.[name] !== dshRangeExpected) {
        fail(file, `${name} 在源码中被 value import 且不在 safe 列表：须同时声明 peerDependencies + devDependencies 且同为 ${dshRangeExpected}`);
      }
    }
  }
}

for (const entry of packages) {
  if (typeof entry.pkg.license !== 'string' || entry.pkg.license === '') {
    fail(`${entry.rel}/package.json`, '缺 license 字段；许可只由这个字段声明');
  }
  for (const file of readdirSync(entry.dir)) {
    if (/^LICEN[CS]E/i.test(file)) {
      fail(`${entry.rel}/${file}`, '仓库各层目录不附带许可文书，删掉它（许可只在 package.json 的 license 字段）');
    }
  }
}
for (const file of readdirSync(root)) {
  if (/^LICEN[CS]E/i.test(file)) fail(file, '仓库根不附带许可文书，删掉它（许可只在各包 package.json 的 license 字段）');
}

const rootPkgPath = join(root, 'package.json');
if (existsSync(rootPkgPath)) {
  const rootPkg = readJson(rootPkgPath);
  if (hasDependencies(rootPkg)) {
    fail('package.json', '仓库根 package.json 必须保持零依赖，依赖安装留在各自包目录');
  }
}

function checkGitignoreSymlinkRule(filePath) {
  if (!existsSync(filePath)) return;
  for (const [index, raw] of readFileSync(filePath, 'utf8').split('\n').entries()) {
    const line = raw.replace(/#.*$/, '').trim();
    if (/^\/?node_modules\/$/.test(line)) {
      fail(`${rel(filePath)}:${index + 1}`, '写成 node_modules（不要带尾斜杠），否则 Git 不会忽略 worktree 的依赖软链接');
    }
  }
}
checkGitignoreSymlinkRule(join(root, '.gitignore'));

function isCoveredByFiles(patterns, relPath) {
  const target = relPath.replace(/^\.\//, '');
  for (const raw of patterns ?? []) {
    if (typeof raw !== 'string' || raw.startsWith('!')) continue;
    const pat = raw.replace(/^\.\//, '').replace(/\/+$/, '');
    if (pat === target || target.startsWith(`${pat}/`)) return true;
    const prefix = pat.replace(/\/\*\*.*$/, '').replace(/\/\*[^]*$/, '');
    if (prefix && (target === prefix || target.startsWith(`${prefix}/`))) return true;
  }
  return false;
}

function h2Headings(markdown) {
  const headings = [];
  let fence = false;
  for (const line of markdown.split('\n')) {
    if (/^\s*```/.test(line)) {
      fence = !fence;
      continue;
    }
    if (!fence && /^##\s+/.test(line)) headings.push(line.trim());
  }
  return headings;
}

function hasRootBareInsertRow(patchText, packageName) {
  const lines = patchText.split('\n');
  let inRootInsert = false;
  for (const raw of lines) {
    const line = raw.replace(/#.*$/, '');
    if (/^-\s+insert:\s*$/.test(line.trimEnd())) {
      inRootInsert = true;
      continue;
    }
    if (line.trim() !== '' && !/^\s/.test(line)) {
      inRootInsert = false;
      continue;
    }
    if (!inRootInsert) continue;
    const match = /^\s{4,8}name:\s*(?:'([^']+)'|"([^"]+)"|(\S+))\s*$/.exec(line);
    if (match && (match[1] ?? match[2] ?? match[3]) === packageName) return true;
  }
  return false;
}

function clientExportPath(pkg) {
  const exported = pkg.exports?.['./client'];
  return typeof exported === 'string' ? exported : exported?.default;
}

function checkWebClientManifest(entry) {
  const client = entry.pkg.dsh.client;
  const file = `${entry.rel}/package.json`;
  if (!isRecord(client)) {
    fail(file, 'dsh.client 要写成对象');
    return;
  }
  if (client.platform !== 'web') fail(file, 'dsh.client.platform 要写成 web，才能进入 Web 客户端清单');
  for (const field of ['inject', 'external']) {
    const value = client[field];
    if (value !== undefined && (!Array.isArray(value) || value.some((item) => typeof item !== 'string'))) {
      fail(file, `dsh.client.${field} 要写成字符串数组`);
    }
  }
  if (client.immediately !== undefined && typeof client.immediately !== 'boolean') {
    fail(file, 'dsh.client.immediately 要写成布尔值');
  }
}

for (const entry of packages) {
  checkGitignoreSymlinkRule(join(entry.dir, '.gitignore'));
  if (existsSync(join(entry.dir, 'tmp'))) {
    fail(`${entry.rel}/tmp`, '包目录内不要建 tmp/；临时文件统一落仓库根 tmp/');
  }
  const checkScript = entry.pkg.scripts?.check;
  if (typeof checkScript !== 'string' || checkScript.trim() === '') {
    fail(`${entry.rel}/package.json`, '缺 scripts.check；每个现役包都要配包级检查入口');
  }
  const gitignore = existsSync(join(entry.dir, '.gitignore')) ? readFileSync(join(entry.dir, '.gitignore'), 'utf8') : '';
  const ignored = new Set(
    gitignore.split('\n')
      .map((line) => line.replace(/#.*$/, '').trim().replace(/^\//, '').replace(/\/$/, ''))
      .filter((line) => line !== ''),
  );
  for (const pattern of entry.pkg.files ?? []) {
    const probe = pattern.replace(/\/\*\*.*$/, '').replace(/\/\*[^]*$/, '').replace(/\/$/, '');
    if (probe === '' || ignored.has(probe)) continue;
    if (!existsSync(join(entry.dir, probe))) {
      fail(`${entry.rel}/package.json`, `files 里的 ${pattern} 在目录里不存在（删条目或补文件，清单只写还存在的）`);
    }
  }
  const patch = entry.pkg.dsh?.bundle?.patch;
  const patchFiles = Array.isArray(patch) ? patch : typeof patch === 'string' && patch !== '' ? [patch] : [];
  if (patchFiles.length === 0) {
    fail(`${entry.rel}/package.json`, '缺 dsh.bundle.patch 声明（插件写 ./cordis.patch.yml，preset 写 ./<id>.patch.yml）');
  }
  for (const file of patchFiles) {
    if (!existsSync(join(entry.dir, file))) {
      fail(`${entry.rel}/package.json`, `dsh.bundle.patch 指的 ${file} 不存在`);
    }
  }
  if (typeof entry.pkg.scripts?.build === 'string' && existsSync(join(entry.dir, 'src'))) {
    if (typeof entry.pkg.scripts?.typecheck !== 'string' || entry.pkg.scripts.typecheck.trim() === '') {
      fail(`${entry.rel}/package.json`, '有 build 和 src/ 的包要声明 scripts.typecheck');
    } else if (typeof checkScript === 'string' && !/\btypecheck\b/.test(checkScript)) {
      fail(`${entry.rel}/package.json`, 'scripts.check 要包含 typecheck');
    }
    if (!isCoveredByFiles(entry.pkg.files, 'lib/index.js')) {
      fail(`${entry.rel}/package.json`, 'files 要包含构建产物目录 lib');
    }
    if (!ignored.has('lib')) {
      fail(`${entry.rel}/.gitignore`, '有 build 和 src/ 的包要在 .gitignore 忽略 lib');
    }
    if (existsSync(join(root, '.git'))) {
      try {
        const trackedLib = execFileSync('git', ['ls-files', '--', `${entry.rel}/lib`], { cwd: root, encoding: 'utf8' }).trim();
        if (trackedLib !== '') {
          fail(`${entry.rel}/lib`, `构建产物不应入 Git：${trackedLib.split('\n')[0]}`);
        }
      } catch {
      }
    }
  }
  if (entry.kind === 'plugin' && entry.pkg.dsh?.client !== undefined) {
    checkWebClientManifest(entry);
    const clientEntry = clientExportPath(entry.pkg);
    if (typeof clientEntry !== 'string' || clientEntry.trim() === '') {
      fail(`${entry.rel}/package.json`, '声明了 dsh.client，exports 要导出 ./client');
    }
    const patchPath = patchFiles[0] === undefined ? undefined : join(entry.dir, patchFiles[0]);
    if (patchPath !== undefined && existsSync(patchPath)) {
      const patchText = readFileSync(patchPath, 'utf8');
      if (!hasRootBareInsertRow(patchText, entry.name)) {
        fail(rel(patchPath), `带 dsh.client 的包要用一条根层 insert 行以裸包名 ${entry.name} 同时承载宿主与浏览器半边`);
      }
    }
  }
  if (entry.kind === 'plugin' && existsSync(join(entry.dir, 'scripts'))) {
    for (const file of readdirSync(join(entry.dir, 'scripts'))) {
      if (!file.endsWith('.mjs')) continue;
      const scriptPath = join(entry.dir, 'scripts', file);
      const lines = readFileSync(scriptPath, 'utf8').split('\n');
      let summaryLine = -1;
      let teardownLine = -1;
      for (const [index, line] of lines.entries()) {
        if (/^console\.log\(.*passed/.test(line)) summaryLine = index;
        if (/^(?:container\.remove\(\)|act\(\(\) => \{\s*viewRoot\.unmount\(\))/.test(line)) teardownLine = index;
      }
      for (const [index, line] of lines.entries()) {
        if (!/^(?:await\s+)?test\s*\(/.test(line)) continue;
        if (summaryLine !== -1 && index > summaryLine) {
          fail(`${entry.rel}/scripts/${file}:${index + 1}`, `test() 写在汇总打印（第 ${summaryLine + 1} 行）之后，不会被计入通过数`);
        }
        if (teardownLine !== -1 && index > teardownLine) {
          fail(`${entry.rel}/scripts/${file}:${index + 1}`, `test() 写在顶层清理（第 ${teardownLine + 1} 行）之后，会在已卸载 DOM 上运行`);
        }
      }
    }
  }
  if (entry.kind === 'plugin' && Array.isArray(entry.pkg.files)) {
    try {
      for (const { locale, detail, image } of pluginDetails(entry.dir)) {
        for (const asset of [locale, detail, image].filter(Boolean)) {
          if (!isCoveredByFiles(entry.pkg.files, asset)) {
            fail(`${entry.rel}/package.json`, `files 漏掉了声明的详情资源 ${asset}`);
          }
        }
      }
    } catch (error) {
      if (!(error instanceof DetailValidationError)) throw error;
    }
  }
}

for (const entry of packages) {
  const path = join(entry.dir, 'README.md');
  if (!existsSync(path)) {
    fail(entry.rel, '缺 README.md');
    continue;
  }
  const text = readFileSync(path, 'utf8');
  const heading = /^#\s+(.+?)\s*$/m.exec(text)?.[1];
  const expected = entry.kind === 'plugin' ? entry.name : entry.rel.split('/')[1];
  const head = heading?.split(/\s+|[—–]/)[0];
  if (head !== expected) {
    fail(`${entry.rel}/README.md`, `一级标题要以 ${expected} 开头（现为 ${JSON.stringify(heading ?? '')}）`);
  }
  const plugin = entry.kind === 'plugin';
  const sections = plugin
    ? ['## 概述', '## 安装与开关', '## 配置', '## 实现', '## 模型体验', '## 限制', '## 验证']
    : ['## 功能', '## 特性', '## 安装'];
  const actualH2 = h2Headings(text);
  const missingSections = sections.filter((section) => !actualH2.includes(section));
  for (const section of missingSections) {
    fail(`${entry.rel}/README.md`, plugin
      ? `缺「${section}」一节（插件 README 是固定七节：概述 / 安装与开关 / 配置 / 实现 / 模型体验 / 限制 / 验证）`
      : `缺「${section}」一节（preset README 是固定三节：功能 / 特性 / 安装）`);
  }
  if (missingSections.length === 0) {
    if (plugin) {
      const allowedH2 = actualH2.at(-1) === '## 上游' ? [...sections, '## 上游'] : sections;
      if (actualH2.length !== allowedH2.length || actualH2.some((h, i) => h !== allowedH2[i])) {
        fail(`${entry.rel}/README.md`, `二级标题顺序或集合不符：期望 ${allowedH2.join(' → ')}，现为 ${actualH2.join(' → ')}`);
      }
    } else {
      if (actualH2.length !== sections.length || actualH2.some((h, i) => h !== sections[i])) {
        fail(`${entry.rel}/README.md`, `preset README 只设「功能 / 特性 / 安装」三节且按序排列（现为 ${actualH2.join(' → ')}）`);
      }
      if (!existsSync(join(entry.dir, 'DETAILS.md'))) {
        fail(entry.rel, 'preset 缺 DETAILS.md（详细组成与差异放同目录 DETAILS.md）');
      } else {
        if (!text.includes('DETAILS.md')) {
          fail(`${entry.rel}/README.md`, 'preset README 要链接同目录的 DETAILS.md');
        }
        if (Array.isArray(entry.pkg.files) && !isCoveredByFiles(entry.pkg.files, 'DETAILS.md')) {
          fail(`${entry.rel}/package.json`, 'files 要包含 DETAILS.md');
        }
      }
    }
  }
  const installHeading = plugin ? '## 安装与开关' : '## 安装';
  const install = text.slice(text.indexOf(installHeading));
  if (!install.includes(`add ${entry.name}`)) {
    fail(`${entry.rel}/README.md`, `「${installHeading}」里要给 dsh plugin --profile web add ${entry.name}`);
  }
}

const rootReadme = readFileSync(join(root, 'README.md'), 'utf8');
for (const entry of packages) {
  if (!rootReadme.includes(`./${entry.rel}`)) {
    fail('README.md', `没有指向 ${entry.rel} 的行；新增包要并进插件表 / preset 表`);
  }
}
for (const match of rootReadme.matchAll(/\]\(\.\/((?:plugins|presets)\/[^)#\s]+)\)/g)) {
  const target = match[1].replace(/\/$/, '');
  if (!existsSync(join(root, target))) {
    fail('README.md', `链接指向不存在的目录：./${target}`);
  }
}
const tbodyMatch = /<tbody>([\s\S]*?)<\/tbody>/u.exec(rootReadme);
if (tbodyMatch) {
  const trs = [...tbodyMatch[1].matchAll(/<tr>([\s\S]*?)<\/tr>/gu)];
  const tablePlugins = [];
  let carry = 0;
  for (const [rowIndex, [, tr]] of trs.entries()) {
    const tds = [...tr.matchAll(/<td(?:\s+rowspan="(\d+)")?>/gu)];
    const cols = tds.length + (carry > 0 ? 1 : 0);
    if (cols !== 4) {
      fail('README.md', `插件表第 ${rowIndex + 1} 行列数为 ${cols}（期望 4 列，请核对 rowspan）`);
    }
    if (carry > 0) carry -= 1;
    for (const [, span] of tds) {
      if (span !== undefined) {
        const n = Number(span);
        if (!Number.isInteger(n) || n < 1) {
          fail('README.md', `插件表第 ${rowIndex + 1} 行 rowspan="${span}" 无效`);
        } else {
          carry += n - 1;
        }
      }
    }
    for (const link of tr.matchAll(/href="\.\/(plugins\/[^"#\s]+)"/gu)) {
      const relDir = link[1].replace(/\/$/, '');
      tablePlugins.push(relDir);
      if (!existsSync(join(root, relDir))) {
        fail('README.md', `插件表链接指向不存在的目录：./${relDir}`);
      } else {
        const pkgEntry = pluginPackages.find((p) => p.rel === relDir);
        if (pkgEntry && !tr.includes(`dsh plugin --profile web add ${pkgEntry.name}`)) {
          fail('README.md', `插件表 ${relDir} 行缺安装命令 dsh plugin --profile web add ${pkgEntry.name}`);
        }
      }
    }
  }
  if (carry !== 0) {
    fail('README.md', `插件表 rowspan 总行数超出实际行数 ${carry} 行`);
  }
  const seenTablePlugins = new Set();
  for (const relDir of tablePlugins) {
    if (seenTablePlugins.has(relDir)) fail('README.md', `插件表重复列出 ${relDir}`);
    seenTablePlugins.add(relDir);
  }
  for (const entry of pluginPackages) {
    if (!seenTablePlugins.has(entry.rel)) {
      fail('README.md', `插件表 <tbody> 漏掉了现役插件 ${entry.rel}`);
    }
  }
} else if (pluginPackages.length > 0 && /<table\b/u.test(rootReadme)) {
  fail('README.md', '插件表缺 <tbody>');
}

const registry = loadCopies(root);
const copiesPath = registry.path;
const copies = registry.copies;
const orderById = new Map();
for (const copy of copies) {
  if (typeof copy.id === 'string') orderById.set(copy.id, copy.order);
}
const declaredOrders = new Map();
for (const entry of presetPackages) {
  const id = entry.rel.split('/')[1];
  const patchPath = join(entry.dir, `${id}.patch.yml`);
  if (!existsSync(patchPath)) {
    fail(entry.rel, `缺 ${id}.patch.yml（preset 由 <id>.patch.yml 声明）`);
    continue;
  }
  const order = /^\s*order:\s*(\d+)\s*$/m.exec(readFileSync(patchPath, 'utf8'))?.[1];
  if (order === undefined) {
    fail(`${rel(patchPath)}`, 'config.order 没有写；取值登记在 tools/lib/preset-copies.json 的 order 字段');
    continue;
  }
  const patchOrder = Number(order);
  declaredOrders.set(id, patchOrder);
  const registeredOrder = orderById.get(id);
  if (!Number.isInteger(registeredOrder) || registeredOrder !== patchOrder) {
    fail('tools/lib/preset-copies.json', `preset ${id} 的 order 登记与 ${id}.patch.yml 不一致：登记 ${registeredOrder ?? '（缺 order 字段）'}，patch ${patchOrder}`);
  }
}
for (const copy of copies) {
  if (typeof copy.id === 'string' && !declaredOrders.has(copy.id)) {
    fail('tools/lib/preset-copies.json', `登记项 ${copy.id} 在 presets/ 下没有对应目录（退役后请删除该登记项）`);
  }
}
const seenOrders = new Map();
for (const [id, order] of declaredOrders) {
  if (seenOrders.has(order)) {
    fail('tools/lib/preset-copies.json', `order ${order} 被 ${seenOrders.get(order)} 与 ${id} 同时占用`);
  }
  seenOrders.set(order, id);
}

const localProfiles = profiles(dshHome()).filter((profile) => profile.name === DEV_PROFILE);
for (const profile of localProfiles) {
  for (const entry of packages) {
    const state = devCopyState(profile.dir, entry.name);
    if (state.state === 'missing') continue;
    if (state.state === 'materialized') {
      fail(
        `${rel(profile.dir)}/node_modules/@lynn123411/${entry.name.split('/')[1]}`,
        `开发副本被物化成实体副本（${state.version ?? '版本不明'}）；跑 node tools/dev-link.mjs --write 连回仓库`,
      );
      continue;
    }
    if (state.state === 'dangling') {
      fail(
        `${rel(profile.dir)}/node_modules/@lynn123411/${entry.name.split('/')[1]}`,
        `软链断了（${state.target}）——这个 profile 装载时解析不到它；跑 node tools/dev-link.mjs --write 重连`,
      );
      continue;
    }
    if (state.version !== entry.pkg.version) {
      fail(
        `${rel(profile.dir)}/node_modules/@lynn123411/${entry.name.split('/')[1]}`,
        `软链读到的版本 ${state.version} 与仓库 ${entry.pkg.version} 不一致（软链指到了别处？）`,
      );
    }
  }
}

const NUMBER_LITERAL = /(^|[^\w./:-])(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?)/g;
const KERNEL_CONTEXT = /内核|[dD][sS][hH]|engines/;
const PROSE_FACE = /\.(md|yml|yaml)$/;
const LITERAL_IGNORED_DIRS = new Set(['.git', 'node_modules', 'lib', 'dist', 'tmp', 'skills', 'upstream']);
const LITERAL_IGNORED_FILES = new Set(['pnpm-lock.yaml', 'upstream-lock.json']);
const literalExempt = new Map([
  ['tools/dsh-env.mjs', '用法示例要给出 --dsh <版本> 的形状，不是现状声明'],
  ['tools/dsh-baseline.mjs', '同上'],
]);
function literalFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || LITERAL_IGNORED_DIRS.has(entry.name) || LITERAL_IGNORED_FILES.has(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...literalFiles(path));
      continue;
    }
    if (/\.(md|mjs|js|ts|tsx|jsx|yml|yaml)$/.test(entry.name) && !entry.name.startsWith('DETAILS')) out.push(path);
  }
  return out;
}
for (const entry of packages) {
  const engine = entry.pkg.engines?.dsh;
  const expected = declaredVersionOfRange(engine);
  if (!expected) continue;
  for (const path of literalFiles(entry.dir)) {
    const repoPath = rel(path);
    if (literalExempt.has(repoPath)) continue;
    let upstreamSection = false;
    for (const [index, line] of readFileSync(path, 'utf8').split('\n').entries()) {
      if (PROSE_FACE.test(path)) {
        if (/^##\s+上游\s*$/.test(line.trim())) { upstreamSection = true; continue; }
        if (upstreamSection && /^##\s/.test(line)) upstreamSection = false;
        if (upstreamSection) continue;
      }
      if (!PROSE_FACE.test(path) && !KERNEL_CONTEXT.test(line)) continue;
      const seenVersions = new Set();
      for (const match of line.matchAll(NUMBER_LITERAL)) {
        if (match[2] === expected || seenVersions.has(match[2])) continue;
        seenVersions.add(match[2]);
        if (!match[2].includes('-') && versionInRange(match[2], engine)) continue;
        fail(
          `${repoPath}:${index + 1}`,
          `写着内核版本 ${match[2]}，不在本包 engines.dsh（${engine}）范围内——冒烟与自检都要跟到当前内核；历史实测记录不进文档，那里不查`,
        );
      }
    }
  }
}

const rootKernelRanges = new Set(packages.map(({ pkg }) => pkg.engines?.dsh).filter((range) => typeof range === 'string'));
const rootDeclaredVersions = new Set([...rootKernelRanges].map(declaredVersionOfRange).filter(Boolean));
if (rootKernelRanges.size > 0) {
  const rootDocsDir = join(root, 'docs');
  const rootDocs = [join(root, 'README.md'), join(root, 'AGENTS.md'), ...(existsSync(rootDocsDir) ? literalFiles(rootDocsDir) : [])];
  for (const path of rootDocs) {
    if (!existsSync(path)) continue;
    const repoPath = rel(path);
    for (const [index, line] of readFileSync(path, 'utf8').split('\n').entries()) {
      if (!KERNEL_CONTEXT.test(line)) continue;
      const seenVersions = new Set();
      for (const match of line.matchAll(NUMBER_LITERAL)) {
        if (rootDeclaredVersions.has(match[2]) || seenVersions.has(match[2])) continue;
        seenVersions.add(match[2]);
        if (!match[2].includes('-') && [...rootKernelRanges].some(range => versionInRange(match[2], range))) continue;
        fail(repoPath + ':' + (index + 1), '写着内核版本 ' + match[2] + '，与包 engines.dsh（' + [...rootKernelRanges].join('、') + '）对不上——文档的版本声明也要跟当前内核');
      }
    }
  }
}

const REFERENCE_SCANNED_DIRS = new Set(['node_modules', 'lib', 'dist', 'tmp', '.git', 'skills', 'upstream', 'archive']);
const REFERENCE_FILES = /\.(md|mjs|js|ts|tsx|jsx|json|ya?ml)$/;
const notAPath = (line, end) => /[<>*{}./]/.test(line[end] ?? ' ');

function referenceFiles() {
  const out = [];
  const walk = (dir, depth) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith('.') && entry.name !== '.gitignore') continue;
      if (REFERENCE_SCANNED_DIRS.has(entry.name)) continue;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (depth < 6) walk(path, depth + 1);
        continue;
      }
      if (REFERENCE_FILES.test(entry.name) || entry.name === '.gitignore') out.push(path);
    }
  };
  for (const top of ['docs', 'tools', 'scripts', 'plugins', 'presets']) {
    if (existsSync(join(root, top))) walk(join(root, top), 0);
  }
  for (const file of ['README.md', 'AGENTS.md', 'package.json', '.gitignore']) {
    if (existsSync(join(root, file))) out.push(join(root, file));
  }
  return out;
}

const archivedNames = new Map();
for (const top of ['archive/plugins', 'archive/presets']) {
  const base = join(root, top);
  if (!existsSync(base)) continue;
  for (const entry of readdirSync(base, { withFileTypes: true })) {
    const archivedAt = `${top}/${entry.name}`;
    let slug = entry.name;
    let name;
    if (entry.isDirectory()) {
      const pkgPath = join(base, slug, 'package.json');
      if (existsSync(pkgPath)) name = readJson(pkgPath).name;
    } else if (entry.isFile() && slug.endsWith('.tar.gz')) {
      slug = slug.slice(0, -'.tar.gz'.length);
      const manifest = execFileSync('tar', ['-xOzf', join(base, entry.name), `${slug}/package.json`], { encoding: 'utf8' });
      name = JSON.parse(manifest).name;
    } else {
      continue;
    }
    if (typeof name === 'string') archivedNames.set(name, archivedAt);
    archivedNames.set(slug, archivedAt);
  }
}
function nameHits(line) {
  const taken = [];
  const out = [];
  for (const [name, archivedAt] of [...archivedNames].sort((a, b) => b[0].length - a[0].length)) {
    let from = 0;
    for (;;) {
      const at = line.indexOf(name, from);
      if (at === -1) break;
      from = at + name.length;
      const before = line[at - 1] ?? '';
      const after = line[at + name.length] ?? '';
      if (/[\w-]/.test(before) || /[\w-]/.test(after)) continue;
      if (taken.some(([start, end]) => at < end && at + name.length > start)) continue;
      taken.push([at, at + name.length]);
      out.push({ name, archivedAt });
    }
  }
  return out;
}
if (archivedNames.size > 0) {
  for (const path of referenceFiles()) {
    const repoPath = rel(path);
    for (const [index, line] of readFileSync(path, 'utf8').split('\n').entries()) {
      for (const hit of nameHits(line)) {
        fail(
          `${repoPath}:${index + 1}`,
          `提到已归档的 ${hit.name}（现在在 ${hit.archivedAt}）；这里改指仍在维护的包，或删掉这句话`,
        );
      }
      for (const match of line.matchAll(/(?<![\w./-])(plugins|presets)\/([a-z0-9][a-z0-9-]*)/g)) {
        if (notAPath(line, match.index + match[0].length)) continue;
        if (!existsSync(join(root, match[1], match[2]))) {
          fail(`${repoPath}:${index + 1}`, `指向的 ${match[1]}/${match[2]} 不存在（归档了就把示例改指仍在维护的包）`);
        }
      }
    }
  }
}

if (!existsSync(copiesPath)) {
  fail('tools/lib/preset-copies.json', '缺这份抄本与 order 登记表：每个 preset 都要在 copies 数组中登记 id、order 与 official');
} else {
  const known = new Set(copies.map((copy) => copy.id));
  for (const entry of presetPackages) {
    const id = entry.rel.split('/')[1];
    if (!known.has(id)) {
      fail('tools/lib/preset-copies.json', `presets/${id} 没有登记——抄自官方就登记 official 与 order，自写把 official 写成 null`);
    }
  }
  const kernel = targetKernel;
  if (kernel === undefined && kernelError !== undefined && !quiet && !requireKernel) {
    console.log(`assert-ledger: 跳过抄本比对（${kernelError.message}）`);
  }
  if (kernel !== undefined) {
    const presetsDir = kernelPresetsDir(kernel);
    if (presetsDir === undefined) {
      fail('（抄本）', `内核 ${kernel.version} 里没有 @deepseek-ai/dsh-web-app，抄本无从比对`);
    } else {
      let maxOfficialOrder = 0;
      for (const file of readdirSync(presetsDir).filter((name) => name.endsWith('.patch.yml'))) {
        const orderMatch = /^\s*order:\s*(\d+)\s*$/m.exec(readFileSync(join(presetsDir, file), 'utf8'));
        if (orderMatch) maxOfficialOrder = Math.max(maxOfficialOrder, Number(orderMatch[1]));
      }
      for (const [id, order] of declaredOrders) {
        if (order <= maxOfficialOrder) {
          fail(`presets/${id}/${id}.patch.yml`, `自有 preset 的 order=${order} 必须大于官方 preset 最大值 ${maxOfficialOrder}`);
        }
      }
    }
    for (const copy of copies) {
      if (copy.official === null) continue;
      if (presetsDir === undefined) continue;
      const officialPath = join(presetsDir, `${copy.official}.patch.yml`);
      const localPath = join(root, 'presets', copy.id, `${copy.id}.patch.yml`);
      if (!existsSync(officialPath)) {
        fail(`presets/${copy.id}/${copy.id}.patch.yml`, `内核 ${kernel.version} 里没有官方 ${copy.official}.patch.yml`);
        continue;
      }
      if (!existsSync(localPath)) {
        fail(`presets/${copy.id}`, `登记表里有这个抄本，但 ${copy.id}.patch.yml 不在目录里`);
        continue;
      }
      const official = normalize(readFileSync(officialPath, 'utf8'), copy, false);
      const local = normalize(readFileSync(localPath, 'utf8'), copy);
      const diff = firstDifference(official, local);
      if (diff !== undefined) {
        fail(
          `presets/${copy.id}/${copy.id}.patch.yml`,
          `与内核 ${kernel.version} 的官方 ${copy.official}.patch.yml 不一致（归一后第 ${diff.line} 行）\n      官方：${diff.expected}\n      抄本：${diff.actual}\n      官方动了就重抄（node tools/preset-copy.mjs ${copy.id} --recopy）；确实要保留的差异登记到 tools/lib/preset-copies.json`,
        );
      }
    }
  }
}

const toolScope = typeof args['tool-packages'] === 'string' ? new Set(args['tool-packages'].split(',')) : undefined;
for (const entry of args['source-only'] ? [] : pluginPackages) {
  if (toolScope !== undefined && !toolScope.has(entry.rel)) continue;
  const bundle = entry.pkg.main ?? 'lib/index.js';
  const bundlePath = join(entry.dir, bundle);
  if (typeof entry.pkg.scripts?.build === 'string' && existsSync(join(entry.dir, 'src')) && existsSync(bundlePath)) {
    const bundleText = readFileSync(bundlePath, 'utf8');
    if (/\bclass Context\b/.test(bundleText) && /@deepseek-ai\/cordis|Cordis/.test(bundleText)) {
      fail(`${entry.rel}/${bundle}`, '宿主产物把 @deepseek-ai/cordis 打进包内了；请保持 @deepseek-ai/cordis 为 external');
    }
  }
  if (entry.pkg.dsh?.client !== undefined) {
    const clientRel = clientExportPath(entry.pkg);
    if (typeof clientRel === 'string' && clientRel.trim() !== '') {
      const clientPath = join(entry.dir, clientRel);
      if (!statSync(clientPath, { throwIfNoEntry: false })?.isFile()) {
        fail(`${entry.rel}/package.json`, `exports["./client"] 指向的浏览器入口文件不存在：${clientRel}；先运行包级 pnpm check`);
      } else {
        const clientText = readFileSync(clientPath, 'utf8');
        if (!clientText.includes('window.__ModuleLoader__.load') || !clientText.includes(entry.name)) {
          fail(`${entry.rel}/${clientRel.replace(/^\.\//, '')}`, `浏览器入口须通过 window.__ModuleLoader__.load 以 ${entry.name} 自注册`);
        }
      }
    }
  }
        const claims = documentedTools(entry, fail);
  if (claims.length === 0) continue;
  let definitions;
  try {
    definitions = await registeredTools(bundlePath);
  } catch (error) {
    for (const claim of claims) fail(claim.file, `无法读取 ${claim.tool} 的定义（${bundle}）：${error.message}`);
    continue;
  }
  for (const claim of claims) {
    try {
      const shape = toolShapeOf(definitions, claim.tool);
      if (claim.fields !== shape.fields || claim.descriptions !== shape.descriptions) {
        fail(
          claim.file,
          `${claim.tool} 写的「${claim.raw}」与实际注册不符：实际是 ${shape.fields} 个字段、${shape.descriptions} 条描述`,
        );
      }
    } catch (error) {
      fail(claim.file, `无法读取 ${claim.tool} 的定义（${bundle}）：${error.message}`);
    }
  }
}

const PNPM_PIN = /^pnpm@\d+\.\d+\.\d+$/;
const pins = new Set();
for (const entry of packages) {
  const pin = entry.pkg.packageManager;
  if (typeof pin !== 'string' || !PNPM_PIN.test(pin)) {
    fail(
      `${entry.rel}/package.json`,
      '缺 packageManager（写成 pnpm@<版本>）——全仓各包必须固定同一个 pnpm 版本',
    );
  } else {
    pins.add(pin);
  }
  const workspacePath = join(entry.dir, 'pnpm-workspace.yaml');
  if (!hasDependencies(entry.pkg)) {
    if (existsSync(workspacePath)) {
      fail(`${entry.rel}/pnpm-workspace.yaml`, '零依赖包不要放 pnpm-workspace.yaml');
    }
    continue;
  }
  if (!existsSync(workspacePath)) {
    fail(
      `${entry.rel}/pnpm-workspace.yaml`,
      '缺 pnpm-workspace.yaml：请添加 minimumReleaseAgeExclude: ["@deepseek-ai/*"]（若含 esbuild 再加 allowBuilds: { esbuild: true }）',
    );
    continue;
  }
  const text = readFileSync(workspacePath, 'utf8');
  if (!/^minimumReleaseAgeExclude:\s*$/m.test(text) || !/^\s*-\s*["']?@deepseek-ai\/\*["']?\s*$/m.test(text)) {
    fail(
      `${entry.rel}/pnpm-workspace.yaml`,
      'minimumReleaseAgeExclude 下要有一行 - "@deepseek-ai/*"：升版当天就要装内核的 alpha 版本，24 小时最低发布年龄会拦住它',
    );
  }
  const declared = { ...entry.pkg.dependencies, ...entry.pkg.devDependencies };
  if (declared.esbuild !== undefined && (!/^allowBuilds:\s*$/m.test(text) || !/^\s+esbuild:\s*true\s*$/m.test(text))) {
    fail(
      `${entry.rel}/pnpm-workspace.yaml`,
      '声明了 esbuild，allowBuilds 里要写 esbuild: true——未登记的构建脚本在干净环境不会执行',
    );
  }
}
if (pins.size > 1) {
  fail('package.json', `packageManager 各包不一致（${[...pins].sort().join('、')}）：全仓钉同一个 pnpm 版本`);
}

for (const entry of packages) {
  if (!entry.pkg.name.startsWith('@')) continue;
  if (entry.pkg.publishConfig?.access !== 'public') {
    fail(
      `${entry.rel}/package.json`,
      '缺 publishConfig.access: "public"——scoped 包必须公开声明才能发布到 npm',
    );
  }
}

  return { findings, status: findings.length === 0 ? 0 : 1, packages, localProfiles, quiet };
}

export function ledgerFailureText(findings) {
  const lines = [`assert-ledger: ${findings.length} 处不一致`];
  for (const finding of findings) {
    lines.push(`  ${finding.file}`);
    for (const line of finding.message.split('\n')) lines.push(`    ${line}`);
  }
  return lines.join('\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const result = await runLedger({ argv: process.argv.slice(2) });
  if (result.status === 0) {
    if (!result.quiet) {
      console.log(`assert-ledger: ok（${result.packages.length} 个包；开发副本 ${result.localProfiles.length} 个 profile）`);
    }
  } else {
    console.error(ledgerFailureText(result.findings));
    process.exitCode = 1;
  }
}
