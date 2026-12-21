import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

export class EvidenceError extends Error {
  constructor(message, line = 1) {
    super(message);
    this.name = 'EvidenceError';
    this.line = line;
  }
}

function csv(input) {
  const data = input.replace(/^\uFEFF/, '');
  const rows = [];
  const token = /(?:"((?:[^"]|"")*)"|([^,"\r\n]*))(,|\r?\n|$)/y;
  let row = [];
  let line = 1;
  let rowLine = 1;
  while (token.lastIndex < data.length) {
    const match = token.exec(data);
    if (!match) throw new EvidenceError('CSV 引号或分隔符错误', line);
    if (row.length === 0) rowLine = line;
    row.push(match[1]?.replaceAll('""', '"') ?? match[2]);
    line += (match[0].match(/\r\n|\r|\n/g) ?? []).length;
    if (match[3] === ',') continue;
    if (row.length > 1 || row[0]) rows.push({ cells: row, line: rowLine });
    row = [];
  }
  if (row.length) rows.push({ cells: [...row, ''], line: rowLine });
  const headerRow = rows.shift();
  const header = headerRow?.cells;
  if (!header || !rows.length || new Set(header).size !== header.length) {
    throw new EvidenceError('CSV 需要唯一列名和至少一行数据', headerRow?.line ?? 1);
  }
  return rows.map(({ cells, line: sourceLine }) => {
    if (cells.length !== header.length) throw new EvidenceError('CSV 列数不符', sourceLine);
    return { values: Object.fromEntries(header.map((name, index) => [name, cells[index]])), line: sourceLine };
  });
}

function uint(value, field, line) {
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new EvidenceError(`缺少或无效的 ${field}`, line);
  }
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
  const rows = csv(input).map(({values:r, line: sourceLine}, i) => {
    const recordLine = i + 2;
    const ids = [r.response_id, r.response_id_prefix, r.response_prefix].filter(Boolean);
    for (const id of ids) {
      if (seen.has(id)) throw new EvidenceError('重复的 response_id 或前缀', sourceLine);
    }
    for (const id of ids) seen.add(id);
    const count = (key) => uint(r[key], key, sourceLine);
    const read = count('cache_read_tokens'), write = count('cache_write_tokens'), uncached = count('input_tokens');
    const total = uncached + read + write;
    const declared = r.total_input ?? r.total_input_tokens;
    if (!Number.isSafeInteger(total) || (declared !== undefined && total !== uint(declared, 'total_input', sourceLine))) {
      throw new EvidenceError('输入总量 total_input 与三项之和不符', sourceLine);
    }
    const stamp = r.time_local || r.time;
    const time = Date.parse(stamp);
    if (!Number.isFinite(time) || !/(Z|[+-]\d{2}:\d{2})$/i.test(stamp)) {
      throw new EvidenceError('缺少带时区的时间', sourceLine);
    }
    const resolution = 10 ** Math.max(0, 3 - (stamp.match(/[.](\d+)/)?.[1].length ?? 0));
    const kind = classify(r.request_type || r.phase || r.task);
    const item = { line:recordLine, kind, read, write, input:uncached, time, resolution, end:time+count('duration_ms'),
      route:JSON.stringify([r.served_model, r.effort, r.provider]) };
    const key = JSON.stringify([r.session_id || null,r.branch || null,r.test_group || null]);
    if (!singleSession && !r.session_id && !r.branch) {
      throw new EvidenceError('缺少 session_id / branch，请先确认是单会话再加 --single-session', sourceLine);
    }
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

const HELP = [
  '用法：node tools/cache-evidence.mjs [--single-session] [--check] <CSV>',
  '',
  '汇总用量导出的缓存读写与相邻请求时序。',
  '',
  '位置参数：',
  '  <CSV>              导出的 CSV 文件',
  '',
  '选项：',
  '  -h, --help         显示本帮助并退出',
  '  --single-session   单会话导出：没有 session_id / branch 列时也接受',
  '  --check            只校验：通过退出 0 且不输出 JSON，失败退出 1',
  '',
  '只读：读取 CSV，不写文件、不联网。',
].join('\n');

function diagnose(file, error) {
  const line = Number.isInteger(error?.line) && error.line > 0 ? error.line : 1;
  const message = error instanceof EvidenceError ? error.message : '无法读取或解析 CSV';
  console.error(`${file}:${line}: ${message}`);
}

if (resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(HELP);
  } else {
    const unknown = argv.filter((arg) => arg.startsWith('-') && !/^--(?:single-session|check)(?:=|$)/.test(arg));
    if (unknown.length > 0) {
      console.error(`cache-evidence: 认不得的参数 ${unknown.join('、')}；用 --help 看用法`);
      process.exit(2);
    }
    const {values,positionals} = parseArgs({args:argv, allowPositionals:true, options:{
      'single-session':{type:'boolean'},
      check:{type:'boolean'},
    }});
    if (positionals.length !== 1) {
      console.error('cache-evidence: 用法 node tools/cache-evidence.mjs [--single-session] [--check] <CSV>；用 --help 看完整用法');
      process.exit(2);
    }
    const file = positionals[0];
    if (values.check) {
      try {
        evidence(readFileSync(file, 'utf8'), {singleSession:values['single-session']});
      } catch (error) {
        diagnose(file, error);
        process.exitCode = 1;
      }
    } else {
      console.log(JSON.stringify(evidence(readFileSync(file, 'utf8'), {singleSession:values['single-session']}), null, 2));
    }
  }
}
