#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { firstDifference, loadCopies, normalize } from '../../tools/lib/preset-copies.mjs';
import {
  DEV_PROFILE,
  currentKernel,
  declaredRanges,
  devCopyState,
  dshHome,
  kernelPresetsDir,
  listPackages,
  profiles,
  readJson,
  repoRoot,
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

function documentedTools(entry) {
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

async function registeredTools(bundle) {
  if (!existsSync(bundle)) throw new Error('缺构建产物，请先在包目录运行 pnpm check');
  const plugin = await import(pathToFileURL(bundle).href);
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

const args = parseArgs(process.argv.slice(2));
const root = repoRoot(resolve(join(import.meta.dirname, '..')));
const quiet = args.quiet === true;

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

for (const entry of packages) {
  const engine = entry.pkg.engines?.dsh;
  if (typeof engine !== 'string' || !/^>=\d/.test(engine)) {
    fail(`${entry.rel}/package.json`, `engines.dsh 要写成 >=<当前内核版本> 的 SemVer 范围（现为 ${JSON.stringify(engine)}）`);
    continue;
  }
  for (const decl of declaredRanges(entry.pkg, (name) => name.startsWith('@deepseek-ai/dsh-'))) {
    if (decl.range !== engine) {
      fail(
        `${entry.rel}/package.json`,
        `${decl.field}.${decl.name} = ${decl.range}，与 engines.dsh ${engine} 不同串（两边要同一个范围字符串）`,
      );
    }
  }
}

for (const base of ['@deepseek-ai/cordis', '@deepseek-ai/schemastery']) {
  const rangesByKernel = new Map();
  for (const entry of packages) {
    const decls = declaredRanges(entry.pkg, (name) => name === base);
    if (decls.length === 0) continue;
    const engine = entry.pkg.engines?.dsh;
    const seen = rangesByKernel.get(engine) ?? new Map();
    rangesByKernel.set(engine, seen);
    const ranges = new Set(decls.map((decl) => decl.range));
    for (const decl of decls) {
      if (!decl.range.startsWith('^')) {
        fail(
          `${entry.rel}/package.json`,
          `${decl.field}.${base} = ${decl.range} 写死了精确版本；这是独立基线，要按现值写区间（^<版本>）`,
        );
      }
      if (!seen.has(decl.range)) seen.set(decl.range, []);
      seen.get(decl.range).push(`${entry.rel}(${decl.field})`);
    }
    if (ranges.size > 1) {
      fail(`${entry.rel}/package.json`, `${base} 在同一个包里声明了多个区间：${[...ranges].join('、')}`);
    }
  }
  for (const [engine, seen] of rangesByKernel) {
    if (seen.size <= 1) continue;
    const lines = [...seen].map(([range, where]) => `${range} ← ${where.join('、')}`);
    fail('（跨包）', `${base} 在 engines.dsh ${engine} 组内不一致：\n      ${lines.join('\n      ')}`);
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

for (const entry of packages) {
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
  for (const file of Array.isArray(patch) ? patch : patch === undefined ? [] : [patch]) {
    if (!existsSync(join(entry.dir, file))) {
      fail(`${entry.rel}/package.json`, `dsh.bundle.patch 指的 ${file} 不存在`);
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
  for (const section of sections) {
    if (!text.includes(section)) {
      fail(`${entry.rel}/README.md`, plugin
        ? `缺「${section}」一节（插件 README 是固定七节：概述 / 安装与开关 / 配置 / 实现 / 模型体验 / 限制 / 验证）`
        : `缺「${section}」一节（preset README 是固定三节：功能 / 特性 / 安装）`);
    }
  }
  const installHeading = plugin ? '## 安装与开关' : '## 安装';
  const install = text.slice(text.indexOf(installHeading));
  if (!install.includes(`add ${entry.name}`)) {
    fail(`${entry.rel}/README.md`, `「${installHeading}」里要给 dsh plugin --profile web add ${entry.name}`);
  }
  for (const match of text.matchAll(/\]\((?!https?:|#)([^)#\s]+\.md)(?:#[^)\s]*)?\)/g)) {
    const target = join(entry.dir, decodeURI(match[1]));
    if (!existsSync(target)) fail(`${entry.rel}/README.md`, `链接指向的 ${match[1]} 在目录里不存在`);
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

const presetsDocPath = join(root, 'docs/rules/presets.md');
const presetsDoc = readFileSync(presetsDocPath, 'utf8');
const orderRows = new Map();
for (const match of presetsDoc.matchAll(/^\|\s*([^|]+?)\s*\|\s*(\d+)\s*\|\s*$/gm)) {
  const official = match[1].includes('官方');
  const id = match[1].replace(/（官方）/g, '').trim();
  orderRows.set(id, { order: Number(match[2]), official });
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
    fail(`${rel(patchPath)}`, 'config.order 没有写；取值登记在 docs/rules/presets.md 的台账表');
    continue;
  }
  declaredOrders.set(id, Number(order));
  if (orderRows.get(id)?.order !== Number(order)) {
    fail('docs/rules/presets.md', `order 台账与 ${id}.patch.yml 不一致：台账 ${orderRows.get(id)?.order ?? '（缺这一行）'}，patch ${order}`);
  }
}
for (const [id, row] of orderRows) {
  if (row.official) continue;
  if (!declaredOrders.has(id)) {
    fail('docs/rules/presets.md', `order 台账里的 ${id} 在 presets/ 下没有对应目录（退役了就从台账删掉这一行）`);
  }
}
const seenOrders = new Map();
for (const [id, order] of declaredOrders) {
  if (seenOrders.has(order)) {
    fail('docs/rules/presets.md', `order ${order} 被 ${seenOrders.get(order)} 与 ${id} 同时占用`);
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

const NUMBER_LITERAL = /(^|[^\w./:-])(\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?)/g;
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
  if (typeof engine !== 'string' || !/^>=/.test(engine)) continue;
  const expected = engine.slice(2);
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
      for (const match of line.matchAll(NUMBER_LITERAL)) {
        if (match[2] === expected) continue;
        fail(
          `${repoPath}:${index + 1}`,
          `写着内核版本 ${match[2]}，本包 engines.dsh 是 ${engine}——冒烟与自检都要跟到当前内核；历史实测记录不进文档，那里不查`,
        );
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
    if (!entry.isDirectory()) continue;
    const pkgPath = join(base, entry.name, 'package.json');
    const name = existsSync(pkgPath) ? readJson(pkgPath).name : null;
    if (typeof name === 'string') archivedNames.set(name, `${top}/${entry.name}`);
    archivedNames.set(entry.name, `${top}/${entry.name}`);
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

const registry = loadCopies(root);
const copiesPath = registry.path;
if (!existsSync(copiesPath)) {
  fail('tools/lib/preset-copies.json', '缺这份抄本登记表：每个抄自官方 preset 的 <id>.patch.yml 都要登记');
} else {
  const copies = registry.copies;
  const known = new Set(copies.map((copy) => copy.id));
  for (const entry of presetPackages) {
    const id = entry.rel.split('/')[1];
    if (!known.has(id)) {
      fail('tools/lib/preset-copies.json', `presets/${id} 没有登记——抄自官方就登记，自己写的把 official 写成 null`);
    }
  }
  let kernel;
  try {
    kernel = currentKernel(typeof args.dsh === 'string' ? args.dsh : undefined);
  } catch (error) {
    if (!quiet) console.log(`assert-ledger: 跳过抄本比对（${error.message}）`);
  }
  if (kernel !== undefined) {
    const presetsDir = kernelPresetsDir(kernel);
    if (presetsDir === undefined) {
      fail('（抄本）', `内核 ${kernel.version} 里没有 @deepseek-ai/dsh-web-app，抄本无从比对`);
    }
    for (const copy of copies) {
      if (copy.official === null) continue;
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
  const claims = documentedTools(entry);
  if (claims.length === 0) continue;
  const bundle = entry.pkg.main ?? 'lib/index.js';
  let definitions;
  try {
    definitions = await registeredTools(join(entry.dir, bundle));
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
const hasDependencies = (pkg) => ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']
  .some((field) => Object.keys(pkg[field] ?? {}).length > 0);
const pins = new Set();
for (const entry of packages) {
  const pin = entry.pkg.packageManager;
  if (typeof pin !== 'string' || !PNPM_PIN.test(pin)) {
    fail(
      `${entry.rel}/package.json`,
      '缺 packageManager（写成 pnpm@<版本>）——corepack 在没钉的包里会解析到另一个 pnpm 版本，安装时按那个版本重算策略；见 docs/rules/plugins.md「仓库级 check 与 CI」',
    );
  } else {
    pins.add(pin);
  }
  if (!hasDependencies(entry.pkg)) continue;
  const workspacePath = join(entry.dir, 'pnpm-workspace.yaml');
  if (!existsSync(workspacePath)) {
    fail(
      `${entry.rel}/pnpm-workspace.yaml`,
      '缺这份文件：pnpm 11 的两条默认策略在干净环境会拦住内核的 alpha 版本；照 docs/rules/plugins.md「仓库级 check 与 CI」给的段落补上',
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
      '缺 publishConfig.access: "public"——scoped 包不带这一项会发不出去或发成受限包；见 docs/rules/release.md「发完即止」',
    );
  }
}

const checks = 15;
if (findings.length === 0) {
  if (!quiet) {
    console.log(`assert-ledger: ok（${packages.length} 个包，${checks} 项判据；开发副本 ${localProfiles.length} 个 profile）`);
  }
  process.exit(0);
}
console.error(`assert-ledger: ${findings.length} 处不一致`);
for (const finding of findings) {
  console.error(`  ${finding.file}`);
  for (const line of finding.message.split('\n')) console.error(`    ${line}`);
}
console.error('\n判据见 docs/rules/plugins.md（版本与依赖、安装约定、许可、README）、release.md（产物与清单、退役归档）、presets.md（order 台账、抄本基线）、to-readme.md。');
process.exit(1);
