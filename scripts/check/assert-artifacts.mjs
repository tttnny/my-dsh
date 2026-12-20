import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { parseArgs } from 'node:util';

import { selectPackages } from './check-scope.mjs';
import { listPackages, repoRoot } from '../../tools/lib/repo.mjs';

const ARTIFACT_DIR = 'lib';
const SOURCE_DIR = 'src';

function newestMtime(dir) {
  if (!existsSync(dir)) return 0;
  let newest = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      newest = Math.max(newest, newestMtime(path));
      continue;
    }
    newest = Math.max(newest, statSync(path).mtimeMs);
  }
  return newest;
}

function newestFile(dir) {
  let best = { path: '', mtime: 0 };
  if (!existsSync(dir)) return best;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      const nested = newestFile(path);
      if (nested.mtime > best.mtime) best = nested;
      continue;
    }
    const mtime = statSync(path).mtimeMs;
    if (mtime > best.mtime) best = { path, mtime };
  }
  return best;
}

function libIsTracked(dir) {
  try {
    const out = execFileSync('git', ['ls-files', ARTIFACT_DIR], { cwd: dir, encoding: 'utf8' });
    return out.trim() !== '';
  } catch {
    return false;
  }
}

const root = repoRoot(join(import.meta.dirname, '..'));
let args;
let packages;
try {
  ({ values: args } = parseArgs({ options: { json: { type: 'boolean' }, packages: { type: 'string' } } }));
  packages = listPackages(root);
  if (args.packages !== undefined) packages = selectPackages(packages, args.packages.split(','));
} catch (error) {
  console.error(`assert-artifacts: ${error.message}`);
  process.exit(2);
}
const findings = [];

for (const entry of packages) {
  const artifactDir = join(entry.dir, ARTIFACT_DIR);
  const sourceDir = join(entry.dir, SOURCE_DIR);
  if (!existsSync(artifactDir) || !existsSync(sourceDir)) continue;
  if (libIsTracked(entry.dir)) continue;

  const newestSource = newestFile(sourceDir);
  const newestArtifact = newestFile(artifactDir);
  if (newestArtifact.mtime === 0) {
    findings.push({
      package: entry.name,
      file: relative(root, artifactDir),
      message: `${ARTIFACT_DIR}/ 是空的：先跑 pnpm build，读产物的自检没有东西可加载`,
    });
    continue;
  }
  if (newestSource.mtime > newestArtifact.mtime) {
    findings.push({
      package: entry.name,
      file: relative(root, newestSource.path),
      message: `比 ${relative(root, newestArtifact.path)} 新：${ARTIFACT_DIR}/ 是上一轮的镜像，先跑 pnpm build 再跑读产物的自检`,
    });
  }
}

if (args.json === true) {
  console.log(JSON.stringify({ ok: findings.length === 0, findings }, null, 2));
} else if (findings.length > 0) {
  console.error('assert-artifacts: 构建产物比源码旧（读 lib/ 的自检会测到上一轮的东西）：');
  for (const finding of findings) console.error(`  ${finding.file}\n    ${finding.message}`);
  console.error('\n修法：在包目录里跑 pnpm build（或 pnpm check，它会先构建）。');
} else {
  console.log('assert-artifacts: ok（有产物目录的包都是最新的）');
}

process.exit(findings.length === 0 ? 0 : 1);
