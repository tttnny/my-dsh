import { strict as assert } from 'node:assert';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, readdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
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
const instruction = {role:'user',content:[text("You are performing a CONTEXT CHECKPOINT COMPACTION. Create a handoff summary for another LLM that will resume the task.\n\nInclude:\n- Current progress and key decisions made\n- Important context, constraints, or user preferences\n- What remains to be done (clear next steps)\n- Any critical data, examples, or references needed to continue\n\nBe concise, structured, and focused on helping the next LLM seamlessly continue the work.\n\n- Output only the checkpoint text: do not call any tool.\n- If the conversation contains an earlier <compacted-summary> block, preserve facts that are still true and merge newer information into this summary instead of copying it forward.\n")]};
const sentinel = 'PRIVATE_TEST_VALUE_机密正文';
const [mode,root] = process.argv.slice(2);
const path = name => join(root,name+'.json');
const read = name => JSON.parse(readFileSync(path(name),'utf8'));
const save = (name,record) => writeFileSync(path(name),JSON.stringify(record));

async function backend() {
  if (process.env.DSH_JSON_DRIVER) {
    const { JsonStorageBackend } = await import(pathToFileURL(resolve(process.env.DSH_JSON_DRIVER)).href);
    return new JsonStorageBackend(join(root,'store'));
  }
  return { kv:{async open({name,tables}) {
    const table = tables[0];
    const contents = readdirSync(root).includes(name+'.json') ? read(name) : {};
    return {async loadAll(){return {tables:{[table]:contents}}},
      async putRecord(_,k,v){ contents[k]=v; save(name,contents); },
      async deleteRecord(_,k){delete contents[k];save(name,contents)}, async close(){} };
  }}};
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
    async resolveModel(provider,id) { return {provider,id,name:id,reasoning:{efforts:[{id:'low',name:'Low'}]}}; }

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
    if (process.env.DSH_COMPACTION) {
      const {default: Engine}=await import(pathToFileURL(resolve(process.env.DSH_COMPACTION)).href);
      ctx.provide('sessionProjections',{register: async () => ({stateOf:()=>route})});
      ctx.provide('tokenMeter',{estimateMessage:()=>5,measure:()=>({nodes:s.surface.nodes.map(seq=>({seq,tokens:100,heuristicTokens:100}))})});
      if(!ctx.get('llm'))ctx.provide('llm',runtime);
      s.toolHistory=()=>({tools,updates:[]});
      const native=new Engine(ctx,{auto:false});

      const original=s.append.bind(s);
      s.append=(...args)=>{const record=original(...args);ctx.emit(s,'session/event',s,record);return record};
      try {
        s.append('turn/start',{ turn:2 });
        await native.compactRegion(old.seq,end.seq,{session:s,options:route},new AbortController().signal);
        assert.match(projected[1].content[0].text,/Archived excerpts/);
        assert.deepEqual(projected.at(-1),instruction);
        s.append('turn/end',{turn:2,reason:'completed'});
      } finally { s.append=original; }
    } else {
      const key={compactionId:'cp-fresh-1',turn:2};
      const begin=event(s,'compaction/start',key);
      const sum=await ask(s,[...s.deriveMessages().slice(0,3),instruction],{purpose:'compaction'});
      assert.match(sum[1].content[0].text,/Archived excerpts/);
      const summary=[text('Resume with verified facts')];
      const se=event(s,'compaction/summary',{...key,provider:route.provider,model:route.model,summary,rawOutput:summary,llmStreamCall:true,shadowedSeqs:[old.seq,end.seq],shadowedRange:{start:old.seq,end:end.seq},shadowedTokenCount:200});
      event(s,'user/message',{id:'checkpoint',source:{kind:'compact-checkpoint',compactionId:key.compactionId},role:'user',content:[text('checkpoint'),...summary,text('</compacted-summary>')]},{surfaceOp:{op:'replace',startSeq:old.seq,endSeq:end.seq},sourceEventSeqs:[begin.seq,se.seq,old.seq,end.seq]});
      event(s,'compaction/end',key);
    }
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
    if(process.env.AGY_TUI_DIR){
      const {parkedPrefixMatches}=await import(pathToFileURL(resolve(process.env.AGY_TUI_DIR,'index.mjs')).href);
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
    assert.ok(bytes.includes('checkpoint')&&bytes.length<4096);
    for(const s of [sentinel,'old facts','Resume with verified facts','original result','Stable system','check archive'])assert.ok(!bytes.includes(s));
    const b=run('restore');
    console.log({producer:a.pid,consumer:b.pid,bytes:[a.bytes,b.bytes],same:b.equal,preview:b.previewIndexed,
      mapped:b.mapped,stableAppend:b.append,...(process.env.AGY_TUI_DIR?{upstreamMatch:b.agy,control:b.agyControl}:{})});

    assert.notEqual(a.pid,b.pid);assert.equal(a.canonical,b.canonical);
    assert.equal(b.equal,true);assert.equal(a.digest,b.digest);assert.ok(a.previewIndexed&&b.previewIndexed);
    assert.equal(a.preview,b.preview);assert.ok(b.append&&b.mapped&&b.note===1);
    if(process.env.AGY_TUI_DIR)assert.ok(b.agy&&!b.agyControl);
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
