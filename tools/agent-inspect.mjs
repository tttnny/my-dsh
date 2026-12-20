function bounded(value, cap) {
  if (!Number.isSafeInteger(value) || value < 1 || value > cap) throw RangeError(`Expected integer in 1..${cap}`);
  return value;
}

function clip(text, size, focus = 0) {
  if (text.length <= size) return text;
  const start = Math.max(0, Math.min(text.length - size, focus - Math.floor(size / 3)));
  return (start ? '…' : '') + text.slice(start, start + size) + (start + size < text.length ? '…' : '');
}

export async function search(tools, pattern, {path, include, literal = true, limit = 12, maxLineLength = 160} = {}) {
  if (typeof pattern !== 'string' || !pattern || /[\n\r]/.test(pattern)) throw Error('Expected a non-empty single-line pattern');
  bounded(limit, 250); bounded(maxLineLength, 2000);
  const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const result = await tools.grep({ pattern:literal ? escaped : pattern, ...(path ? {path} : {}), ...(include ? {include} : {}) });
  const matches = result.matches.slice(0, limit).map(m => ({...m, line:clip(m.line, maxLineLength, literal ? m.line.indexOf(pattern) : 0)}));
  return { returned:matches.length, observed:result.matches.length,
    capped:result.matches.length >= 250 || !!result.incomplete, matches, ...(result.incomplete ? {incomplete:result.incomplete} : {}) };
}

export async function ranges(tools, file, spans, {maxLineLength = 180} = {}) {
  bounded(maxLineLength, 2000);
  bounded(spans.length, 16);
  const merged = [];
  for (const [start,end] of [...spans].sort((a,b) => a[0]-b[0])) {
    bounded(start, Number.MAX_SAFE_INTEGER); bounded(end, Number.MAX_SAFE_INTEGER);
    if (start > end) throw RangeError('Range start exceeds end');
    const last = merged.at(-1);
    if (last && start <= last.end + 1) last.end = Math.max(last.end,end);
    else merged.push({start,end});
  }
  bounded(merged.reduce((n,s) => n+s.end-s.start+1, 0), 200);
  const chunks = await Promise.all(merged.map(({start,end}) => tools.read({file_path:file, offset:start, limit:end-start+1})));
  return chunks.flatMap(c => c.lines.map(l => `${l.number} ${clip(l.text,maxLineLength)}`)).join('\n');
}

export function commandSummary(result, {limit = 10, maxLineLength = 180} = {}) {
  bounded(limit, 80); bounded(maxLineLength, 2000);
  if (result.kind !== 'foreground') return {kind:result.kind,jobId:result.jobId};
  const compact = ({text, truncated, spillPath}) => {
    const rows = text ? text.trimEnd().split(/\r?\n/) : [];
    const selected = rows.slice(-limit);
    return { lines:rows.length, truncated:truncated || rows.length > limit || selected.some(line => line.length > maxLineLength),
      tail:selected.map(line => clip(line, maxLineLength)), ...(spillPath ? {spillPath} : {}) };
  };
  return {exitCode:result.exitCode, signal:result.signal, aborted:result.aborted, timedOut:result.timedOut,
    stdout:compact(result.stdout), stderr:compact(result.stderr)};
}

export function toolSummary(events, since = 0) {
  const types = new Map(), errors = new Map();
  let results = 0, failed = 0, large = 0, largest = 0;
  const count = (map,k) => map.set(k,(map.get(k) ?? 0)+1);
  for (const event of events) {
    if (since && !(event.time >= since)) continue;
    if (typeof event.type !== 'string') continue;
    count(types,event.type);
    if (event.type !== 'tool/result') continue;
    const m = event.data?.message;
    const text = (m?.content ?? []).filter(b => b.type === 'text').map(b => b.text).join('');
    results++;
    largest = Math.max(largest,text.length);
    if (text.length > 4096) large++;
    if (!m?.isError && !event.data?.error) continue;
    failed++;
    const kind = /grep pattern rejected|regex parse error/i.test(text) ? 'invalid-pattern'
      : /No such file or directory|ENOENT/.test(text) ? 'missing-file'
      : /Patch rejected/.test(text) ? 'patch-rejected'
      : /ReferenceError|TypeError|SyntaxError|RangeError/.exec(text)?.[0] ?? 'other';
    count(errors,kind);
  }
  return {types:Object.fromEntries(types),results,failed,errors:Object.fromEntries(errors),over4096Chars:large,largestChars:largest};
}
