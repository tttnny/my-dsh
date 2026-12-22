import { readFileSync, writeFileSync } from 'node:fs'

const css = readFileSync(new URL('../../tools/ui/config-controls.css', import.meta.url), 'utf8')
const client = readFileSync(new URL('./upstream/client.mjs', import.meta.url), 'utf8')
const markdownEditor = readFileSync(new URL('./upstream/markdown-editor.bundle.js', import.meta.url), 'utf8')
writeFileSync(new URL('./upstream/client.js', import.meta.url), [
  '(() => {',
  `const controlsCss = ${JSON.stringify(css)}`,
  markdownEditor,
  client,
  '})()',
  '',
].join('\n'))
