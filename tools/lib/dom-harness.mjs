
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

export function primitivesStub(known) {
  return new Proxy(known, { get: (target, key) => (key in target ? target[key] : () => null) })
}

export async function loadClientBundle({ root, primitives, extra = {} }) {
  const { createRequire } = await import('node:module')
  const { join } = await import('node:path')
  const { pathToFileURL } = await import('node:url')
  const require = createRequire(join(root, 'scripts', 'noop.mjs'))

  const table = {
    'react': () => require('react'),
    'react/jsx-runtime': () => require('react/jsx-runtime'),
    'react-dom': () => require('react-dom'),
    'react-dom/client': () => require('react-dom/client'),
    '@deepseek-ai/dsh-client-ui-primitives': () => primitives,
    ...extra,
  }

  let exported
  globalThis.window.__ModuleLoader__ = {
    load: ({ factory }) => {
      exported = factory((spec) => {
        const resolve = table[spec]
        if (resolve === undefined) throw new Error(`module table miss: ${spec}`)
        return resolve()
      })
    },
  }
  await import(`${pathToFileURL(join(root, 'lib', 'client.js')).href}?render=${String(Date.now())}`)
  return exported
}
