export const DEFAULT_PROMPT = [
  `例：`,
  `输入：The build passed.`,
  `输出：构建通过。`,
  `输入：这一版改好了。`,
  `输出：这一版改好了。`,
  ``,
  `下面这段文字：外文译成简体中文；中文原样抄写，只有句子读不通时才改那几句。`,
  `保持原有的 Markdown 记号不变。只输出结果。`,
].join('\n');

export const PARAGRAPH_KEEP_CLAUSE = `原文分几段的，译文也分几段，一段都不要少。`;

export const BATCH_PROMPT_CLAUSE =
  `下面每段都以单独一行标记开头，标记由两个括号夹着一个编号。每段先原样输出那一行标记，再在下一行写这段的译文，顺序不变，段与段不要合并。`;

export function resolvePrompt(prompt: string | undefined): string {
  const trimmed = (prompt ?? '').trim();
  return trimmed === '' ? DEFAULT_PROMPT : trimmed;
}

function paragraphCount(text: string): number {
  return text.split(/\n\s*\n/).filter((part) => part.trim() !== '').length;
}

export function promptFor(text: string, prompt?: string): string {
  const base = resolvePrompt(prompt);
  if (paragraphCount(text) < 2) return base;
  return `${base}\n${PARAGRAPH_KEEP_CLAUSE}`;
}

export function isDefaultPrompt(draft: string | undefined): boolean {
  return resolvePrompt(draft) === DEFAULT_PROMPT;
}
