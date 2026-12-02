
function randomTokenId(): string {
  let out = '';
  for (let i = 0; i < 4; i++) {
    out += 'abcdefghijklmnopqrstuvwxyz'[Math.floor(Math.random() * 26)];
  }
  return out;
}

export const REPLY_MAX_INPUT_TOKENS = 4096;
export const REPLY_MAX_OUTPUT_TOKENS = 8192;

const CJK_CHAR = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\u3000-\u303f\uff00-\uffef]/;

export function estimateTokens(text: string): number {
  let cjk = 0;
  for (const char of text) {
    if (CJK_CHAR.test(char)) cjk += 1;
  }
  return cjk + Math.ceil((text.length - cjk) / 3);
}

function splitKeepingSeparator(text: string, pattern: RegExp): string[] {
  const parts = text.split(pattern);
  const chunks: string[] = [];
  for (let index = 0; index < parts.length; index += 2) {
    const content = parts[index] ?? '';
    const separator = parts[index + 1] ?? '';
    if (content === '' && separator === '') continue;
    chunks.push(content + separator);
  }
  return chunks;
}

function sentenceChunks(text: string): string[] {
  const chunks = text.match(/[^.!?。！？\n]+[.!?。！？]*[ \t]*\n?/g);
  return chunks === null ? [text] : chunks.filter((chunk) => chunk.length > 0);
}

function hardSlice(text: string, maxTokens: number): string[] {
  const out: string[] = [];
  let current = '';
  let tokens = 0;
  for (const char of text) {
    const cost = CJK_CHAR.test(char) ? 1 : 1 / 3;
    if (current !== '' && tokens + cost > maxTokens) {
      out.push(current);
      current = '';
      tokens = 0;
    }
    current += char;
    tokens += cost;
  }
  if (current !== '') out.push(current);
  return out;
}

export function splitOversizedBlock(
  text: string,
  maxTokens: number = REPLY_MAX_INPUT_TOKENS
): string[] {
  if (estimateTokens(text) <= maxTokens) return [text];

  let chunks = splitKeepingSeparator(text, /(\n{2,})/);
  if (chunks.length <= 1) chunks = splitKeepingSeparator(text, /(\n)/);
  if (chunks.length <= 1) chunks = sentenceChunks(text);

  const out: string[] = [];
  let current = '';
  for (const chunk of chunks) {
    if (estimateTokens(chunk) > maxTokens) {
      if (current !== '') {
        out.push(current);
        current = '';
      }
      out.push(...hardSlice(chunk, maxTokens));
      continue;
    }
    if (current !== '' && estimateTokens(current + chunk) > maxTokens) {
      out.push(current);
      current = '';
    }
    current += chunk;
  }
  if (current !== '') out.push(current);
  return out;
}

export function packPieces<T extends { text: string }>(
  pieces: T[],
  maxTokens: number = REPLY_MAX_INPUT_TOKENS
): T[][] {
  const batches: T[][] = [];
  let current: T[] = [];
  let tokens = 0;
  for (const piece of pieces) {
    const cost = estimateTokens(piece.text);
    if (current.length > 0 && tokens + cost > maxTokens) {
      batches.push(current);
      current = [];
      tokens = 0;
    }
    current.push(piece);
    tokens += cost;
  }
  if (current.length > 0) batches.push(current);
  return batches;
}

export interface BatchFormat {
  id: string;
  token: (index: number) => string;
}

export function createBatchFormat(): BatchFormat {
  const id = randomTokenId();
  return {
    id,
    token: (index: number) => `⟪${id}${index}⟫`,
  };
}

const BATCH_TOKEN_PATTERN_SOURCE = '⟪([a-z]{4})(\\d+)⟫';

export function buildBatchPayload(pieces: string[], format: BatchFormat): string {
  return pieces.map((text, index) => `${format.token(index)}\n${text}`).join('\n\n');
}

export function splitBatchTranslation(
  translated: string,
  format: BatchFormat,
  count: number
): string[] | null {
  const pattern = new RegExp(BATCH_TOKEN_PATTERN_SOURCE, 'gu');
  const found: Array<{ index: number; start: number; end: number }> = [];
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(translated)) !== null) {
    if (match[1].toLowerCase() !== format.id.toLowerCase()) return null;
    const index = Number.parseInt(match[2] ?? '', 10);
    if (Number.isNaN(index)) return null;
    found.push({ index, start: match.index, end: match.index + match[0].length });
  }
  if (found.length !== count) return null;

  const parts: string[] = [];
  for (let index = 0; index < count; index++) {
    const entry = found[index]!;
    if (entry.index !== index) return null;
    const next = found[index + 1];
    const body = translated.slice(entry.end, next === undefined ? translated.length : next.start).trim();
    if (body === '') return null;
    parts.push(body);
  }
  return parts;
}

export function stripBatchMarkers(text: string): string {
  return text.replace(new RegExp(BATCH_TOKEN_PATTERN_SOURCE, 'gu'), '');
}
