
import { createRequire } from 'node:module'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join, resolve } from 'node:path'

const require = createRequire(import.meta.url)
const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'))

const failures = []
const check = (label, ok) => {
  if (ok) console.log(`  ok   ${label}`)
  else { console.log(`  FAIL ${label}`); failures.push(label) }
}

const primitivesStub = new Proxy({}, { get: (_t, key) => (key === '__esModule' ? true : () => null) })

const requires = []
let exported
globalThis.window = {
  __ModuleLoader__: {
    load: ({ id, factory }) => {
      requires.push(id)
      exported = factory((spec) => {
        if (spec === 'react') return require('react')
        if (spec === 'react/jsx-runtime') return require('react/jsx-runtime')
        if (spec === 'react-dom') return require('react-dom')
        if (spec === '@deepseek-ai/dsh-client-ui-primitives') return primitivesStub
        throw new Error(`module table miss: ${spec}`)
      })
    },
  },
}

const directoryCalls = []
const directoryStore = {
  getSnapshot: () => ({ current: null, routable: null, groups: [], failures: [], status: 'idle', error: null }),
  subscribe: () => () => {},
}
const directory = {
  store: directoryStore,
  load: async () => { directoryCalls.push('load'); return directoryStore.getSnapshot() },
  select: async (selection) => { directoryCalls.push(`select:${selection.provider}/${selection.model}`); return { ok: true, value: undefined } },
}

const describeCalls = []
const describeFace = {
  getSnapshot: () => ({ status: 'idle', view: undefined, error: null }),
  subscribe: () => () => {},
  ensure: async () => {},
  acceptView: () => {},
}

const providerDirectoryCalls = []
const providerDirectory = {
  ok: true,
  value: [
    { provider: 'magpie', settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'magpie'] },
    { provider: 'deepseek-official', settingsNs: 'llm-deepseek', settingsPath: [] },
  ],
}

const registrations = []
const injects = []
const locales = []
const errors = []

const services = () => ({
  slots: {
    inject: (key, callback) => {
      injects.push(`slot:${key}`)
      try { callback() } catch (error) { errors.push(`slots.inject(${key}) threw: ${error?.message}`) }
      return () => {}
    },
    register: (options, component) => {
      registrations.push({
        name: options.name,
        id: options.id,
        key: options.key,
        order: options.order,
        priority: options.priority,
        registrant: options.registrant,
        locale: options.locale,
        inject: options.inject,
        component,
      })
      return () => {}
    },
  },
  locale: {
    register: (ns, dictionaries) => { locales.push({ ns, dictionaries }); return () => {} },
    resolveText: (text) => (typeof text === 'string' ? text : text?.zh ?? text?.en ?? ''),
  },
  modelDirectories: { directoryFor: (sessionId) => { directoryCalls.push(`directoryFor:${sessionId}`); return directory } },
  sessions: {
    subagentAddress: (sessionId) => {
      if (sessionId === 'subagent') return { parentSessionId: 's', childSessionId: sessionId, mode: 'one-shot' }
      if (sessionId === 'continuable') return { parentSessionId: 's', childSessionId: sessionId, mode: 'continuable' }
      if (sessionId === 'unknown-sub') return { parentSessionId: 's', childSessionId: sessionId, mode: 'unknown' }
      return undefined
    },
  },
  configForms: {
    describe: () => {
      describeCalls.push('describe')
      return describeFace
    },
  },
  remote: {
    $on: () => () => {},
    llm: {
      listConfigurableProviders: async () => {
        providerDirectoryCalls.push('listConfigurableProviders')
        return providerDirectory
      },
    },
  },
})

function makeCtx(label, declared = []) {
  const table = services()
  const base = {
    label,
    effect: (fn) => { fn(); return () => {} },
    on: () => () => {},
    inject: (names, callback) => {
      const list = Array.isArray(names) ? names : [names]
      injects.push(`${label}:${list.join(',')}`)
      try {
        const dispose = callback(makeCtx(`${label}/${list.join(',')}`, [...declared, ...list]))
        if (typeof dispose === 'function') dispose()
      } catch (error) {
        errors.push(`${label} inject[${list.join(',')}] threw: ${error?.message}`)
      }
      return () => {}
    },
    get: (name) => table[name],
  }
  return new Proxy(base, {
    get(target, prop) {
      if (typeof prop === 'symbol' || prop === 'then') return undefined
      if (prop in target) return target[prop]
      if (declared.includes(prop)) return table[prop]
      throw new Error(`cannot get property "${prop}" without inject`)
    },
  })
}

const factsRequests = []
globalThis.fetch = async (path) => {
  factsRequests.push(String(path))
  return new Response(JSON.stringify([
    { provider: 'magpie', model: 'any', contextWindow: 262144, inputModalities: ['text', 'image'] },
  ]), { status: 200 })
}

await import(`${join(root, 'lib/client.js')}?smoke=${Date.now()}`)

check('bundle registers under its package id', requires[0] === '@lynn123411/dsh-model-submenu')
check('apply/inject exported', typeof exported?.apply === 'function' && Array.isArray(exported?.inject))
check('declares exactly the services its halves read', JSON.stringify(exported?.inject) === '["locale","modelDirectories","remote","sessions","slots"]')

const clientBundle = await readFile(join(root, 'lib/client.js'), 'utf8')
check('the picker renders through the shared Modal', clientBundle.includes('Modal'))
check('the plugin paints no surface fill of its own', !clientBundle.includes('--dsw-specific-menu'))
check('the bundle no longer imports the removed anchoring primitive', !clientBundle.includes('useAnchoredPosition'))
check('the modelBrowse quick button and its anchor CSS are gone',
  !clientBundle.includes('modelBrowse') && !clientBundle.includes('--dsh-quick-model-row'))
check('the native model row takeover still targets the quick models pane',
  clientBundle.includes('lynn-quick-models') && clientBundle.includes('data-model-menu-pane'))
check('model information HoverCard and its elevated styles are gone',
   !clientBundle.includes('HoverCard') && !clientBundle.includes('data-model-hovercard')
   && !clientBundle.includes('hoverContent') && !/z-index:\s*1001/.test(clientBundle))
check('the bundle uses the bundled text search library instead of the removed ranker', !clientBundle.includes('rankByName') && !requires.includes('@deepseek-ai/dsh-util-text-search'))

check('the quick option carries the public focus-return attribute', clientBundle.includes('data-model-menu-pane'))

try {
  makeCtx('teeth').modelDirectories
  check('guard rejects an undeclared service read', false)
} catch (error) {
  check('guard rejects an undeclared service read', /cannot get property "modelDirectories" without inject/.test(error.message))
}

try {
  exported.apply(makeCtx('root', exported.inject ?? []))
  check('apply() survives the inject guard', true)
} catch (error) {
  check('apply() survives the inject guard', false)
  console.log(`       ${error.message}`)
}

check('the quick option is declared through the model menu\'s options slot', injects.includes('slot:conversation.input.model.options'))
check('the dialog is declared through the composer overlay slot', injects.includes('slot:conversation.input.overlay'))

const options = registrations.filter((entry) => entry.name === 'conversation.input.model.options')
const [option] = options
check('only the quick option is registered in the root menu', options.length === 1 && option?.id === 'model-quick-selection')
check('the quick option names its registrant', option?.registrant === '@lynn123411/dsh-model-submenu')
check('the quick option renders through its own dictionary namespace', option?.locale === 'modelSubmenu')
check('the quick option registers a component', typeof option?.component === 'function')

const host = registrations.find((entry) => entry.id === 'model-picker')
check('overlay dialog registered', host !== undefined)
check('overlay dialog carries a list id', host?.id === 'model-picker')
check('overlay dialog renders through its own dictionary namespace', host?.locale === 'modelSubmenu')
check('overlay dialog exports a component', typeof host?.component === 'function')

const fallback = registrations.find((entry) => entry.name === 'conversation.input.right')
const quick = registrations.find((entry) => entry.key === 'lynn-quick-models')
check('no toolbar fallback button is registered in the composer',
  fallback === undefined && registrations.every((entry) => entry.id !== 'model-picker-fallback'))
const panes = registrations.filter((entry) => entry.name === 'conversation.input.model.pane')
check('quick selection is the only plugin-owned model menu pane', panes.length === 1 && panes[0] === quick)
const overlays = registrations.filter((entry) => entry.name === 'conversation.input.overlay')
check('the model picker is the only plugin-owned composer overlay', overlays.length === 1 && overlays[0] === host)
check('all picker entries share one store', option?.inject?.('s').picker === host?.inject?.('s').picker
  && option?.inject?.('s').picker === quick?.inject?.('s').picker)

const dictionaries = locales.find((entry) => entry.ns === 'modelSubmenu')?.dictionaries
check('dictionaries registered on the plugin namespace', dictionaries !== undefined)
const zhKeys = Object.keys(dictionaries?.zh ?? {}).sort()
const enKeys = Object.keys(dictionaries?.en ?? {}).sort()
check('zh/en key sets match', zhKeys.length > 0 && JSON.stringify(zhKeys) === JSON.stringify(enKeys))
check('every string is non-empty', enKeys.every((key) => typeof dictionaries.en[key] === 'string' && dictionaries.en[key].length > 0))

const face = typeof option?.inject === 'function' ? option.inject('session-1') : undefined
check('inject face carries the shared directory store', face?.directory === directoryStore)
check('inject face names its session', face?.sessionId === 'session-1')
check('inject face carries the live metadata source', typeof face?.factsSource?.getSnapshot === 'function')
check('the metadata source subscribes and rebuilds', typeof face?.factsSource?.subscribe === 'function')
check('the metadata source does not read the settings mirror', describeCalls.length === 0)
check('a plain session may select', face?.available === true)
face?.load()
check('load() reaches the shared directory', directoryCalls.includes('load'))
await face?.select({ provider: 'aliyun', model: 'deepseek-v4.1-flash' })
check('select() reaches the shared directory', directoryCalls.includes('select:aliyun/deepseek-v4.1-flash'))

const addressed = typeof option?.inject === 'function' ? option.inject('subagent') : undefined
check('an addressed subagent session is unavailable', addressed?.available === false)
directoryCalls.length = 0
addressed?.load()
check('an unavailable session does not load the catalog', directoryCalls.length === 0)
check('an unavailable session resolves no selection', await addressed?.select({ provider: 'aliyun', model: 'deepseek-v4.1-flash' }) === undefined)
const continuable = typeof option?.inject === 'function' ? option.inject('continuable') : undefined
check('a continuable subagent session is selectable like the official modelSelectable', continuable?.available === true)
check('an unknown-mode subagent session is unavailable', option?.inject?.('unknown-sub')?.available === false)

const manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
check('dsh.client.inject declares runtime ui-primitives and drops type-only ui-settings',
  manifest.dsh?.client?.inject?.includes('@deepseek-ai/dsh-client-ui-primitives')
  && !manifest.dsh?.client?.inject?.includes('@deepseek-ai/dsh-client-ui-settings'))

await new Promise((resolve) => setTimeout(resolve, 0))
check('apply and directory load do not prefetch model facts', factsRequests.length === 0)
face?.factsSource?.refresh()
await new Promise((resolve) => setTimeout(resolve, 0))
check('refreshing the metadata source reads the host model-facts route',
  factsRequests.length === 1 && factsRequests[0] === '/api/dsh-model-submenu/model-facts')
const facts = face?.factsSource?.getSnapshot()
check('the metadata lookup answers per model', typeof facts === 'function')
check('the metadata lookup answers per model from the host route', JSON.stringify(facts?.('magpie', 'any')) === JSON.stringify({ contextWindow: 262144, images: 'yes' }))
check('an unknown model answers unknown instead of guessing', JSON.stringify(facts?.('unknown', 'any')) === JSON.stringify({ contextWindow: undefined, images: 'unknown' }))

check('no wiring error during apply', errors.length === 0)
for (const error of errors) console.log(`       ${error}`)

const store = exported.createPickerStore()
check('the store starts closed', store.getSnapshot().sessionId === null)
let notified = 0
const unsubscribe = store.subscribe(() => { notified += 1 })
store.open('session-1')
check('open() publishes the target session', store.getSnapshot().sessionId === 'session-1')
check('open() notifies subscribers', notified === 1)
store.open('session-1')
check('re-opening the same session does not notify again', notified === 1)
store.open('session-2')
check('a second open replaces the target', store.getSnapshot().sessionId === 'session-2' && notified === 2)
store.close()
check('close() clears the target', store.getSnapshot().sessionId === null && notified === 3)
unsubscribe()
store.open('session-3')
check('an unsubscribed listener stops hearing changes', notified === 3)

console.log(failures.length === 0 ? '\nsmoke: PASS' : `\nsmoke: FAIL (${failures.length})`)
process.exit(failures.length === 0 ? 0 : 1)
