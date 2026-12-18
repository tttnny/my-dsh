import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, readdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { nativeModule, upstream } from './native-modules.mjs';
import { Context } from '@deepseek-ai/cordis';
import { LlmAdapter, LlmRuntime } from '@deepseek-ai/dsh-llm';
import { buildSessionHeader } from '@deepseek-ai/dsh-session';
import { Session } from '@deepseek-ai/dsh-session-store';
import { ArraySessionData } from '@deepseek-ai/dsh-session-data';
import { apply } from '../lib/index.js';

const file = fileURLToPath(import.meta.url);
const hash = o => createHash('sha256').update(JSON.stringify(o)).digest('hex');
const text = text => ({type:'text',text});
const route = {provider:'magpie',model:'agy-tui/gemini-4-hydrogen',reasoningEffort:'low'};
const tools = [{name:'run_code',parameters:{type:'object'},description:'test'}];
const instruction = {role:'user',content:[text('summarize the selected history')]};
const sentinel = 'PRIVATE_TEST_VALUE_机密正文';
const [mode,root] = process.argv.slice(2);
const path = name => join(root,name+'.json');
const read = name => JSON.parse(readFileSync(path(name),'utf8'));
const save = (name,record) => writeFileSync(path(name),JSON.stringify(record));

async function backend() {
  const { JsonStorageBackend } = await nativeModule('@deepseek-ai/dsh-storage-json', process.env.DSH_JSON_DRIVER);
  return new JsonStorageBackend(join(root, 'store'));
}


function session(id, events=[]) {
  const header = {config:route,tools};
  const data = new ArraySessionData({header:buildSessionHeader(id),events,inheritedEventCount:0}, {getState:()=>({meta:{},value:header})});
  const s=Session.fromData(data,{mode:events.length?'restore':'create'});
  if (!events.length) s.append('request/header',{header,reason:'initial'});
  return s;
}

async function child() {
  const writing=mode==='write'||mode==='commit';
  const driver=await backend();
  const ctx=new Context();
  const live=new Map();
  ctx.provide('agents',{get:id=>live.get(id)});
  ctx.provide('logger',{warn:(msg,e)=>{throw e??Error(msg)}});
  ctx.provide('storage',{backend:{names:()=>['json'],get:()=>driver}});
  await apply(ctx,mode==='disabled'?{restoreCache:false}:mode==='different'?{referenceBytes:96000}:{});
  let projected;
  const runtime=new LlmRuntime(ctx);
  runtime.registerAdapter(['magpie'],new class extends LlmAdapter {
    async resolveModel(provider,id) {
      return {provider,id,name:id,context:{contextWindow:512000},reasoning:{efforts:[{id:'low',name:'Low'}]}};
    }

    async *stream(opts) {
      projected=opts.messages;
      if(opts.purpose==='compaction')yield {type:'text-delta',index:0,text:'Resume with verified facts'};
      yield {type:'finish',reason:{kind:'stop'}};
    }
  }());
  const ask=async(s,messages,extra={})=>{
    projected=undefined;
    const chunks=await Array.fromAsync(runtime.stream({...route,sessionId:s.id,tools,messages,...extra}));
    assert.equal(chunks.at(-1).type,'finish');

    assert.ok(projected,JSON.stringify(chunks.at(-1).reason));return projected;
  };
  const event=(s,type,data,metadata)=>{const e=s.append(type,data,metadata);ctx.emit(s,'session/event',s,e);return e};
  const append=(s,m)=>event(s,m.role+'/message',m.role==='user'?m:{message:m,step:1,turn:1},{surfaceOp:'append'});
  const user=(id,value)=>({id,role:'user',source:{kind:'user'},content:[text(value)]});
  const assistant=(id,content)=>({id,role:'assistant',source:{kind:'model',...route},content});
  const start=async s=>{live.set(s.id,{session:s});const d={kind:'enter',messages:[]};await ctx.waterfall({},'agent/pre-step',{agent:{session:s},modelSelection:route,turn:3,step:1,messages:[],signal:new AbortController().signal},async()=>d)};
  const result={pid:process.pid};
  const previews=session('session-preview',writing?[]:read('preview'));
  await start(previews);
  if(writing){
    append(previews,user('doc',sentinel+'\n'+JSON.stringify({ref:'A'.repeat(200000)})));
    await ask(previews,previews.deriveMessages());
  }
  const probe=await ask(previews,[...previews.deriveMessages(),instruction],{purpose:'compaction',tools:undefined});
  result.preview=hash(probe);result.previewIndexed=probe[0].content[0].text.includes('Reference excerpt');
  const s=session('session-exchange',writing?[]:read('events'));
  if(mode==='restore') live.set(s.id,{session:s});
  else await start(s);
  if(writing){
    append(s,{id:'sys',role:'system',source:{kind:'system-prompt'},content:[text('Stable system')]});
    const old=append(s,user('old',sentinel+' old facts'));
    const end=append(s,assistant('done',[text('decision accepted')]));
    append(s,user('prior','check archive\n'+JSON.stringify({evidence:'z'.repeat(87777)})));
    append(s,user('request','verify the current requirement'));
    append(s,assistant('asked',[{type:'tool-call',id:'call-1',name:'run_code',arguments:'{}'}]));
    event(s,'tool/result',{turn:1,step:1,message:{id:'tool1',role:'tool',source:{kind:'tool',callId:'call-1'},toolCallId:'call-1',content:[text('original result')]}},{surfaceOp:'append'});
    append(s,assistant('complete',[text('prior turn complete')]));
    const { default: Engine } = await nativeModule('@deepseek-ai/dsh-compaction-basic', process.env.DSH_COMPACTION);
    ctx.provide('sessionProjections',{register: async () => ({stateOf:()=>route})});
    ctx.provide('tokenMeter',{
      estimateMessage: m => m.id === 'pending' ? 48000 : 5,
      measure: () => ({totalTokens:373861, nodes:s.surface.nodes.map(seq=>({seq,tokens:40000,heuristicTokens:40000}))}),
    });
    if (!ctx.get('llm')) ctx.provide('llm',runtime);
    s.toolHistory = () => ({tools,updates:[]});
    const native = new Engine(ctx, {auto:true});
    const agent = {session:s,options:route,ctx};
    let lookups = 0;
    ctx.provide('agentPresets',{serviceFor(owner,key) {
      assert.equal(owner,agent);
      assert.equal(key,'compaction');
      lookups++;
      return native;
    }});
    const original=s.append.bind(s);
    s.append=(...args)=>{const record=original(...args);ctx.emit(s,'session/event',s,record);return record};
    try {
      s.append('turn/start',{ turn:2 });
      const messages = [user('pending','verify the next reference')];
      const signal = new AbortController().signal;
      await ctx.waterfall({}, 'agent/pre-step', {agent,modelSelection:route,turn:2,step:1,messages,signal},
        async () => ({kind:'enter',messages,startsRequestSeries:true}));
      assert.equal(lookups,1,'首步应读取当前预设的压缩引擎');
      const summaries=(await s.readEvents()).filter(e=>e.type==='compaction/summary');
      assert.equal(summaries.length,1,'待提交输入越界时应在主请求前压缩一次');
      assert.deepEqual(summaries[0].data.shadowedSeqs,[old.seq,end.seq]);
      assert.match(projected[1].content[0].text,/Archived excerpts/);
      s.append('turn/end',{turn:2,reason:'completed'});
    } finally { s.append=original; }
    if(mode==='commit'){
      save('events',await s.readEvents());save('preview',await previews.readEvents());
      await ctx.parallel('session/flush',s);
      process.stdout.write(JSON.stringify(result));
      return;
    }
    await ask(s,s.deriveMessages());
    append(s,assistant('follow',[text('first answer')]));
    append(s,user('next','extra evidence\n'+JSON.stringify({evidence:'v'.repeat(65536)})));
  }
  const raw=s.deriveMessages();
  const sent=await ask(s,raw);
  result.digest=hash(sent);result.bytes=Buffer.byteLength(JSON.stringify(sent));
  result.mapped=sent.some(m=>m.content.some(b=>b.name==='mcp_tools_run_code'));
  result.note=sent.filter(m=>m.content[0]?.text?.startsWith('Historical tool names')).length;
  result.canonical=hash(raw);
  if(mode==='disabled'||mode==='different'||mode==='invalid'){
    assert.deepEqual(sent,raw);assert.equal(result.previewIndexed,false);
  } else if(mode==='first'){
    assert.ok(result.mapped&&result.note===1);
    assert.match(sent[1].content[0].text,/Archived excerpts/);
  } else if(writing){
    save('preview',await previews.readEvents());save('events',await s.readEvents());
    save('outbound',sent);
  } else {
    const prior=read('outbound');
    result.equal=JSON.stringify(prior)===JSON.stringify(sent);
    const follow=await ask(s,[...raw,assistant('again',[text('ok')])]);
    result.append=hash(follow.slice(0,-1))===hash(prior);
    const fork=session('session-fork',read('events'));await start(fork);
    assert.deepEqual(await ask(fork,fork.deriveMessages()),fork.deriveMessages());
    assert.deepEqual(await ask(s,raw,{model:'agy-tui/other'}),raw);
    const reopen=async (events,id='session-exchange')=>{
      const other=session(id,events);
      await start(other);
      const m=other.deriveMessages();
      assert.deepEqual(await ask(other,m),m);
    };
    for (const variant of ['history','system','tail','failed','partial','manual','summary']) {
      const events=read('events');
      const checkpoint=events.find(e=>e.type==='compaction/summary');
      const end=events.find(e=>e.type==='compaction/end');
      if(variant==='history')events.find(e=>e.data.id==='old').data.content[0].text='changed';
      if(variant==='system')events.find(e=>e.type==='system/message').data.message.content[0].text='changed';
      if(variant==='tail')events.find(e=>e.type==='tool/result').data.message.content[0].text='changed';
      if(variant==='failed')end.data.error='failed';
      if(variant==='partial')events.splice(end.seq);
      if(variant==='manual')end.data.turn=null;
      if(variant==='summary')checkpoint.data.summary[0].text='changed';
      await reopen(events);
    }
    const changedPreview=read('preview');
    changedPreview.find(e=>e.type==='user/message').data.content[0].text+=' ';
    const altered=session('session-preview',changedPreview);
    await start(altered);
    const messages=[...altered.deriveMessages(),instruction];
    assert.deepEqual(await ask(altered,messages,{purpose:'compaction',tools:undefined}),messages);
    result.guards=10;
    {
      const {parkedPrefixMatches}=await upstream('index.mjs');
      const wire=messages=>messages.map(m=>({role:m.role,content:m.content.filter(b=>b.type==='text').map(b=>b.text).join('\n'),tool_call_id:m.toolCallId,tool_calls:m.content.filter(b=>b.type==='tool-call').map(b=>({id:b.id,function:{name:b.name,arguments:b.arguments}}))}));
      result.agy=parkedPrefixMatches(wire(prior),wire(follow));
      result.agyControl=parkedPrefixMatches(wire(prior),wire([...raw,assistant('again',[text('ok')])]));
    }
  }
  for(const agent of live.values())await ctx.parallel('session/flush',agent.session);
  await ctx.fiber.dispose();await driver.close?.();
  process.stdout.write(JSON.stringify(result));
}

if (mode && mode!=='--quick') await child();
else {
  const temp=resolve(dirname(file),'../../../tmp');
  mkdirSync(temp,{recursive:true});
  const dir=mkdtempSync(join(temp,'agy-restart-'));
  const run=phase=>{const r=spawnSync(process.execPath,[file,phase,dir],{encoding:'utf8',timeout:15000});assert.equal(r.status,0,r.stderr);return JSON.parse(r.stdout)};
  try {
    const a=run('write');
    const stored=readdirSync(dir,{recursive:true,withFileTypes:true})
      .filter(f=>f.isFile()&&!['events.json','preview.json','outbound.json'].includes(f.name))
      .map(f=>join(f.parentPath,f.name));
    const bytes=stored.map(x=>readFileSync(x,'utf8')).join('');
    assert.ok(bytes.includes('checkpoint'), '原生摘要未生成恢复索引，请检查模板、提交顺序和预设绑定');
    assert.ok(bytes.length<4096, '恢复索引大小异常');
    for(const s of [sentinel,'old facts','Resume with verified facts','original result','Stable system','check archive'])assert.ok(!bytes.includes(s));
    const b=run('restore');
    console.log({producer:a.pid,consumer:b.pid,bytes:[a.bytes,b.bytes],same:b.equal,preview:b.previewIndexed,
      mapped:b.mapped,stableAppend:b.append,upstreamMatch:b.agy,control:b.agyControl});

    assert.notEqual(a.pid,b.pid);assert.equal(a.canonical,b.canonical);
    assert.equal(b.equal,true);assert.equal(a.digest,b.digest);assert.ok(a.previewIndexed&&b.previewIndexed);
    assert.equal(a.preview,b.preview);assert.ok(b.append&&b.mapped&&b.note===1);
    assert.ok(b.agy && !b.agyControl, 'agy-tui must accept the restored prefix and reject the control');
    assert.equal(b.guards,10);
    if(!process.argv.includes('--quick')) {
      run('disabled');run('different');
      for (const p of stored) writeFileSync(p,readFileSync(p,'utf8').replaceAll(/"version"\s*:\s*1/g,'"version":321'));
      run('invalid');run('commit');run('first');
      console.log('Verified isolated rollback, malformed or missing metadata, and exit after summary commit');
    }
  } finally {
    if(dirname(dir)===temp&&dir.startsWith(join(temp,'agy-restart-')))rmSync(dir,{recursive:true,force:true});
  }
}
