import assert from 'node:assert/strict';
import test from 'node:test';
import { requireParser } from './comments.mjs';
import {
  checkClientManifestSurface,
  checkModuleSurface,
  checkPatchPackageNames,
  checkWorkflowTargetDsh,
  loadSnapshot,
} from './host-package-contract.mjs';
import { declaredVersionOfRange } from './dsh-range.mjs';
import { listPackages, repoRoot } from '../../tools/lib/repo.mjs';

const ts = requireParser()('typescript');
const snapshot = loadSnapshot();

test('快照包含目标包且不含已删 workflow 包', () => {
  const ranges = listPackages(repoRoot(import.meta.dirname)).map(entry => entry.pkg.engines?.dsh).filter(Boolean);
  assert.ok(ranges.length > 0);
  assert.equal(declaredVersionOfRange(ranges[0]), snapshot.dshVersion);
  assert.equal(snapshot.sourceTag, `dsh-v${snapshot.dshVersion}`);
  assert.ok(snapshot.packageNames.includes('@deepseek-ai/dsh-tool-cua'));
  assert.ok(snapshot.packageNames.includes('@deepseek-ai/dsh-client-store'));
  assert.ok(!snapshot.packageNames.includes('@deepseek-ai/dsh-workflow-ptc'));
});

test('patch YAML name 核对根包存在性并忽略非 deepseek 包', () => {
  assert.deepEqual(checkPatchPackageNames('cordis.patch.yml', "- insert:\n    - name: '@deepseek-ai/dsh-tool-subagent'\n    - name: '@lynn123411/dsh-theme'\n", snapshot), []);
  const bad = checkPatchPackageNames('cordis.patch.yml', "- insert:\n    - id: wf\n      name: '@deepseek-ai/dsh-workflow-ptc'\n", snapshot);
  assert.equal(bad.length, 1);
  assert.equal(bad[0].line, 3);
  const sub = checkPatchPackageNames('cordis.patch.yml', "- insert:\n    - name: '@deepseek-ai/dsh-client-ui-plugin-manager/subpath'\n    - name: '@deepseek-ai/dsh-workflow-ptc/inner'\n", snapshot);
  assert.equal(sub.length, 1);
});

test('dsh.client.inject 只接受目标包集内的裸包名与平台模块', () => {
  assert.deepEqual(checkClientManifestSurface('p/package.json', {
    name: '@lynn123411/dsh-x',
    dsh: { client: { platform: 'web', inject: ['@deepseek-ai/dsh-client-store', 'zod'] } },
  }, snapshot), []);
  const bad = checkClientManifestSurface('p/package.json', {
    name: '@lynn123411/dsh-x',
    dsh: { client: { inject: ['@deepseek-ai/dsh-client-ui-workflow-run', '@deepseek-ai/dsh-tools/client'] } },
  }, snapshot);
  assert.equal(bad.length, 2, JSON.stringify(bad));
  const external = checkClientManifestSurface('p/package.json', {
    name: '@lynn123411/dsh-x',
    dsh: { client: { external: ['@lynn123411/dsh-x', 'react'] } },
  }, snapshot);
  assert.equal(external.length, 2);
});

test('declare module dsh-llm 类型映射表合并被拦截且 /types 放行', () => {
  const bad = checkModuleSurface('src/nudge.ts', `
    declare module '@deepseek-ai/dsh-llm' {
      interface MessageSourceMap { custom: { id: string } }
    }
  `, ts);
  assert.equal(bad.length, 1);
  assert.match(bad[0].message, /@deepseek-ai\/dsh-llm\/types/u);
  assert.deepEqual(checkModuleSurface('src/nudge.ts', `
    declare module '@deepseek-ai/dsh-llm/types' {
      interface MessageSourceMap { custom: { id: string } }
    }
  `, ts), []);
  assert.deepEqual(checkModuleSurface('src/other.ts', `declare module '@deepseek-ai/dsh-llm' { interface SomethingElse { a: 1 } }`, ts), []);
});

test('已删子路径 import/require 被检出', () => {
  assert.equal(checkModuleSurface('a.ts', `import x from '@deepseek-ai/dsh-ptc-runtime-node/configuration'`, ts).length, 1);
  assert.equal(checkModuleSurface('b.mjs', `require('@deepseek-ai/dsh-agent-tool-presentation/client')`, ts).length, 1);
  assert.equal(checkModuleSurface('c.ts', `import patch from '@deepseek-ai/dsh-web-app/presets/cordis.patch.yml'`, ts).length, 1);
  assert.equal(checkModuleSurface('d.ts', `import patch from '@deepseek-ai/dsh-sdk-preset/presets/cordis.patch.yml'`, ts).length, 1);
  assert.equal(checkModuleSurface('e.ts', `import patch from '@deepseek-ai/dsh-web-app/presets/ptc.patch.yml'`, ts).length, 0);
});

test('CI 默认 TARGET_DSH 与离线快照一致，旧版本回退被拦截', () => {
  const good = 'TARGET_DSH: ${{ vars.TARGET_DSH_VERSION || \'' + snapshot.dshVersion + '\' }}';
  assert.deepEqual(checkWorkflowTargetDsh('check.yml', good, snapshot), []);
  const bad = checkWorkflowTargetDsh('check.yml', "TARGET_DSH: ${{ vars.TARGET_DSH_VERSION || '0.4.0-rc.1' }}", snapshot);
  assert.equal(bad.length, 1);
  assert.equal(checkWorkflowTargetDsh('check.yml', 'run: npm run check', snapshot).length, 1);
});
