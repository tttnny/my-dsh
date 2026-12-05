
const MARKER = 'recommended|推荐';
const BRACKETED_MARKER = `[（(【\\[]\\s*(?:${MARKER})\\s*[）)】\\]]`;
const SEPARATOR = '；;，,、:：\\-—';
const TRAILING_PUNCTUATION = '。.！!？?；;，,、~～\\s';

const BRACKETED_SUFFIX = new RegExp(`[\\s]*[${SEPARATOR}]?\\s*${BRACKETED_MARKER}[${TRAILING_PUNCTUATION}]*$`, 'i');
const BARE_SUFFIX = new RegExp(`[\\s]*[${SEPARATOR}]\\s*(?:${MARKER})[${TRAILING_PUNCTUATION}]*$`, 'i');

/**
 * @param {unknown} option - 模型给的选项。
 * @returns {{ label: string, recommended: boolean }} label 是选项身份也是展示文字（标记已剥掉）；
 */
export function normalizeOption(option) {
  const record = typeof option === 'object' && option !== null && !Array.isArray(option)
    ? /** @type {Record<string, unknown>} */ (option)
    : {};
  const label = stripRecommendationMarker(record.label);
  const description = readExplanation(record.description);
  return {
    label: typeof label.text === 'string' ? label.text : '',
    recommended: label.found,
    ...description === undefined ? {} : { description },
  };
}

/**
 * @param {unknown} value - 模型写的补充说明文字。
 * @returns {string|undefined} 去掉首尾空白之后的那段文字；没写时 undefined。
 */
export function readExplanation(value) {
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  return text === '' ? undefined : text;
}

/**
 * @param {unknown} text - label 原文。
 * @returns {{ text: unknown, found: boolean }} 去掉全部标记后的文本，以及是否找到过标记。
 */
function stripRecommendationMarker(text) {
  if (typeof text !== 'string') return { text, found: false };
  let remaining = text;
  let found = false;
  for (;;) {
    const match = BRACKETED_SUFFIX.exec(remaining) ?? BARE_SUFFIX.exec(remaining);
    if (match === null) break;
    found = true;
    remaining = remaining.slice(0, match.index).replace(/\s+$/, '');
  }
  return { text: remaining, found };
}
