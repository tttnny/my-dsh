import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { checkArchive, checkSources, inspectContent } from './leaks.mjs';

function fixture(t) {
  const tmp=resolve(import.meta.dirname,'../../tmp');
  mkdirSync(tmp,{recursive:true});
  const dir=mkdtempSync(join(tmp,'leak-test-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return dir;
}
const token = 'npm_'+'a'.repeat(36);
const source = 'plugins/demo/src/index.ts';
const examine = (path,text,packed=false)=>inspectContent(path,Buffer.from(text),packed);

test('检查凭据、私有路径、硬编码会话、临时诊断和意外发布的测试夹具',()=>{
  for(const needle of [token,'/Users/developer/repo','/home/dev/file','C:\\Users\\dev\\file',
    'session-'+'12345678-1234-1234-1234-123456789012','tmp/agy-diagnostic-4.json','debugger;',
    '-----BEGIN '+'PRIVATE KEY-----','API_KEY="'+'x'.repeat(36)+'"']) {
    assert.ok(examine(source,needle).length,needle.slice(0,4));
  }
  assert.deepEqual(examine(source,'const apiKey = process.env.NATIVE_PLUS_TRANSLATION_OPENAI_API_KEY?.trim()'),[]);
  assert.deepEqual(examine('plugins/demo/test/example.ts','/Users/developer/repo'),[]);
  assert.ok(examine('tools/debug-helper.mjs','const p = "/Users/realname/work/x"').length);
  assert.ok(examine('docs/note.md','{"sessionId":"665a72f7-62a7-4f34-a8b1-d948cfbc9217"}').some(x=>x.startsWith('真实会话标识')));
  assert.ok(examine('scripts/run.mjs','path: "sessions/--Users-dev-proj--/665a72f7-62a7-4f34-a8b1-d948cfbc9217/session.v4.jsonl.zstd"').length);
  assert.deepEqual(examine('docs/note.md','普通 UUID 引用 665a72f7-62a7-4f34-a8b1-d948cfbc9217 不在会话字段里'),[]);
  assert.ok(examine('plugins/demo/test/example.ts',token).length);
  for(const name of ['package/test/synthetic.mjs','package/session.v4.jsonl.zstd','package/tmp/data.csv','package/scripts/restart.mjs','package/.env']) {
    assert.ok(examine(name,'ok',true).length,name);
  }
});

test('暂存区按 Git 索引检查，工作区和日志都不能掩盖或泄漏问题',t=>{
  const cwd=fixture(t);
  const git=(...argv)=>execFileSync('git',argv,{cwd,stdio:'pipe'});
  git('init','-q');
  mkdirSync(join(cwd,'plugins/demo/src'),{recursive:true});
  writeFileSync(join(cwd,source),`first\n${token}`);
  git('add',source);
  writeFileSync(join(cwd,source),'ok');
  assert.throws(()=>checkSources(cwd,true),e=>e.message.includes('第 2 行') && !e.message.includes(token));
  assert.doesNotThrow(()=>checkSources(cwd));
  git('add',source);
  writeFileSync(join(cwd,source),token);
  assert.doesNotThrow(()=>checkSources(cwd,true));
  assert.throws(()=>checkSources(cwd),/访问令牌/);
});

test('真实 tar 包检查包括构建输出，发现源码映射里的会话 ID 或访问令牌时保护原文',t=>{
  const cwd=fixture(t);
  mkdirSync(join(cwd,'package'));
  const file=join(cwd,'archive.tgz');
  const pack=value=>{
    writeFileSync(join(cwd,'package/index.js.map'),JSON.stringify({sourcesContent:[value]}));
    execFileSync('tar',['-czf',file,'package/index.js.map'],{cwd});
  };
  pack('ok'); checkArchive(file);
  pack(token);
  assert.throws(()=>checkArchive(file),e=>e.message.includes('index.js.map') && !e.message.includes(token));
});
