import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliDecompressSync } from 'node:zlib';

import { CJK_UNICODE_RANGES } from '../src/shared/fonts.ts';

const KNOWN_WOFF2_TAGS = [
  'cmap', 'head', 'hhea', 'hmtx', 'maxp', 'name', 'OS/2', 'post', 'cvt ', 'fpgm', 'glyf', 'loca',
  'prep', 'CFF ', 'VORG', 'EBDT', 'EBLC', 'gasp', 'hdmx', 'kern', 'LTSH', 'PCLT', 'VDMX', 'vhea',
  'vmtx', 'BASE', 'GDEF', 'GPOS', 'GSUB', 'EBSC', 'JSTF', 'MATH', 'CBDT', 'CBLC', 'COLR', 'CPAL',
  'SVG ', 'sbix', 'acnt', 'avar', 'bdat', 'bloc', 'bsln', 'cvar', 'fdsc', 'feat', 'fmtx', 'fvar',
  'gvar', 'hsty', 'just', 'lcar', 'mort', 'morx', 'opbd', 'prop', 'trak', 'Zapf', 'Silf', 'Glat',
  'Gloc', 'Feat', 'Sill',
];

function readUIntBase128(buf, offset) {
  let accum = 0;
  for (let i = 0; i < 5; i += 1) {
    const byte = buf[offset + i];
    assert.ok(!(i === 0 && byte === 0x80), 'invalid leading zero in UIntBase128');
    assert.ok((accum & 0xfe000000) === 0, 'UIntBase128 overflow');
    accum = (accum << 7) | (byte & 0x7f);
    if ((byte & 0x80) === 0) return [accum, offset + i + 1];
  }
  throw new Error('unterminated UIntBase128');
}

function parseSfntTables(buf) {
  const numTables = buf.readUInt16BE(4);
  const tables = new Map();
  for (let i = 0; i < numTables; i += 1) {
    const entry = 12 + i * 16;
    const tag = buf.subarray(entry, entry + 4).toString('latin1');
    const offset = buf.readUInt32BE(entry + 8);
    const length = buf.readUInt32BE(entry + 12);
    tables.set(tag, buf.subarray(offset, offset + length));
  }
  return tables;
}

function parseWoff2Tables(buf) {
  assert.equal(buf.subarray(0, 4).toString('latin1'), 'wOF2');
  const flavor = buf.subarray(4, 8).toString('latin1');
  assert.equal(flavor, 'OTTO');
  const numTables = buf.readUInt16BE(12);
  const totalCompressedSize = buf.readUInt32BE(20);
  let pos = 48;
  const entries = [];
  for (let i = 0; i < numTables; i += 1) {
    const flags = buf[pos];
    pos += 1;
    const tagIndex = flags & 0x3f;
    const transformVersion = (flags >>> 6) & 0x03;
    let tag;
    if (tagIndex === 63) {
      tag = buf.subarray(pos, pos + 4).toString('latin1');
      pos += 4;
    } else {
      tag = KNOWN_WOFF2_TAGS[tagIndex];
    }
    let origLength;
    [origLength, pos] = readUIntBase128(buf, pos);
    let streamLength = origLength;
    const hasTransformLength =
      ((tag === 'glyf' || tag === 'loca') && transformVersion === 0)
      || (tag !== 'glyf' && tag !== 'loca' && transformVersion !== 0);
    if (hasTransformLength) {
      [streamLength, pos] = readUIntBase128(buf, pos);
    }
    entries.push({ tag, streamLength });
  }
  const stream = brotliDecompressSync(buf.subarray(pos, pos + totalCompressedSize));
  const tables = new Map();
  let offset = 0;
  for (const { tag, streamLength } of entries) {
    tables.set(tag, stream.subarray(offset, offset + streamLength));
    offset += streamLength;
  }
  return tables;
}

function readWeightClass(tables) {
  const os2 = tables.get('OS/2');
  assert.ok(os2 && os2.byteLength >= 6, 'missing OS/2 table');
  return os2.readUInt16BE(4);
}

function readNames(tables) {
  const nameTable = tables.get('name');
  assert.ok(nameTable && nameTable.byteLength >= 6, 'missing name table');
  const count = nameTable.readUInt16BE(2);
  const stringOffset = nameTable.readUInt16BE(4);
  const byId = new Map();
  for (let i = 0; i < count; i += 1) {
    const rec = 6 + i * 12;
    const platformId = nameTable.readUInt16BE(rec);
    const encodingId = nameTable.readUInt16BE(rec + 2);
    const nameId = nameTable.readUInt16BE(rec + 6);
    const length = nameTable.readUInt16BE(rec + 8);
    const offset = nameTable.readUInt16BE(rec + 10);
    const raw = nameTable.subarray(stringOffset + offset, stringOffset + offset + length);
    let text;
    if (platformId === 3 || platformId === 0) {
      const chars = [];
      for (let j = 0; j + 1 < raw.byteLength; j += 2) {
        chars.push(String.fromCharCode(raw.readUInt16BE(j)));
      }
      text = chars.join('');
    } else if (platformId === 1 && encodingId === 0) {
      text = raw.toString('latin1');
    } else {
      continue;
    }
    if (!byId.has(nameId)) byId.set(nameId, new Set());
    byId.get(nameId).add(text);
  }
  return byId;
}

function readCmap(tables) {
  const cmap = tables.get('cmap');
  assert.ok(cmap && cmap.byteLength >= 4, 'missing cmap table');
  const numTables = cmap.readUInt16BE(2);
  let format12Offset = -1;
  let format4Offset = -1;
  for (let i = 0; i < numTables; i += 1) {
    const rec = 4 + i * 8;
    const platformId = cmap.readUInt16BE(rec);
    const encodingId = cmap.readUInt16BE(rec + 2);
    const offset = cmap.readUInt32BE(rec + 4);
    const format = cmap.readUInt16BE(offset);
    if (format === 12 && (platformId === 3 || platformId === 0)) {
      format12Offset = offset;
    } else if (format === 4 && (platformId === 3 && encodingId === 1 || platformId === 0)) {
      format4Offset = offset;
    }
  }
  const codepoints = new Set();
  if (format12Offset !== -1) {
    const numGroups = cmap.readUInt32BE(format12Offset + 12);
    for (let i = 0; i < numGroups; i += 1) {
      const group = format12Offset + 16 + i * 12;
      const start = cmap.readUInt32BE(group);
      const end = cmap.readUInt32BE(group + 4);
      for (let cp = start; cp <= end; cp += 1) codepoints.add(cp);
    }
    return codepoints;
  }
  assert.ok(format4Offset !== -1, 'missing Unicode cmap subtable');
  const segCount = cmap.readUInt16BE(format4Offset + 6) / 2;
  const endCodesOffset = format4Offset + 14;
  const startCodesOffset = endCodesOffset + segCount * 2 + 2;
  const idDeltaOffset = startCodesOffset + segCount * 2;
  const idRangeOffsetBase = idDeltaOffset + segCount * 2;
  for (let i = 0; i < segCount; i += 1) {
    const end = cmap.readUInt16BE(endCodesOffset + i * 2);
    const start = cmap.readUInt16BE(startCodesOffset + i * 2);
    if (start === 0xffff && end === 0xffff) continue;
    const idDelta = cmap.readInt16BE(idDeltaOffset + i * 2);
    const idRangeOffset = cmap.readUInt16BE(idRangeOffsetBase + i * 2);
    for (let cp = start; cp <= end; cp += 1) {
      let glyphId;
      if (idRangeOffset === 0) {
        glyphId = (cp + idDelta) & 0xffff;
      } else {
        const ptr = idRangeOffsetBase + i * 2 + idRangeOffset + (cp - start) * 2;
        glyphId = cmap.readUInt16BE(ptr);
        if (glyphId !== 0) glyphId = (glyphId + idDelta) & 0xffff;
      }
      if (glyphId !== 0) codepoints.add(cp);
    }
  }
  return codepoints;
}

function parseUnicodeRanges(ranges) {
  return ranges.map((spec) => {
    const match = /^U\+([0-9A-F]+)(?:-([0-9A-F]+))?$/i.exec(spec);
    assert.ok(match, `invalid unicode range: ${spec}`);
    const start = Number.parseInt(match[1], 16);
    const end = match[2] === undefined ? start : Number.parseInt(match[2], 16);
    return { spec, start, end };
  });
}

const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
const directory = join(root, 'assets/fonts');
const parsedRanges = parseUnicodeRanges(CJK_UNICODE_RANGES);

const anthropicSpecs = [
  { file: 'AnthropicSerifWebText.ttf', family: 'Anthropic Serif Web Text', weight: 400 },
  { file: 'AnthropicSansWebText.ttf', family: 'Anthropic Sans Web Text', weight: 400 },
  { file: 'AnthropicMonoWeb.ttf', family: 'Anthropic Mono Web', weight: 400 },
];

for (const spec of anthropicSpecs) {
  const path = join(directory, spec.file);
  assert.ok(statSync(path).size > 50_000, `${spec.file} is too small`);
  const buf = readFileSync(path);
  assert.ok(buf.subarray(0, 4).equals(Buffer.from([0, 1, 0, 0])), `${spec.file} is not a TrueType font`);
  const tables = parseSfntTables(buf);
  assert.equal(readWeightClass(tables), spec.weight, `${spec.file} weight mismatch`);
  const names = readNames(tables);
  assert.ok(names.get(1)?.has(spec.family), `${spec.file} family name mismatch`);
  const cmap = readCmap(tables);
  for (let cp = 0x20; cp <= 0x7e; cp += 1) {
    assert.ok(cmap.has(cp), `${spec.file} missing ASCII U+${cp.toString(16)}`);
  }
}

const notoSpecs = [
  { file: 'NotoSerifSC-Medium.woff2', family: 'Noto Serif SC', subfamily: 'Medium', weight: 500 },
  { file: 'NotoSerifSC-Bold.woff2', family: 'Noto Serif SC', subfamily: 'Bold', weight: 700 },
  { file: 'NotoSansSC-Regular.woff2', family: 'Noto Sans SC', subfamily: 'Regular', weight: 400 },
  { file: 'NotoSansSC-Medium.woff2', family: 'Noto Sans SC', subfamily: 'Medium', weight: 500 },
  { file: 'NotoSansSC-Bold.woff2', family: 'Noto Sans SC', subfamily: 'Bold', weight: 700 },
];

const requiredCjk = Array.from('探索未至之境通用设置插件市场毖耪谰锨赢繁墨饕餮丌丬乇、。〇《》「」『』【】，！？（）￥㑇𠅤');
const forbiddenCodepoints = [
  0x0041,
  0x0061,
  0x0030,
  0x00a0,
  0x2014,
  0x201c,
  0x2026,
  0x3042,
  0x30a2,
  0x3105,
];

let baselineCmap = null;

for (const spec of notoSpecs) {
  const path = join(directory, spec.file);
  assert.ok(statSync(path).size > 1_000_000, `${spec.file} is too small`);
  const buf = readFileSync(path);
  const tables = parseWoff2Tables(buf);
  assert.equal(readWeightClass(tables), spec.weight, `${spec.file} OS/2 weight mismatch`);
  const names = readNames(tables);
  const allNameStrings = [...names.values()].flatMap((set) => [...set]);
  assert.ok(
    allNameStrings.some((value) => value.includes(spec.family)),
    `${spec.file} missing family ${spec.family}`,
  );
  assert.ok(
    allNameStrings.some((value) => value.includes(spec.subfamily)),
    `${spec.file} missing subfamily ${spec.subfamily}`,
  );
  assert.ok(
    allNameStrings.every((value) => !value.includes('ExtraLight')),
    `${spec.file} unexpectedly contains ExtraLight`,
  );
  const cmap = readCmap(tables);
  assert.ok(cmap.size >= 8400, `${spec.file} cmap too small: ${cmap.size}`);
  for (const ch of requiredCjk) {
    const cp = ch.codePointAt(0);
    assert.ok(cmap.has(cp), `${spec.file} missing required CJK U+${cp.toString(16)} (${ch})`);
  }
  for (const cp of forbiddenCodepoints) {
    assert.ok(!cmap.has(cp), `${spec.file} unexpectedly contains U+${cp.toString(16)}`);
  }
  for (const cp of cmap) {
    const matched = parsedRanges.some(({ start, end }) => cp >= start && cp <= end);
    assert.ok(matched, `${spec.file} codepoint U+${cp.toString(16)} falls outside CJK_UNICODE_RANGES`);
  }
  for (const { spec: rangeSpec, start, end } of parsedRanges) {
    let hit = false;
    for (const cp of cmap) {
      if (cp >= start && cp <= end) {
        hit = true;
        break;
      }
    }
    assert.ok(hit, `${spec.file} has zero glyphs in CJK_UNICODE_RANGES entry ${rangeSpec}`);
  }
  if (baselineCmap === null) {
    baselineCmap = cmap;
  } else {
    assert.equal(cmap.size, baselineCmap.size, `${spec.file} cmap size differs from baseline`);
    for (const cp of baselineCmap) {
      assert.ok(cmap.has(cp), `${spec.file} missing baseline codepoint U+${cp.toString(16)}`);
    }
  }
}

console.log('test-fonts: PASS');
