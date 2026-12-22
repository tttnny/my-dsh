// Tiptap-based Markdown live editor used by the composer overlay.
// Bundled to upstream/markdown-editor.bundle.js with esbuild.
import { Editor } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { Markdown } from '@tiptap/markdown'
import { TaskItem, TaskList } from '@tiptap/extension-list'
import { TableKit } from '@tiptap/extension-table'

const MARKDOWN_INPUT_PATTERN = /(^|\n)(?:#{1,6}[ \t]+\S|>[ \t]*\S|[ \t]*(?:[-*+]|\d+[.)])[ \t]+(?:\S|$))|(?<![*\w])\*(?![\s*])[^*\n]*?(?<!\s)\*(?![*\w])|(?<![_\w])_(?![\s_])[^_\n]*?(?<!\s)_(?![_\w])|\*\*[^*\n]+\*\*|__[^_\n]+__|~~[^~\n]+~~|`[^`\n]+`|\[[^\]\n]+\]\([^)\n]+\)|(^|\n)```[^\n]*\n/

const LIST_MARKER_AT_END = /(^|\n)[ \t]*((?:[-*+]|\d+[.)])[ \t]+)$/

export function normalizeMarkdown(text) {
  if (typeof text !== 'string') return ''
  let end = text.length
  while (end > 0 && text[end - 1] === '\n' && !text.endsWith('  \n', end)) end -= 1
  return text.slice(0, end)
}

export function looksLikeMarkdown(text) {
  return typeof text === 'string' && MARKDOWN_INPUT_PATTERN.test(text)
}

export function activeListItemType(editor) {
  if (editor.isActive('taskItem')) return 'taskItem'
  if (editor.isActive('listItem')) return 'listItem'
  return null
}

export function selectionMarkdown(editor) {
  const { selection } = editor.state
  if (selection.empty) return ''
  return normalizeMarkdown(editor.markdown.serialize(selection.content().content.toJSON()))
}

export function createMarkdownEditor(options = {}) {
  const { element, content = '', label = '', onChange, onSubmit } = options
  const listMarker = content.match(LIST_MARKER_AT_END)
  const initialList = listMarker === null ? null : (/^\d/.test(listMarker[2]) ? 'ordered' : 'bullet')
  const initialText = listMarker === null ? content : content.slice(0, listMarker.index)
  let initialized = false
  let editor = null
  let offKey = null
  let offCopy = null
  let offCut = null
  editor = new Editor({
    element,
    extensions: [
      StarterKit.configure({ link: { openOnClick: false, autolink: false } }),
      Markdown.configure({ markedOptions: { breaks: true } }),
      TableKit,
      TaskList,
      TaskItem.configure({ nested: true }),
    ],
    content: initialList === null ? content : initialText,
    contentType: 'markdown',
    autofocus: false,
    editorProps: {
      attributes: {
        class: 'dme-prose',
        'data-composer-markdown-editor': 'true',
        role: 'textbox',
        'aria-multiline': 'true',
        'aria-label': label,
      },
      handlePaste: (view, event) => {
        const data = event.clipboardData
        if (!data || !editor) return false
        if (editor.isActive('codeBlock') || editor.isActive('code')) return false
        const markdown = data.getData('text/markdown') || (!data.getData('text/html') && data.getData('text/plain'))
        if (!markdown || !looksLikeMarkdown(markdown)) return false
        return editor.commands.insertContent(markdown, { contentType: 'markdown' })
      },
    },
    onUpdate: ({ editor: current, transaction }) => {
      // Selection-only transactions (including our initial focusEnd) must not replace the raw draft.
      if (transaction && transaction.docChanged === false) return
      if (!initialized) return
      if (onChange) onChange(normalizeMarkdown(current.getMarkdown()))
    },
  })

  if (initialList !== null) {
    if (initialText.trim() !== '') {
      const end = editor.state.doc.content.size
      editor.chain().focus().insertContentAt(end, { type: 'paragraph' }).run()
      let target = null
      editor.state.doc.descendants((node, pos) => {
        if (node.type.name === 'paragraph' && node.content.size === 0) target = pos + 1
      })
      if (target !== null) editor.commands.setTextSelection(target)
    }
    if (initialList === 'ordered') editor.chain().focus().toggleOrderedList().run()
    else editor.chain().focus().toggleBulletList().run()
  }
  initialized = true

  offKey = (event) => {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return
    if (event.key !== 'Enter' || event.altKey) return
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault()
      event.stopPropagation()
      if (onSubmit) onSubmit()
      return
    }
    if (event.shiftKey) {
      const listType = activeListItemType(editor)
      if (listType === null) return
      event.preventDefault()
      event.stopPropagation()
      if (editor.state.selection.$from.parent.content.size === 0) editor.commands.deleteNode(listType)
      else editor.commands.splitListItem(listType)
      return
    }
    event.preventDefault()
    event.stopPropagation()
    if (onSubmit) onSubmit()
  }
  element.addEventListener('keydown', offKey, true)

  const copySelectionAsMarkdown = (event) => {
    const data = event.clipboardData
    if (!data || editor === null) return false
    const markdown = selectionMarkdown(editor)
    if (markdown === '') return false
    event.preventDefault()
    event.stopPropagation()
    data.clearData()
    data.setData('text/plain', markdown)
    return true
  }
  offCopy = (event) => copySelectionAsMarkdown(event)
  element.addEventListener('copy', offCopy, true)
  offCut = (event) => {
    if (!copySelectionAsMarkdown(event)) return
    editor.view.dispatch(editor.state.tr.deleteSelection().scrollIntoView().setMeta('uiEvent', 'cut'))
  }
  element.addEventListener('cut', offCut, true)

  return {
    editor,
    getMarkdown: () => normalizeMarkdown(editor.getMarkdown()),
    setContent: (text) => editor.commands.setContent(text, { contentType: 'markdown', emitUpdate: false }),
    focusEnd: () => {
      if (initialList === null) editor.commands.focus('end')
    },
    destroy: () => {
      if (offKey) element.removeEventListener('keydown', offKey, true)
      if (offCopy) element.removeEventListener('copy', offCopy, true)
      if (offCut) element.removeEventListener('cut', offCut, true)
      if (editor) editor.destroy()
      editor = null
    },
  }
}
