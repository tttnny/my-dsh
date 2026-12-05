export const IMPORT_BLOCK_END = '【/拷问作答】';

const formIdEncoder = new TextEncoder();
const FNV64_OFFSET_BASIS = 0xcbf29ce484222325n;
const FNV64_PRIME = 0x100000001b3n;

export function shortFormId(callId: unknown): string {
  const text = typeof callId === 'string' ? callId : '';
  const compact = text.replace(/:ptc:/g, '').replace(/[^0-9a-z]/gi, '').toLowerCase();
  return compact.length >= 4 ? compact.slice(-4) : compact.padStart(4, '0');
}

export function importBlockStart(callId: unknown): string {
  let hash = FNV64_OFFSET_BASIS;
  for (const byte of formIdEncoder.encode(String(callId))) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * FNV64_PRIME);
  }
  return `【拷问作答 #${hash.toString(36).padStart(13, '0')}】`;
}

export function versionTwoHeader(callId: unknown): string {
  return `【拷问作答 v2:${encodeURIComponent(String(callId))}】`;
}

type BlockOpening = { header: string; start: number; bodyStart: number };
type BlockRange = BlockOpening & { bodyEnd: number; end: number };
type BlockFormat = 'compatible' | 'short' | 'legacy';

export function* importBlocks(text: string): Generator<BlockRange> {
  let opening: BlockOpening | undefined;
  for (const match of text.matchAll(/(?:^|\n)(【(?:拷问作答(?: [^】\r\n]+)?|\/拷问作答)】)(?=\r?\n|$)/g)) {
    const header = match[1];
    const end = match.index + match[0].length;
    const start = end - header.length;
    if (header !== IMPORT_BLOCK_END) {
      opening = { header, start, bodyStart: end };
    } else if (opening !== undefined) {
      yield { ...opening, bodyEnd: start, end };
      opening = undefined;
    }
  }
}

export function findImportBlock(draft: string, callId: unknown, format: BlockFormat = 'compatible'): BlockRange | undefined {
  const firstHeader = format === 'legacy' ? `【拷问作答 ${shortFormId(callId)}】` : importBlockStart(callId);
  const fallbackHeader = format === 'compatible' ? versionTwoHeader(callId) : undefined;
  let fallback: BlockRange | undefined;
  for (const block of importBlocks(draft)) {
    if (block.header === firstHeader) return block;
    if (block.header === fallbackHeader && fallback === undefined) fallback = block;
  }
  return fallback;
}

export function importBlockBody(draft: unknown, callId: unknown, format: BlockFormat = 'compatible'): string | undefined {
  if (typeof draft !== 'string') return undefined;
  const block = findImportBlock(draft, callId, format);
  if (block === undefined) return undefined;
  return draft.slice(block.bodyStart, block.bodyEnd).replace(/^\r?\n/, '').replace(/\r?\n$/, '');
}
