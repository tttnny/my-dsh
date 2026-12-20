import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

function csv(input) {
  const data = input.replace(/^\uFEFF/, '');
  const rows = [];
  const token = /(?:"((?:[^"]|"")*)"|([^,"\r\n]*))(,|\r?\n|$)/y;
  let row = [];
  while (token.lastIndex < data.length) {
    const match = token.exec(data);
    if (!match) throw Error(`CSV 第 ${rows.length+1} 条引号或分隔符错误`);
    row.push(match[1]?.replaceAll('""', '"') ?? match[2]);
    if (match[3] === ',') continue;
    if (row.length > 1 || row[0]) rows.push(row);
    row = [];
  }
  if (row.length) rows.push([...row, '']);
  const header = rows.shift();
  if (!header || !rows.length || new Set(header).size !== header.length) throw Error('需要唯一列名和至少一行数据');
  return rows.map((cells, i) => {
    if (cells.length !== header.length) throw Error(`CSV 第 ${i+2} 条列数不符`);
    return Object.fromEntries(header.map((name,j) => [name, cells[j]]));
  });
}

function uint(value, field, line) {
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) throw Error(`第 ${line} 条缺少或无效的 ${field}`);
  return Number(value);
}

const main = new Set(['主任务','主回答','回答','工具调用','摘要前续步','摘要后续步','分叉首步','摘要后首步','结论']);
function classify(name) {
  if (main.has(name)) return 'main';
  if (name === '追问建议') return 'prediction';
  if (name === '定期报告' || name === 'Timeline') return 'timeline';
  if (name === '摘要' || name === '自动摘要') return 'summary';
  if (name === '自动标题' || name === '标题') return 'title';
  return 'other';
}

function totals(items) {
  const sum = key => items.reduce((total, item) => total + BigInt(item[key]), 0n);
  const cached = sum('read'), input = sum('input'), write = sum('write');
  const total = cached + input + write;
  return { requests:items.length, input:String(input), read:String(cached), write:String(write), total:String(total),
    hitPercent:total ? Number((cached*10000n + total/2n)/total)/100 : null };
}

function timing(items, kind) {
  const result = { after:0, afterWithRead:0, overlap:0, uncertain:0, missing:0, intervening:0 };
  let next, intervening = false;
  for (const item of items.toReversed()) {
    if (item.kind === 'main') { next = item; intervening = false; continue; }
    if (item.kind !== kind) { intervening = true; continue; }
    if (!next) result.missing++;
    else if (next.time < item.time + item.resolution) result.uncertain++;
    else if (intervening || next.route !== item.route) result.intervening++;
    else if (next.time >= item.end + item.resolution) {
      result.after++;
      if (next.read > 0) result.afterWithRead++;
    } else if (next.time >= item.time + item.resolution && next.time + next.resolution <= item.end) result.overlap++;
    else result.uncertain++;
    intervening = true;
  }
  return result;
}

export function evidence(input, {singleSession = false} = {}) {
  const seen = new Set(), grouped = new Map();
  const rows = csv(input).map((r,i) => {
    const line = i + 2;
    const id = r.response_id || r.response_id_prefix || r.response_prefix;
    if (id && seen.has(id)) throw Error(`第 ${line} 条重复的响应标识`);
    if (id) seen.add(id);
    const count = (key) => uint(r[key], key, line);
    const read = count('cache_read_tokens'), write = count('cache_write_tokens'), uncached = count('input_tokens');
    const total = uncached + read + write;
    const declared = r.total_input ?? r.total_input_tokens;
    if (!Number.isSafeInteger(total) || (declared !== undefined && total !== uint(declared, 'total_input', line))) throw Error(`第 ${line} 条输入总量不符`);
    const stamp = r.time_local || r.time;
    const time = Date.parse(stamp);
    if (!Number.isFinite(time) || !/(Z|[+-]\d{2}:\d{2})$/i.test(stamp)) throw Error(`第 ${line} 条缺少带时区的时间`);
    const resolution = 10 ** Math.max(0, 3 - (stamp.match(/[.](\d+)/)?.[1].length ?? 0));
    const kind = classify(r.request_type || r.phase || r.task);
    const item = { line, kind, read, write, input:uncached, time, resolution, end:time+count('duration_ms'),
      route:JSON.stringify([r.served_model, r.effort, r.provider]) };
    const key = JSON.stringify([r.session_id || null,r.branch || null,r.test_group || null]);
    if (!singleSession && !r.session_id && !r.branch) throw Error('缺少会话或分支，请先确认是单会话再加 --single-session');
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(item);
    return item;
  });
  const groups = [...grouped.values()].map((items,i) => {
    const firstRow = items[0].line;
    items.sort((a,b) => a.time-b.time || Number(a.kind === 'main') - Number(b.kind === 'main'));
    return { group:i+1, firstRow, ...totals(items), prediction:timing(items,'prediction'), timeline:timing(items,'timeline') };
  });
  const byType = Object.fromEntries([...new Set(rows.map(r => r.kind))].map(k => [k, totals(rows.filter(r => r.kind === k))]));
  return { evidence:'observed', interpretation:'仅描述输入用量和相邻请求时序，无法据此推断因果或长期命中率。',
    responseIds:seen.size, overall:totals(rows), byType, groups };
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const {values,positionals} = parseArgs({allowPositionals:true, options:{'single-session':{type:'boolean'}}});
  if (positionals.length !== 1) throw Error('用法 node tools/cache-evidence.mjs [--single-session] <CSV>');
  console.log(JSON.stringify(evidence(readFileSync(positionals[0], 'utf8'), {singleSession:values['single-session']}), null, 2));
}
