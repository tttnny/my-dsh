import { readFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';

function valid(n) { return Number.isSafeInteger(n) && n >= 0; }

export function diagnose(gateway, calls) {
  if (!Array.isArray(gateway) || !Array.isArray(calls) || !gateway.length || !calls.length) throw Error('Expected nonempty request and generation arrays');
  for (const row of [...gateway,...calls]) {
    if (!row || ![row.input,row.output,row.read,row.write ?? 0].every(valid)) throw Error('Invalid token count');
  }
  let paths = new Map([[0, []]]);
  for (const row of gateway) {
    const next = new Map();
    for (const [start, path] of paths) {
      let sum = 0;
      for (let j=start; j<calls.length; j++) {
        const c = calls[j];
        sum += c.output;
        if (sum > row.output) break;
        if (sum !== row.output || c.input !== row.input || c.read !== row.read || (c.write ?? 0) !== (row.write ?? 0)) continue;
        const key = j+1;
        if (next.has(key) || !path) { next.set(key,null); continue; }
        const steps = calls.slice(start,key);
        next.set(key,[...path,{ first:start+1, last:key, reads:steps.map(v=>v.read), inputs:steps.map(v=>v.input),
          outputs:steps.map(v=>v.output), reportedRead:row.read, earlierHit:row.read===0 && steps.some(v=>v.read>0) }]);
      }
    }
    paths=next;
  }
  const rows=paths.get(calls.length);
  if (!rows) throw Error(rows===null ? 'Ambiguous generation boundaries' : 'Unmatched request or generation');
  return { requests:rows.length, generations:calls.length, multiple:rows.filter(x=>x.first!==x.last).length,
    hiddenHits:rows.filter(x=>x.earlierHit).length, rows };
}

async function readUsage(dbPath, dir) {
  const manifest = JSON.parse(readFileSync(join(dir,'package.json'),'utf8'));
  if (manifest.name !== '@magpie-community/opencode-agy-tui-auth') throw Error('Expected an installed agy-tui package');
  const mod = await import(pathToFileURL(resolve(dir,'live.mjs')).href);
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(dbPath,{readOnly:true});
  try {
    const calls = [];
    for (const row of db.prepare('SELECT data FROM gen_metadata ORDER BY idx').iterate()) {
      const c = mod.generationUsage(row.data);
      if (c) calls.push({input:c.input,read:c.read,write:c.write,output:c.output});
    }
    return calls;
  } finally { db.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [, , file, db, dir] = process.argv;
  if (!file || (db && !dir)) throw Error('Usage: node scripts/diagnose.mjs counts.json [conversation.db trusted-agy-tui-dir]');
  const {gateway, calls} = JSON.parse(readFileSync(file,'utf8'));
  const raw = db ? await readUsage(db,dir) : calls;
  process.stdout.write(JSON.stringify(diagnose(gateway, raw),null,2)+'\n');
}
