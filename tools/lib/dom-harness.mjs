import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export function installDom(jsdom, options = {}) {
  const { url = 'http://127.0.0.1:3080/', storage = false, raf = false } = options
  globalThis.IS_REACT_ACT_ENVIRONMENT = true

  const dom = new jsdom('<!doctype html><html><body></body></html>', { url, pretendToBeVisual: true })
  globalThis.window = dom.window
  globalThis.document = dom.window.document
  Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true })

  for (const name of ['HTMLElement', 'Element', 'Node', 'Event', 'MouseEvent', 'KeyboardEvent', 'MutationObserver']) {
    globalThis[name] = dom.window[name]
  }
  globalThis.IntersectionObserver = undefined

  if (storage) globalThis.localStorage = dom.window.localStorage
  if (raf) {
    globalThis.requestAnimationFrame = (fn) => setTimeout(fn, 0)
    globalThis.cancelAnimationFrame = (id) => clearTimeout(id)
  }
  globalThis.HTMLElement.prototype.scrollIntoView = () => {}
  return dom
}

export function primitivesStub(known, options = {}) {
  const { onMiss, strict = false } = options
  const misses = []
  const target = Object.assign({}, known)
  Object.defineProperty(target, '__misses', { value: misses, enumerable: false })
  return new Proxy(target, {
    get(t, key) {
      if (typeof key === 'symbol') return t[key]
      if (key in t) return t[key]
      misses.push(key)
      onMiss?.(key)
      if (strict) throw new Error(`primitives stub 未命中宿主导出：${key}`)
      return () => null
    },
  })
}

let loadSeq = 0

export async function loadClientBundle({ root, primitives, extra = {}, expectedId }) {
  const require = createRequire(join(root, 'scripts', 'noop.mjs'))
  let wantId = expectedId
  if (wantId === undefined) {
    const pkgJson = join(root, 'package.json')
    if (existsSync(pkgJson)) wantId = JSON.parse(readFileSync(pkgJson, 'utf8')).name
  }

  const table = {
    'react': () => require('react'),
    'react/jsx-runtime': () => require('react/jsx-runtime'),
    'react-dom': () => require('react-dom'),
    'react-dom/client': () => require('react-dom/client'),
    '@deepseek-ai/dsh-client-ui-primitives': () => primitives,
    ...extra,
  }

  let exported
  let loadedId
  globalThis.window ??= {}
  globalThis.window.__ModuleLoader__ = {
    load: ({ id, factory }) => {
      if (typeof id !== 'string' || id === '') throw new Error('bundle 自注册缺少字符串 id')
      if (wantId !== undefined && id !== wantId) throw new Error(`bundle 自注册 id ${id} 与包名 ${wantId} 不符`)
      loadedId = id
      exported = factory((spec) => {
        const resolve = table[spec]
        if (resolve === undefined) throw new Error(`module table miss: ${spec}`)
        return resolve()
      })
    },
  }
  loadSeq += 1
  await import(`${pathToFileURL(join(root, 'lib', 'client.js')).href}?render=${String(loadSeq)}-${String(Date.now())}`)
  if (loadedId === undefined) throw new Error('bundle 未调用 window.__ModuleLoader__.load 自注册')
  return exported
}
