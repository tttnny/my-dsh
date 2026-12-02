
export interface MarkdownSegment {
  readonly kind: 'prose' | 'code';
  readonly text: string;
}

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})/;
const FENCE_CLOSE = /^ {0,3}(`{3,}|~{3,})[ \t]*\r?$/;
const LIST_ITEM = /^( {0,3}(?:[-*+]|\d{1,9}[.)]))(?:[ \t]+|(?=\r?$))/;
const BLOCK_QUOTE = /^ {0,3}>/;
const ATX_HEADING = /^ {0,3}#{1,6}(?:[ \t]|\r?$)/;
const SETEXT_UNDERLINE = /^ {0,3}(?:=+|-+)[ \t]*\r?$/;
const THEMATIC_BREAK = /^ {0,3}(?:(?:\*[ \t]*){3,}|(?:-[ \t]*){3,}|(?:_[ \t]*){3,})\r?$/;

function closesFence(open: string, line: string): boolean {
  const close = FENCE_CLOSE.exec(line);
  if (!close) return false;
  const marker = close[1] ?? '';
  return marker[0] === open[0] && marker.length >= open.length;
}

function markdownColumns(prefix: string): number {
  let columns = 0;
  for (const char of prefix) columns += char === '\t' ? 4 - (columns % 4) : 1;
  return columns;
}

export function splitMarkdownSegments(text: string): MarkdownSegment[] {
  const segments: MarkdownSegment[] = [];
  const lines = text.split('\n');
  let start = 0;
  let offset = 0;
  let fence: string | null = null;
  let indentedEnd: number | null = null;
  let listIndent: number | null = null;
  let canStartIndentedCode = true;

  function append(kind: MarkdownSegment['kind'], end: number): void {
    if (end > start) segments.push({ kind, text: text.slice(start, end) });
    start = end;
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const last = i === lines.length - 1;
    const lineEnd = offset + line.length + (last ? 0 : 1);
    const blank = isBlankLine(line);
    const indent = markdownColumns(/^[ \t]*/.exec(line)![0]);
    if (fence !== null) {
      if (closesFence(fence, line)) {
        append('code', lineEnd);
        fence = null;
        canStartIndentedCode = true;
      }
    } else if (indentedEnd !== null && (blank || indent >= 4)) {
      if (!blank) indentedEnd = lineEnd;
    } else {
      if (indentedEnd !== null) {
        append('code', indentedEnd);
        indentedEnd = null;
      }
      const open = FENCE_OPEN.exec(line);
      if (open) {
        append('prose', offset);
        fence = open[1] ?? '```';
        if (listIndent !== null && indent < listIndent) listIndent = null;
      } else if (blank) {
        canStartIndentedCode = true;
      } else if (listIndent === null || indent < listIndent) {
        if (indent >= 4 && canStartIndentedCode) {
          append('prose', offset);
          indentedEnd = lineEnd;
          listIndent = null;
        } else if (ATX_HEADING.test(line) || THEMATIC_BREAK.test(line) ||
          (!canStartIndentedCode && SETEXT_UNDERLINE.test(line))) {
          canStartIndentedCode = true;
          listIndent = null;
        } else {
          const item = LIST_ITEM.exec(line);
          if (item) {
            const width = markdownColumns(item[0]);
            const marker = item[1]!.length;
            const empty = isBlankLine(line.slice(item[0].length));
            listIndent = width - marker > 4 || empty ? marker + 1 : width;
            canStartIndentedCode = empty;
          } else {
            if (canStartIndentedCode || BLOCK_QUOTE.test(line)) listIndent = null;
            canStartIndentedCode = false;
          }
        }
      } else {
        canStartIndentedCode = false;
      }
    }
    offset = lineEnd;
  }
  if (indentedEnd !== null) append('code', indentedEnd);
  append(fence === null ? 'prose' : 'code', text.length);
  return segments;
}

const LINE_SHAPE_PREFIX = /^[ \t]*(#{1,6}[ \t]|>+[ \t]?|[-*+][ \t]|\d{1,3}[.)][ \t])/;
const LINK_DEF_LINE = /^( {0,3}\[[^\]]+\]:[ \t]*)(\S+)([ \t]*\r?)$/;

function* inlineLinkTargets(text: string): Generator<{ start: number; end: number }> {
  const opener = /\[(?:\\.|[^\]\\])*\]\(/g;
  while (opener.exec(text) !== null) {
    const start = opener.lastIndex;
    let depth = 1;
    for (let end = start; end < text.length; end++) {
      const char = text[end];
      if (char === '\\') {
        end++;
      } else if (char === '(') {
        depth++;
      } else if (char === ')' && --depth === 0) {
        yield { start, end };
        opener.lastIndex = end + 1;
        break;
      }
    }
  }
}

function linksOnLine(line: string): number {
  let count = LINK_DEF_LINE.test(line) ? 1 : 0;
  for (const _target of inlineLinkTargets(line)) count++;
  return count;
}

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
  const links = linksOnLine(line);
  return `${indent}|${cls}|${pipes}|${links}`;
}

export interface ShapeRepair {
  text: string | null;
  error: string | null;
  verifyParagraphs?: boolean;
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

function isLayoutSensitive(line: string): boolean {
  return isStructuralLine(line) || /(?: {2,}|\\)\r?$/.test(line);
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
  return block.reduce((count, line) => count + linksOnLine(line), 0);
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

export function repairShape(original: string, translated: string, paragraphsVerified = false): ShapeRepair {
  const wantLines = original.split('\n');
  const gotLines = translated.split('\n');
  const wantBlocks = paragraphBlocks(original);
  let gotBlocks = paragraphBlocks(translated);
  const wantFilled = wantBlocks.flat();
  const gotFilled = gotBlocks.flat();
  const blockCountChanged = wantBlocks.length !== gotBlocks.length;
  const layoutNeedsVerification = blockCountChanged
    ? wantFilled.length !== gotFilled.length || wantBlocks.some((block) => block.length > 1)
    : wantBlocks.some((block, index) => block.length !== gotBlocks[index]!.length);
  if (!paragraphsVerified && wantBlocks.length > 1 && layoutNeedsVerification) {
    const isWhitespaceReflow = original.replace(/\s/gu, '') === translated.replace(/\s/gu, '') &&
      !wantFilled.some(isLayoutSensitive) && !gotFilled.some(isLayoutSensitive);
    if (isWhitespaceReflow) return { text: translated, error: null };
    return { text: null, error: 'could not verify every source paragraph was translated', verifyParagraphs: true };
  }
  if (blockCountChanged) {
    if (wantFilled.length !== gotFilled.length) {
      return { text: null, error: `line count changed (${wantLines.length} -> ${gotLines.length})` };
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
  const targets = inlineLinkTargets(original);
  let out = '';
  let cursor = 0;
  for (const target of inlineLinkTargets(translated)) {
    const source = targets.next();
    if (source.done) break;
    out += translated.slice(cursor, target.start) + original.slice(source.value.start, source.value.end);
    cursor = target.end;
  }
  out += translated.slice(cursor);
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
