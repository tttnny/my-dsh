#!/usr/bin/env node
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

import { dshSourceDir, git, readOfficialPreset, sourceTag, sourceTags } from './lib/dsh-source.mjs';
import { allDifferences, findPresetOrder, loadCopies, normalize, replacePresetOrder } from './lib/preset-copies.mjs';
import { currentKernel, kernelPresetsDir, repoRoot, resolveKernelPackageDir } from './lib/repo.mjs';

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

function stop(message, code = 2) {
  console.error(`preset-copy: ${message}`);
  process.exit(code);
}

function isDirectory(path) {
  try {
    return lstatSync(path).isDirectory();
  } catch {
    return false;
  }
}

function baselineVersion(text) {
  return /^#\s*from\s+dsh\s+(\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?)/m.exec(text)?.[1];
}

function maxOfficialOrder(source, tag) {
  const result = git(source, ['ls-tree', '--name-only', `${tag}:packages/bundle/web-app/presets`]);
  if (result.status !== 0) stop(`读不到 ${tag} 的官方 preset 列表：${result.stderr.trim()}`);
  const names = result.stdout.split('\n').filter((name) => name.endsWith('.patch.yml'));
  return Math.max(...names.map((name) => {
    const id = name.slice(0, -'.patch.yml'.length);
    const text = readOfficialPreset(source, tag, id);
    const order = text === undefined ? undefined : findPresetOrder(text, id);
    if (order === undefined) stop(`读不到 ${tag} 官方 ${name} 的 config.order`);
    return order.value;
  }));
}

function mergePreset(tempDir, local, before, after, labels) {
  mkdirSync(tempDir, { recursive: true });
  const mergeDir = mkdtempSync(join(tempDir, 'merge-'));
  try {
    const inputs = [local, before, after].map((text, index) => {
      const path = join(mergeDir, `${index}.yml`);
      writeFileSync(path, text);
      return path;
    });
    return spawnSync('git', ['merge-file', '-p', ...labels.flatMap((label) => ['-L', label]), ...inputs], {
      cwd: root, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
    });
  } finally {
    rmSync(mergeDir, { recursive: true });
  }
}

const args = parseArgs(process.argv.slice(2));
const known = new Set(['diff', 'official-diff', 'recopy', 'variables', 'from', 'to', 'dsh']);
for (const key of Object.keys(args)) {
  if (key !== '_' && !known.has(key)) stop(`认不得的参数 --${key}`);
}
const modes = ['diff', 'official-diff', 'recopy', 'variables'].filter((mode) => args[mode] === true);
if (modes.length > 1) stop(`一次只做一件事：${modes.map((mode) => `--${mode}`).join(' 与 ')}`);
const mode = modes[0] ?? 'diff';
const id = args._[0];
const root = repoRoot(import.meta.dirname);
const registry = loadCopies(root);

if (id === undefined) {
  const ids = registry.copies.map((copy) => copy.id);
  stop(`要一个 preset id；已登记：${ids.join('、') || '（一个都没有）'}`);
}
const copy = registry.copies.find((entry) => entry.id === id);
if (copy === undefined) stop(`${id} 没在 ${registry.path} 里登记`);
if (copy.official === null) stop(`${id} 登记为自写 preset（official: null），没有官方抄本可比`);
const copyPath = join(root, 'presets', id, `${id}.patch.yml`);
if (!existsSync(copyPath)) stop(`缺 ${copyPath.slice(root.length + 1)}`);
const copyText = readFileSync(copyPath, 'utf8');

let kernelCache;
const requireKernel = process.env.DSH_REQUIRE_KERNEL === '1' || process.env.DSH_REQUIRE_KERNEL === 'true';
function kernel() {
  if (kernelCache !== undefined) return kernelCache.value;
  try {
    kernelCache = { value: currentKernel(typeof args.dsh === 'string' ? args.dsh : undefined) };
  } catch (error) {
    kernelCache = { value: undefined };
    kernelCache.error = error.message;
  }
  return kernelCache.value;
}

function installedOfficial() {
  const installed = kernel();
  if (installed === undefined) return undefined;
  const dir = kernelPresetsDir(installed);
  return dir === undefined ? undefined : join(dir, `${copy.official}.patch.yml`);
}

if (mode === 'diff') {
  const officialPath = installedOfficial();
  if (officialPath === undefined || !existsSync(officialPath)) {
    if (requireKernel) stop(`要求 DSH_REQUIRE_KERNEL 内核与官方 preset 可用（${kernelCache?.error ?? '内核缺官方 preset'}）`);
    console.log('preset-copy: 跳过（这台机器没有已装内核或内核里没有官方 preset）——比对对象就在内核里；看两版官方之间的差异用 --official-diff');
    process.exit(0);
  }
  const official = normalize(readFileSync(officialPath, 'utf8'), copy, false);
  const local = normalize(copyText, copy, true);
  const differences = allDifferences(official, local);
  if (differences.length === 0) {
    console.log(`preset-copy: ok（${id} 归一后与已装 ${kernel().version} 的官方 ${copy.official}.patch.yml 一致）`);
    process.exit(0);
  }
  console.error(`preset-copy: ${id} 与已装 ${kernel().version} 的官方 ${copy.official}.patch.yml 有 ${differences.length} 处不一致（归一后）`);
  for (const diff of differences) {
    console.error(`  presets/${id}/${id}.patch.yml 归一后第 ${diff.line} 行`);
    console.error(`    官方：${diff.expected}`);
    console.error(`    抄本：${diff.actual}`);
  }
  console.error('  官方动了就重抄：node tools/preset-copy.mjs ' + id + ' --recopy');
  process.exit(1);
}

if (mode === 'official-diff') {
  const source = dshSourceDir(root);
  if (source === undefined) stop('找不到 DSH 源码 checkout；用 DSH_SOURCE 指定');
  const from = typeof args.from === 'string' ? args.from : baselineVersion(copyText);
  if (from === undefined) stop('读不到抄本顶部的 "# from dsh <版本>"；用 --from <版本> 指定基线');
  const to = typeof args.to === 'string' ? args.to : kernel()?.version;
  if (to === undefined) stop('没给 --to，也读不到已装内核');
  if (from === to) {
    console.log(`preset-copy: 抄本已经与 ${to} 对齐，没有版本间差异可看（--from/--to 可以是同一个版本）`);
    process.exit(0);
  }
  const tags = sourceTags(source);
  const missing = [sourceTag(from), sourceTag(to)].filter((tag) => !tags.includes(tag));
  if (missing.length > 0) stop(`源码 checkout 里没有 tag ${missing.join('、')}；最近的发布 tag：${tags.slice(0, 6).join('、') || '（一个都没有）'}`);
  const before = readOfficialPreset(source, sourceTag(from), copy.official);
  const after = readOfficialPreset(source, sourceTag(to), copy.official);
  if (before === undefined || after === undefined) {
    stop(`源码 tag 里没有 packages/bundle/web-app/presets/${copy.official}.patch.yml`);
  }
  if (before === after) {
    console.log(`preset-copy: 官方 ${copy.official}.patch.yml 在 ${from} → ${to} 之间一字未动`);
    process.exit(0);
  }
  const tempDir = join(root, 'tmp/preset-copy');
  mkdirSync(tempDir, { recursive: true });
  const beforePath = join(tempDir, `${copy.official}-${from}.patch.yml`);
  const afterPath = join(tempDir, `${copy.official}-${to}.patch.yml`);
  writeFileSync(beforePath, before);
  writeFileSync(afterPath, after);
  console.log(`preset-copy: 官方 ${copy.official}.patch.yml ${from} → ${to}`);
  const result = spawnSync('git', ['diff', '--no-index', '--no-color', '--unified=4', '--', beforePath.slice(tempDir.length + 1), afterPath.slice(tempDir.length + 1)], {
    cwd: tempDir,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.status !== 0 && result.status !== 1) stop(`git diff 失败：${result.stderr.trim()}`);
  process.stdout.write(result.stdout);
  process.exit(0);
}

if (mode === 'recopy') {
  const source = dshSourceDir(root);
  if (source === undefined) stop('找不到 DSH 源码 checkout；用 DSH_SOURCE 指定');
  const from = typeof args.from === 'string' ? args.from : baselineVersion(copyText);
  if (from === undefined) stop('读不到抄本顶部的 "# from dsh <版本>"；用 --from <版本> 指定基线');
  const to = typeof args.to === 'string' ? args.to : kernel()?.version;
  if (to === undefined) stop('没给 --to，也读不到已装内核');
  if (from === to) {
    console.log(`preset-copy: 抄本基线已经是 ${to}，不用重抄`);
    process.exit(0);
  }
  const tags = sourceTags(source);
  const missing = [sourceTag(from), sourceTag(to)].filter((tag) => !tags.includes(tag));
  if (missing.length > 0) stop(`源码 checkout 里没有 tag ${missing.join('、')}；最近的发布 tag：${tags.slice(0, 6).join('、') || '（一个都没有）'}`);
  const before = readOfficialPreset(source, sourceTag(from), copy.official);
  const after = readOfficialPreset(source, sourceTag(to), copy.official);
  if (before === undefined || after === undefined) {
    stop(`源码 tag 里没有 packages/bundle/web-app/presets/${copy.official}.patch.yml`);
  }
  const localOrder = findPresetOrder(copyText, id);
  if (!Number.isSafeInteger(copy.order) || localOrder?.value !== copy.order) {
    stop(`${id} 的 config.order 与登记不一致：登记 ${copy.order ?? '（缺 order）'}，抄本 ${localOrder?.value ?? '（读不到 config.order）'}`);
  }
  const beforeOrder = findPresetOrder(before, copy.official);
  const afterOrder = findPresetOrder(after, copy.official);
  if (beforeOrder === undefined || afterOrder === undefined) {
    stop(`读不到 ${from} 或 ${to} 官方 ${copy.official}.patch.yml 的 config.order`);
  }
  const officialMax = maxOfficialOrder(source, sourceTag(to));
  if (copy.order <= officialMax) {
    stop(`${id} 的 order=${copy.order} 必须大于 ${to} 官方 preset 最大值 ${officialMax}，没有写回`);
  }
  const tempDir = join(root, 'tmp/preset-copy');
  const result = mergePreset(
    tempDir, copyText, replacePresetOrder(before, beforeOrder, copy.order),
    replacePresetOrder(after, afterOrder, copy.order), [`抄本（${id}）`, `${from} 官方`, `${to} 官方`],
  );
  if (result.status === 0) {
    let merged = result.stdout;
    if (findPresetOrder(merged, id)?.value !== copy.order) {
      stop(`合并后的 ${id} 没有保留登记的 config.order=${copy.order}，没有写回`);
    }
    const header = `# from dsh ${from}`;
    if (merged.includes(header)) merged = merged.replace(header, `# from dsh ${to}`);
    else console.log(`preset-copy: 抄本顶部没有 "${header}"，版本标注要手工跟到 ${to}`);
    if (readFileSync(copyPath, 'utf8') !== copyText) stop(`${id} 在合并期间已变动，没有写回`);
    writeFileSync(copyPath, merged);
    console.log(`preset-copy: 已重抄 ${id}（官方 ${from} → ${to}）；核对三处自定义：顶部注释、行 id / 显示名 / order、skill-filesystem 的 custom root`);
    console.log(`  接着跑 node tools/preset-copy.mjs ${id} --diff 与 node tools/preset-copy.mjs ${id} --variables`);
    process.exit(0);
  }
  if (result.status > 0 && result.status <= 127) {
    const conflictPath = join(tempDir, 'conflict.yml');
    writeFileSync(conflictPath, result.stdout);
    console.error(`preset-copy: 三方合并有冲突，没有写回；合并结果在 ${conflictPath.slice(root.length + 1)}`);
    console.error('  按冲突标记改好后手工写回，或改完重跑 --recopy');
    process.exit(1);
  }
  stop(`git merge-file 失败：${result.stderr.trim()}`);
}

if (mode === 'variables') {
  const installed = kernel();
  if (installed === undefined) {
    if (requireKernel) stop(`要求 DSH_REQUIRE_KERNEL 内核可用（${kernelCache?.error ?? '找不到内核'}）`);
    console.log('preset-copy: 跳过（这台机器没有已装内核）——变量的注册表在 agent-loop 里');
    process.exit(0);
  }
  const loopDir = resolveKernelPackageDir(installed, '@deepseek-ai/dsh-agent-loop');
  if (loopDir === undefined || !existsSync(join(loopDir, 'lib/index.js'))) {
    stop(`内核 ${installed.version} 里找不到 @deepseek-ai/dsh-agent-loop 的实现`);
  }
  const implementation = readFileSync(join(loopDir, 'lib/index.js'), 'utf8');
  const registered = new Set([...implementation.matchAll(/variable\(\s*["']([^"']+)["']/g)].map((match) => match[1]));
  const used = new Set([...copyText.matchAll(/\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g)].map((match) => match[1]));
  const unknown = [...used].filter((name) => !registered.has(name));
  if (unknown.length > 0) {
    console.error(`preset-copy: ${id} 用了这一版内核没注册的提示词变量：${unknown.join('、')}`);
    console.error(`  ${installed.version} 的 agent-loop 注册的是：${[...registered].join('、') || '（一个都没有）'}`);
    console.error('  变量严格解析：引用了不存在的变量，每次请求都抛 unknown prompt variable，而 preset 照样可选');
    process.exit(1);
  }
  console.log(`preset-copy: ok（提示词变量 ${[...used].join('、') || '（没有）'} 都在 ${installed.version} 的 agent-loop 注册表里）`);
  process.exit(0);
}
