import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export function loadCopies(root) {
  const path = join(root, 'tools/lib/preset-copies.json');
  if (!existsSync(path)) return { path, copies: [] };
  return { path, copies: JSON.parse(readFileSync(path, 'utf8')).copies ?? [] };
}

export function findPresetOrder(text, id) {
  const lines = text.split('\n');
  const matches = [];
  for (const [index, line] of lines.entries()) {
    const configId = /^( +)id:[ \t]+([^ \t#\r]+)[ \t]*(?:#.*)?\r?$/u.exec(line);
    if (configId === null || ![id, `'${id}'`, `"${id}"`].includes(configId[2])) continue;
    const indent = configId[1];
    const insideConfig = (line) => /^\s*(?:#|$)/u.test(line) || line.startsWith(indent);
    let start = index - 1;
    while (start >= 0 && insideConfig(lines[start])) start -= 1;
    if (start < 0 || !/^ +config:[ \t]*(?:#.*)?\r?$/u.test(lines[start])) continue;
    const orderLine = new RegExp(`^(${indent}order:[ \\t]+)(\\d+)(?=[ \\t]*(?:#.*)?\\r?$)`, 'u');
    for (let next = start + 1; next < lines.length && insideConfig(lines[next]); next += 1) {
      const order = orderLine.exec(lines[next]);
      if (order === null) continue;
      matches.push({ index: next, prefix: order[1], raw: order[2], value: Number(order[2]) });
    }
  }
  return matches.length === 1 && Number.isSafeInteger(matches[0].value) ? matches[0] : undefined;
}

export function replacePresetOrder(text, order, value) {
  const lines = text.split('\n');
  const end = order.prefix.length + order.raw.length;
  lines[order.index] = order.prefix + value + lines[order.index].slice(end);
  return lines.join('\n');
}

export function normalize(text, copy, applyRenames = true) {
  if (!applyRenames && Number.isSafeInteger(copy.order)) {
    const order = findPresetOrder(text, copy.official);
    if (order !== undefined && order.value < copy.order) text = replacePresetOrder(text, order, copy.order);
  }
  const drop = (copy.dropLines ?? []).map((pattern) => new RegExp(pattern));
  const renames = applyRenames
    ? (copy.renames ?? []).map(({ pattern, replacement }) => [new RegExp(pattern), replacement])
    : [];
  const kept = text
    .split('\n')
    .filter((line) => line.trim() !== '' && !/^\s*#/.test(line) && !drop.some((re) => re.test(line)));
  return kept
    .map((line) => renames.reduce((out, [re, replacement]) => out.replace(re, replacement), line))
    .filter((line) => line.trim() !== '' && !/^\s*#/.test(line))
    .join('\n')
    .trim();
}

export function firstDifference(a, b) {
  const linesA = a.split('\n');
  const linesB = b.split('\n');
  for (let i = 0; i < Math.max(linesA.length, linesB.length); i += 1) {
    if (linesA[i] !== linesB[i]) return { line: i + 1, expected: linesA[i] ?? '（文件在这里结束）', actual: linesB[i] ?? '（文件在这里结束）' };
  }
  return undefined;
}

export function allDifferences(a, b, limit = 40) {
  const linesA = a.split('\n');
  const linesB = b.split('\n');
  const out = [];
  for (let i = 0; i < Math.max(linesA.length, linesB.length) && out.length < limit; i += 1) {
    if (linesA[i] !== linesB[i]) out.push({ line: i + 1, expected: linesA[i] ?? '（文件在这里结束）', actual: linesB[i] ?? '（文件在这里结束）' });
  }
  return out;
}
