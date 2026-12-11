const ATOM = '\ufffc';
const HOST_STRIPPED_ON_INSERT = /[\uE100-\uE11D\uFFFC]/u;
const EDITOR = '[data-composer-seat] [data-composer-input]';
const CONVERSATION = '[data-conversation-content]';

export function readComposerDraft(button: HTMLElement, sessionId: unknown) {
  const conversation = button.closest(CONVERSATION);
  if (conversation === null || conversation.getAttribute('data-conversation-session') !== sessionId) return;
  const editors = Array.from(conversation.querySelectorAll(EDITOR))
    .filter((editor) => editor.closest(CONVERSATION) === conversation);
  const editor = editors.length === 1 ? editors[0] : undefined;
  if (editor?.getAttribute('contenteditable') !== 'true' || !editor.hasAttribute('data-lexical-editor') ||
    editor.hasAttribute('data-composer-composing')) return;

  const lines: string[] = [];
  let leadingCommand = false;
  for (const paragraph of Array.from(editor.childNodes)) {
    if (!(paragraph instanceof Element) || paragraph.tagName !== 'P') return;
    let line = '';
    for (const leaf of Array.from(paragraph.childNodes)) {
      if (!(leaf instanceof Element)) return;
      if (leaf.matches('[data-composer-chip], [data-composer-quote], [data-composer-command]')) {
        if (lines.length === 0 && line.length === 0) leadingCommand = leaf.hasAttribute('data-composer-command');
        line += ATOM;
      } else if (leaf.matches('[data-lexical-text]')) {
        if (leaf.textContent.includes(ATOM)) return;
        line += leaf.textContent;
      } else if (leaf.tagName === 'BR') {
        if (!leaf.hasAttribute('data-lexical-managed-linebreak')) line += '\n';
      } else {
        return;
      }
    }
    lines.push(line);
  }
  return { detect: lines.join('\n'), leadingCommand };
}

function changedRange(before: string, after: string) {
  let start = 0;
  while (start < before.length && before[start] === after[start]) start++;
  let end = before.length;
  let afterEnd = after.length;
  while (end > start && afterEnd > start && before[end - 1] === after[afterEnd - 1]) {
    end--;
    afterEnd--;
  }
  return { start, end, text: after.slice(start, afterEnd), removed: before.slice(start, end) };
}

export function planComposerImport(
  draft: string,
  detect: string,
  importInto: (draft: string) => string,
  leadingCommand: boolean,
) {
  const updated = importInto(draft);
  if (updated === draft) return 'unchanged';
  if (!detect.includes(ATOM) && detect !== draft) return;
  const clipboard = changedRange(draft, updated);
  const local = changedRange(detect, importInto(detect));
  if (local.text !== clipboard.text || local.removed !== clipboard.removed ||
    local.removed.includes(ATOM) || HOST_STRIPPED_ON_INSERT.test(local.text)) return;
  if (leadingCommand && local.start === 0) {
    if (local.end !== 0) return;
    return { start: detect.length, end: detect.length, text: `\n\n${local.text.trimEnd()}` };
  }
  return { start: local.start, end: local.end, text: local.text };
}
