import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export function loadCopies(root) {
  const path = join(root, 'tools/lib/preset-copies.json');
  if (!existsSync(path)) return { path, copies: [] };
  return { path, copies: JSON.parse(readFileSync(path, 'utf8')).copies ?? [] };
}

export function normalize(text, copy, applyRenames = true) {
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
