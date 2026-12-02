
export interface MarkdownSegment {
  readonly kind: 'prose' | 'code';
  readonly text: string;
}

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})/;
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*\r?$/;

function closesFence(open: string, line: string): boolean {
  const close = FENCE_CLOSE.exec(line);
  if (!close) return false;
  const marker = close[1] ?? '';
  return marker[0] === open[0] && marker.length >= open.length;
}

export function splitMarkdownSegments(text: string): MarkdownSegment[] {
  const segments: MarkdownSegment[] = [];
  const lines = text.split('\n');
  let start = 0;
  let offset = 0;
  let fence: string | null = null;
  let kind: 'prose' | 'code' = 'prose';

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const last = i === lines.length - 1;
    const lineEnd = offset + line.length + (last ? 0 : 1);
    if (fence === null) {
      const open = FENCE_OPEN.exec(line);
      if (open) {
        if (offset > start) segments.push({ kind: 'prose', text: text.slice(start, offset) });
        start = offset;
        kind = 'code';
        fence = open[1] ?? '```';
      }
    } else if (closesFence(fence, line)) {
      segments.push({ kind: 'code', text: text.slice(start, lineEnd) });
      start = lineEnd;
      kind = 'prose';
      fence = null;
    }
    offset = lineEnd;
  }
  if (text.length > start) segments.push({ kind, text: text.slice(start) });
  return segments;
}

const LINE_SHAPE_PREFIX = /^[ \t]*(#{1,6}[ \t]|>+[ \t]?|[-*+][ \t]|\d{1,3}[.)][ \t])/;
const LINK_SPAN = /\[[^\]]*\]\(((?:[^()]|\([^()]*\))*)\)/g;
const LINK_DEF_LINE = /^( {0,3}\[[^\]]+\]:[ \t]*)(\S+)([ \t]*\r?)$/;

function markerClass(marker: string): string {
  if (marker === '') return '';
  const head = marker[0]!;
  if (head === '#') return 'h';
  if (head === '>') return 'q';
  if (head === '-' || head === '*' || head === '+') return 'l';
  return 'n';
}

function lineSignature(line: string): string {
  const marker = LINE_SHAPE_PREFIX.exec(line)?.[1]?.trim() ?? '';
  const cls = markerClass(marker);
  const indent =
    cls === '' ? (/^[ \t]*/.exec(line) ?? [''])[0].replace(/\t/g, '  ').length : 'i';
  const pipes = (line.match(/\|/g) ?? []).length;
  const links = (line.match(LINK_SPAN) ?? []).length + (LINK_DEF_LINE.test(line) ? 1 : 0);
  return `${indent}|${cls}|${pipes}|${links}`;
}

export interface ShapeRepair {
  text: string | null;
  error: string | null;
  missingContent?: boolean;
}

function isBlankLine(line: string): boolean {
  return line.trim() === '';
}

function indentWidth(line: string): number {
  return (/^[ \t]*/.exec(line) ?? [''])[0].replace(/\t/g, '  ').length;
}

function isStructuralLine(line: string): boolean {
  if (isBlankLine(line)) return false;
  return (
    LINE_SHAPE_PREFIX.test(line) ||
    line.includes('|') ||
    LINK_DEF_LINE.test(line) ||
    indentWidth(line) > 3
  );
}

function paragraphBlocks(text: string): string[][] {
  const blocks: string[][] = [];
  let cur: string[] | null = null;
  for (const line of text.split('\n')) {
    if (isBlankLine(line)) {
      if (cur !== null) blocks.push(cur);
      cur = null;
    } else {
      (cur ??= []).push(line);
    }
  }
  if (cur !== null) blocks.push(cur);
  return blocks;
}

function blockLinks(block: readonly string[]): number {
  let n = 0;
  for (const line of block) {
    n += (line.match(LINK_SPAN) ?? []).length + (LINK_DEF_LINE.test(line) ? 1 : 0);
  }
  return n;
}

function spliceLineShape(want: string, got: string): string {
  const w = LINE_SHAPE_PREFIX.exec(want);
  if (w === null) return got;
  const g = LINE_SHAPE_PREFIX.exec(got);
  if (g === null || markerClass((w[1] ?? '').trim()) !== markerClass((g[1] ?? '').trim())) {
    return got;
  }
  return `${w[0]}${got.slice(g[0].length)}`;
}

export function repairShape(original: string, translated: string): ShapeRepair {
  const wantLines = original.split('\n');
  const gotLines = translated.split('\n');
  const wantBlocks = paragraphBlocks(original);
  let gotBlocks = paragraphBlocks(translated);
  if (wantBlocks.length !== gotBlocks.length) {
    const wantFilled = wantLines.filter((line) => !isBlankLine(line));
    const gotFilled = gotLines.filter((line) => !isBlankLine(line));
    if (wantFilled.length !== gotFilled.length) {
      const short = wantFilled.length > gotFilled.length;
      return {
        text: null,
        error: short
          ? `content came back short (${wantFilled.length} lines -> ${gotFilled.length})`
          : `line count changed (${wantLines.length} -> ${gotLines.length})`,
        missingContent: short,
      };
    }
    for (let index = 0; index < wantFilled.length; index++) {
      const sw = lineSignature(wantFilled[index] ?? '');
      const sg = lineSignature(gotFilled[index] ?? '');
      if (sw !== sg) {
        return { text: null, error: `structure changed at line ${index + 1} (${sw} -> ${sg})` };
      }
    }
    let cursor = 0;
    gotBlocks = wantBlocks.map((block) => block.map(() => gotFilled[cursor++] ?? ''));
  }
  const repaired: string[][] = [];
  let hint = 0;
  for (let index = 0; index < wantBlocks.length; index++) {
    const wb = wantBlocks[index]!;
    const gb = gotBlocks[index] ?? [];
    while (hint < wantLines.length && wantLines[hint] !== wb[0]) hint++;
    const start = hint + 1;
    const wStruct = wb.filter(isStructuralLine);
    const gStruct = gb.filter(isStructuralLine);
    if (wStruct.length !== gStruct.length) {
      return { text: null, error: `structure changed at line ${start} (markers ${wStruct.length} -> ${gStruct.length})` };
    }
    if (isStructuralLine(wb[0] ?? '') !== isStructuralLine(gb[0] ?? '')) {
      return { text: null, error: `structure changed at line ${start} (block start swapped)` };
    }
    if (blockLinks(wb) !== blockLinks(gb)) {
      return { text: null, error: `structure changed at line ${start} (links ${blockLinks(wb)} -> ${blockLinks(gb)})` };
    }
    for (let k = 0; k < wStruct.length; k++) {
      const sw = lineSignature(wStruct[k] ?? '');
      const sg = lineSignature(gStruct[k] ?? '');
      if (sw !== sg) {
        return { text: null, error: `structure changed at line ${start} (${sw} -> ${sg})` };
      }
    }
    let cursor = 0;
    repaired.push(
      gb.map((line) => {
        if (!isStructuralLine(line)) return line;
        return spliceLineShape(wStruct[cursor++] ?? line, line);
      })
    );
    hint += wb.length;
  }
  const out: string[] = [];
  let bi = 0;
  let inBlock = false;
  for (const line of wantLines) {
    if (isBlankLine(line)) {
      inBlock = false;
      out.push(line);
      continue;
    }
    if (!inBlock) {
      out.push(...(repaired[bi++] ?? [line]));
      inBlock = true;
    }
  }
  return { text: out.join('\n'), error: null };
}

export function restoreLinkTargets(original: string, translated: string): string {
  const urls: string[] = [];
  for (const match of original.matchAll(LINK_SPAN)) urls.push(match[1] ?? '');
  let out = translated;
  if (urls.length > 0) {
    let cursor = 0;
    out = out.replace(LINK_SPAN, (span: string) => {
      const open = span.indexOf('(', span.lastIndexOf(']'));
      const close = span.lastIndexOf(')');
      const url = urls[cursor++] ?? '';
      return `${span.slice(0, open + 1)}${url}${span.slice(close)}`;
    });
  }
  const defs: string[] = [];
  for (const line of original.split('\n')) {
    const def = LINK_DEF_LINE.exec(line);
    if (def) defs.push(def[2] ?? '');
  }
  if (defs.length > 0) {
    let cursor = 0;
    out = out
      .split('\n')
      .map((line: string) => {
        const def = LINK_DEF_LINE.exec(line);
        if (!def) return line;
        return `${def[1] ?? ''}${defs[cursor++] ?? def[2] ?? ''}${def[3] ?? ''}`;
      })
      .join('\n');
  }
  return out;
}

export function linkCountsMatch(a: string, b: string): boolean {
  return blockLinks(a.split('\n')) === blockLinks(b.split('\n'));
}

