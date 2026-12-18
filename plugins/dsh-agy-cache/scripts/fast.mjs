import assert from 'node:assert/strict';
import { resolve,join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { toolNames, continuationBytes, INPUT_BYTES } from '../src/wire.ts';
import { compactBeforeInput, pressureLimits } from '../src/pressure.ts';
import { diagnose } from './diagnose.mjs';

const agy = process.env.AGY_TUI_DIR;
const ref = name => import(pathToFileURL(resolve(join(agy, name))).href);
const text = text => ({type:'text',text});
const user = value => ({role:'user',content:[text(value)]});
const tool = {role:'assistant',content:[{type:'tool-call',id:'call-A',name:'mcp_tools_run_code',arguments:'{"task":"🧪"}'}]};
const reply = {role:'tool',toolCallId:'call-A',content:[text('结果'),text('✓')]};
const head = [user(' 日期 '),tool,reply];
const rendered = `User: 日期\n\nTool: [result of the assistant's call mcp_tools_run_code {"task":"🧪"} (call-A)]\n结果\n✓`;
const longName = 'x'.repeat(80);
const list = ['run_code','file.search',longName,'x'.repeat(79)+'z'].map(name=>({name}));

test('按实际角色、参数、工具 ID 与 Unicode 字节计算上限两侧', () => {
  assert.equal(continuationBytes(head),Buffer.byteLength(rendered));
  assert.equal(continuationBytes([user(' 中文 ')]),6);
  for (const delta of [-1,0,1]) {
    const pad = 'a'.repeat(INPUT_BYTES+delta-Buffer.byteLength(rendered+'\n\nUser: '));
    assert.equal(continuationBytes([...head,user(pad)]),INPUT_BYTES+delta);
  }
  assert.equal(continuationBytes([tool]), Infinity);
  assert.equal(continuationBytes([{role:'user', content:[{type:'file'}]}]), Infinity);
});

test('同前后缀长名、短名冲突和动态工具互相隔离', () => {
  const standard=toolNames(list);
  const short=standard.get(longName).slice(10);
  const aliases=toolNames([...list,{name:short},{name:'deferred',deferLoading:true}]);
  assert.equal(aliases.get('run_code'),'mcp_tools_run_code');
  assert.equal(aliases.get('deferred'),undefined);
  assert.notEqual(aliases.get(longName),standard.get(longName));
  assert.equal(new Set(aliases.values()).size,5);
  for(const name of aliases.values())assert.ok(name.length<=64);
});

test('512K、640K、768K 容量，输出预留与明确保留量', () => {
  const policy={thresholdRatio:0.8,headroomTokens:65536,retainRatio:0.16};
  for (const window of [512000,640000,768000]) {
    const result=pressureLimits(window,8192,policy);
    assert.equal(result.threshold,window*0.8);
    assert.equal(result.retain,Math.floor((window-8192)*0.16));
  }
  assert.equal(pressureLimits(512000,65536,policy).threshold,380928);
  assert.equal(pressureLimits(512000,8192,{...policy,retainTokens:420000}),undefined);
});

test('复现分支输入，在模型调用前判断新一轮是否越界', async () => {
  const route = {provider:'magpie',model:'agy-tui/gemini-4-hydrogen'};
  const input = {role:'user',source:{kind:'user'},content:[text('x'.repeat(193953))]};
  const answer = {role:'assistant',source:{...route,kind:'model'},content:[text('completed')]};
  const config = {auto:true,thresholdRatio:0.8,headroomTokens:65536,retainRatio:0.16,modelPolicies:[]};
  for (const [capacity,reason] of [[512000,'cross'],[640000,'below'],[768000,'below'],[512000,'tool'],[512000,'changed'],[512000,'cancel'],[512000,'other']]) {
    const abort = new AbortController();
    const history = [user('system'),input,answer,input,answer,input,answer];
    history[0].role='system';
    if (reason==='tool') history[6]={...answer,content:tool.content};
    if (reason==='other') history[6]={...answer,source:{...answer.source,model:'other'}};
    const session = {seq:8,surface:{nodes:history.map((_,i)=>i),contentGeneration:4},requestHeader:()=>({config:route}),deriveMessages:()=>history};
    const calls=[];
    const serviceFor=()=>({config,compactRegion:async (start,end)=>calls.push([start,end])});
    const ctx = {get:k=>k==='agentPresets'?{serviceFor}:undefined,tokenMeter:{
      estimateMessage:m=>8+Math.ceil(m.content[0].text.length/4),
      measure:()=>({totalTokens:373861,nodes:history.map((_,seq)=>({seq,tokens:50000}))})
    },llm:{resolveModelInfo:async()=>{
      if(reason==='changed') session.seq++;
      if(reason==='cancel') abort.abort();
      return {context:{contextWindow:capacity}};
    }}};
    await compactBeforeInput(ctx,{session},[input],abort.signal);
    assert.deepEqual(calls,reason==='cross'?[[1,4]]:[]);
  }
});

test('原始生成回归，两次调用时识别先命中随后归零的上报', () => {
  const raw=[{input:57382,read:0,output:1178},{input:57730,read:57383,output:394},{input:115545,read:0,output:158}];
  const rows=[raw[0],{...raw[2],output:552}];
  assert.equal(diagnose(rows,raw).hiddenHits,1);
  assert.equal(diagnose(rows,raw).rows[1].reportedRead,0);
  assert.equal(diagnose([raw[0]],[raw[0]]).hiddenHits,0);
  assert.throws(()=>diagnose(rows,raw.slice(0,2)),/Unmatched/);
  const z={input:2,read:0,output:0};
  assert.throws(()=>diagnose([z,z],[z,z,z]),/Ambiguous/);
  assert.throws(()=>diagnose([z],[{...z,read:-1}]),/Invalid/);
});

if (agy) test('与本机 agy-tui 的真实组装函数和重名规则逐项对照', async () => {
  const {turnOf,INPUT_BUDGET}=await ref('index.mjs');
  const {shortenTools}=await ref('tool-names.mjs');
  assert.equal(INPUT_BYTES,INPUT_BUDGET);
  const all=[...list,{name:toolNames(list).get(longName).slice(10)}];
  assert.deepEqual([...toolNames(all).values()],shortenTools(all).map(x=>'mcp_tools_'+x.name));
  const wire=[{role:'user',content:' 日期 '},{role:'assistant',content:'',tool_calls:[{id:'call-A',function:{name:'mcp_tools_run_code',arguments:tool.content[0].arguments}}]},{role:'tool',tool_call_id:'call-A',content:reply.content}];
  assert.equal(turnOf(wire,Infinity).prompt,rendered);
  for(const delta of [-1,0,1]) {
    const amount=INPUT_BYTES+delta;
    const pad='a'.repeat(amount-Buffer.byteLength(rendered+'\n\nUser: '));
    const real=turnOf([...wire,user(pad)],Infinity);
    assert.equal(continuationBytes([...head,user(pad)]), Buffer.byteLength(real.prompt));
  }
});
