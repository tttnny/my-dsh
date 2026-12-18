import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evidence } from '../../tools/cache-evidence.mjs';
import { commandSummary, ranges, search, toolSummary } from '../../tools/agent-inspect.mjs';

const header = 'time,request_type,duration_ms,input_tokens,cache_read_tokens,cache_write_tokens,total_input,branch,response_prefix,task';
const sample = (t,k,ms,input,read,write,branch,id) => `2026-01-01T00:00:${t}Z,${k},${ms},${input},${read},${write},${input+read+write},${branch},${id},"a,b"`;
const parse = (...rows) => evidence([header,...rows].join('\r\n'));

test('加权分母包含缓存写，分支不串联，解析带换行和双引号的材料', () => {
  const p = sample('00','追问建议',200,10,80,10,1,'a').replace('a,b','a,""b""\nabc');
  const r = parse(p,sample('02','主任务',1,900,0,0,2,'b'));
  assert.equal(r.overall.hitPercent,8);
  assert.equal(r.byType.prediction.hitPercent,80);
  assert.equal(r.groups[0].prediction.missing,1);
  assert.equal(r.groups[1].firstRow,3);
  assert.equal(parse(sample('02','主任务',1,0,0,0,1,'zero')).overall.hitPercent,null);
  assert.doesNotMatch(JSON.stringify(r),/abc/);
});

test('同秒和重叠的后台请求不能算作已完成，摘要和无后续单独报告', () => {
  const pair = (t,k,ms=500,read=10) => sample(t,k,ms,2,read,0,1,t+k);
  const r=parse(pair('00','追问建议',8051),pair('04','主任务'),pair('05','定期报告',30000),pair('05','主任务'),
    pair('12','追问建议'),pair('13','自动摘要'),pair('19','主任务'),pair('20','追问建议'),pair('22','主任务'),
    pair('23','追问建议'),pair('27','主任务',200,0),pair('30','追问建议'));
  assert.deepEqual(r.groups[0].prediction,{after:2,afterWithRead:1,overlap:1,uncertain:0,missing:1,intervening:1});
  assert.equal(r.groups[0].timeline.uncertain,1);
  assert.equal(r.evidence,'observed');
});

test('拒绝字段缺失、重复请求、合计错误和隐式合并的会话', () => {
  const row=sample('01','主任务',1,1,9,0,1,'a');
  assert.throws(()=>parse(row,row),/重复/);
  assert.throws(()=>parse(row.replace(',10,',',11,')),/总量/);
  assert.throws(()=>parse(row.replace(',9,',',,')),/cache_read/);
  assert.throws(()=>parse(row.replace(',1,a,',',,a,')),/single-session/);
  assert.throws(()=>parse(row.slice(0,-1)),/CSV/);
  assert.throws(()=>parse(row.replace('01Z','01')),/时区/);
});

test('纯文本查询按字面转义，输出限制与截断标记单独计算', async () => {
  const literal = 'serviceFor([a.*?]^${}()|+\\';
  const tools = { async grep({pattern}) {
    assert.equal(new RegExp(pattern).test(literal), true);
    return {matches:Array.from({length:250},()=>({line:'a'.repeat(350)+literal})), incomplete:'partial'};
  }};
  const r=await search(tools,literal,{limit:1,maxLineLength:80});
  assert.equal(r.observed,250);assert.equal(r.capped,true);assert.equal(r.returned,1);
  assert.ok(r.matches[0].line.endsWith(literal));
  assert.equal(r.incomplete,'partial');
});

test('合并重叠区间，超预算时不读取文件', async () => {
  const calls=[];
  const tools = { async read({offset,limit}) {calls.push([offset,limit]); return {lines:[{number:offset,text:'ok'}]};} };
  assert.equal(await ranges(tools,'dummy',[[10,11],[2,4],[3,5]]),'2 ok\n10 ok');
  await assert.rejects(ranges(tools,'dummy',[[1,201]]),RangeError);
  assert.deepEqual(calls,[[2,4],[10,2]]);
});

test('精简命令输出保留退出状态、后台任务和完整日志位置',()=>{
  const result=commandSummary({kind:'foreground',exitCode:7,stdout:{text:'one\ntwo\n',truncated:false},
    stderr:{text:'error',truncated:true,spillPath:'trace'}},{limit:1});
  assert.equal(result.exitCode,7);assert.equal(result.stdout.truncated,true);
  assert.deepEqual(result.stdout.tail,['two']);assert.equal(result.stderr.spillPath,'trace');
  assert.equal(commandSummary({kind:'promoted',jobId:'abc'}).jobId,'abc');
});

test('只统计实际失败的工具事件，成功返回的错误样例不计入失败', () => {
  const event = isError=>({time:5,type:'tool/result',data:{message:{isError,content:[{type:'text',text:'grep pattern rejected: private'}]}}});
  const r=toolSummary([event(false),event(true),{...event(true),time:1}],2);
  assert.equal(r.results,2);assert.equal(r.failed,1);assert.equal(r.errors['invalid-pattern'],1);
  assert.doesNotMatch(JSON.stringify(r),/private/);
});
