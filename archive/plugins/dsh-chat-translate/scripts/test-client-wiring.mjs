
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { dirname, join, resolve } from 'node:path'

const require = createRequire(import.meta.url)
const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'))

const failures = []
const check = (label, ok) => {
  if (ok) console.log(`  ok   ${label}`)
  else { console.log(`  FAIL ${label}`); failures.push(label) }
}


const stubElement = {
  addEventListener() {}, removeEventListener() {}, appendChild() {}, remove() {},
  setAttribute() {}, removeAttribute() {}, getAttribute: () => null,
  hasAttribute: () => false, classList: { add() {}, remove() {}, toggle() {} },
  style: {}, dataset: {}, children: [], firstElementChild: null, nextElementSibling: null,
  parentElement: null, closest: () => null, querySelector: () => null, querySelectorAll: () => [],
  getClientRects: () => [], getBoundingClientRect: () => ({ top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }),
}
globalThis.window = {
  document: stubElement, location: { href: 'http://127.0.0.1/' }, addEventListener() {}, removeEventListener() {},
  setInterval: (fn, ms) => { const t = setInterval(fn, ms); t?.unref?.(); return t },
  clearInterval: t => clearInterval(t),
  setTimeout: (fn, ms) => { const t = setTimeout(fn, ms); t?.unref?.(); return t },
  clearTimeout: t => clearTimeout(t),
  matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
}
globalThis.document = {
  documentElement: stubElement, body: stubElement, head: stubElement,
  createElement: () => ({ ...stubElement }), createTextNode: () => ({}),
  querySelector: () => null, querySelectorAll: () => [],
  addEventListener() {}, removeEventListener() {}, getElementById: () => null,
}
globalThis.MutationObserver = class { observe() {} disconnect() {} takeRecords() { return [] } }
globalThis.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} }
globalThis.requestAnimationFrame = () => 0
globalThis.cancelAnimationFrame = () => {}
globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' })
globalThis.HTMLElement = class HTMLElement {}
globalThis.Element = class Element {}
globalThis.Node = class Node {}
globalThis.Event = class Event {}
globalThis.CustomEvent = class CustomEvent {}


const tolerant = new Proxy({}, {
  get: (_t, key) => (key === 'then' || typeof key === 'symbol' ? undefined : () => tolerant),
})

let exported
globalThis.window.__ModuleLoader__ = {
  load: ({ id, factory }) => {
    exported = factory((spec) => {
      if (spec === 'react' || spec === 'react/jsx-runtime' || spec === 'react-dom') return tolerant
      if (spec === '@deepseek-ai/dsh-client-ui-primitives') return tolerant
      throw new Error(`module table miss: ${spec}`)
    })
    exported.__loadedId = id
  },
}


const registrations = []
const injects = []
const locales = []
const formLookups = []
const servedWatches = []
const optionalInjections = []
const errors = []
const unavailableSlots = new Set()
const unservedForms = new Set()

let formSubscribes = 0
const form = {
  getSnapshot: () => ({ status: 'ready', value: { enabled: true }, writable: true, revision: 1, mode: 'host' }),
  subscribe: () => { formSubscribes++; return () => {} },
  set: async () => true,
  unset: async () => true,
  mutate: async () => true,
}

const services = {
  slots: {
    inject: (key, callback) => {
      injects.push(`slot:${key}`)
      if (unavailableSlots.has(key)) return () => {}
      const before = registrations.length
      try { callback() } catch (error) { errors.push(`slots.inject(${key}) threw: ${error?.message}`) }
      const created = registrations.slice(before)
      return () => { for (const rec of created) rec.dispose() }
    },
    register: (options, component) => {
      const rec = {
        name: options.name,
        id: options.id,
        key: options.key,
        order: options.order,
        priority: options.priority,
        locale: options.locale,
        entryInject: options.inject,
        children: options.children === undefined ? undefined : Object.keys(options.children),
        component,
        disposed: false,
      }
      rec.dispose = () => { rec.disposed = true }
      registrations.push(rec)
      return rec.dispose
    },
    entries: () => [],
  },
  locale: { register: ns => { locales.push(ns); return () => {} }, bind: ns => key => `${ns}:${key}` },
  configForms: {
    get: ns => { formLookups.push(ns); return form },
    whileServed: (namespaces, register) => {
      servedWatches.push([...namespaces])
      if (namespaces.some(namespace => unservedForms.has(namespace))) return () => {}
      return register(new Set(namespaces))
    },
  },
  remote: tolerant,
  'remote.credentials': tolerant,
  chatFileMentions: { forClosing: (owner, sessionId) => ({ owner, sessionId }) },
}

function makeCtx(declared = []) {
  const base = {
    on: () => () => {},
    effect: (fn) => { fn(); return () => {} },
    inject: (names, callback) => {
      const list = Array.isArray(names) ? names : [names]
      optionalInjections.push([...list])
      try {
        const dispose = callback(makeCtx([...declared, ...list]))
        if (typeof dispose === 'function') dispose()
      } catch (error) {
        errors.push(`inject[${list.join(',')}] threw: ${error?.message}`)
      }
      return () => {}
    },
    get: name => services[name],
  }
  return new Proxy(base, {
    get(target, prop) {
      if (typeof prop === 'symbol' || prop === 'then') return undefined
      if (prop in target) return target[prop]
      if (declared.includes(prop)) return services[prop]
      throw new Error(`cannot get property "${prop}" without inject`)
    },
  })
}

await import(`${join(root, 'lib/client.js')}?wiring=${Date.now()}`)

check('bundle registers under its package id', exported?.__loadedId === '@lynn123411/dsh-chat-translate')
check('apply/inject exported', typeof exported?.apply === 'function' && Array.isArray(exported?.inject))

try {
  makeCtx().locale
  check('guard rejects an undeclared service read', false)
} catch (error) {
  check('guard rejects an undeclared service read', /cannot get property "locale" without inject/.test(error.message))
}
check('ctx.get stays non-throwing for unknown services', makeCtx().get('nope') === undefined)

try {
  exported.apply(makeCtx(exported.inject ?? []))
  check('apply() survives the inject guard', true)
} catch (error) {
  check('apply() survives the inject guard', false)
  console.log(`       ${error.message}`)
}

check('no wiring error during apply', errors.length === 0)
for (const error of errors) console.log(`       ${error}`)

const rowConfig = registrations.find(r => r.name === 'plugins.bundle.config')
check('configuration page registered on the Plugins page bundle slot', rowConfig !== undefined)
check('config key is the bundle package name',
  rowConfig?.key === '@lynn123411/dsh-chat-translate')
check('bundle config still binds the Host settings namespace form', formLookups.includes('dsh-chat-translate'))
check('configuration page uses this plugin locale namespace', rowConfig?.locale === 'settings.chatTranslate')
check('configuration page exposes a component', typeof rowConfig?.component === 'function')
check('configuration page contributed through slots.inject',
  injects.includes('slot:plugins.bundle.config'))
check('no settings-page section is registered any more',
  registrations.every(r => r.name !== 'settings.section'))

check('locale dictionaries registered', locales.includes('settings.chatTranslate'))
check('page gated on the Host serving this plugin entry', JSON.stringify(servedWatches[0]) === '["dsh-chat-translate"]')
check('store bound to the shared configuration form', formSubscribes > 0)

const dock = registrations.find(r => r.name === 'conversation.composer.dock')
check('composer dock toggle registered', dock !== undefined)
check('dock entry keyed by its own id', dock?.id === 'dsh-chat-translate-toggle')
check('dock entry sits left of the official pill', dock?.order === -2)
check('dock entry uses this plugin locale namespace', dock?.locale === 'settings.chatTranslate')
check('dock entry exposes a component', typeof dock?.component === 'function')
check('dock contributed through slots.inject', injects.includes('slot:conversation.composer.dock'))

const takeover = registrations.find(r => r.name === 'conversation.chat.node')
check('assistant-step takeover registered', takeover !== undefined)
check('takeover keyed to assistant-step', takeover?.key === 'assistant-step')
check('takeover shadows the host renderer (priority -1)', takeover?.priority === -1)
check('takeover reuses the host chat locale', takeover?.locale === 'chat')
check('takeover entry exposes a component', takeover?.component != null)
check('takeover contributed through slots.inject', injects.includes('slot:conversation.chat.node'))
const injected = takeover?.entryInject?.()
check('takeover injects the live presentation hook',
  typeof injected?.hooks?.presentation?.getSnapshot === 'function' &&
  typeof injected?.hooks?.presentation?.subscribe === 'function')
check('presentation defaults to the standard policy',
  injected?.hooks?.presentation?.getSnapshot() === exported.policyForMode('standard'))

check('file mentions declared through the ctx.inject lifecycle',
  optionalInjections.some(list => list.includes('chatFileMentions')))
check('file mentions are not a required entry dependency',
  !(exported.inject ?? []).includes('chatFileMentions'))
const mentionsOwner = { seq: 7 }
const mentions = takeover?.entryInject?.('session-1')?.fileMentions?.(mentionsOwner)
check('row inject resolves file mentions through the declared service',
  mentions?.owner === mentionsOwner && mentions?.sessionId === 'session-1')

check('chat presentation reads the ui-chat config form', formLookups.includes('ui-chat'))

const registrationPaths = ['plugins.bundle.config', 'conversation.chat.node', 'conversation.composer.dock']
const unavailablePaths = [
  ['configuration form is unserved', unservedForms, 'dsh-chat-translate', 'plugins.bundle.config'],
  ...registrationPaths.map(name => [`${name} slot is unavailable`, unavailableSlots, name, name]),
]
for (const [label, unavailable, key, hidden] of unavailablePaths) {
  registrations.length = 0
  errors.length = 0
  unavailable.add(key)
  try {
    exported.apply(makeCtx(exported.inject ?? []))
  } finally {
    unavailable.delete(key)
  }
  for (const name of registrationPaths) {
    const count = registrations.filter(r => r.name === name).length
    check(`${name} ${name === hidden ? 'stays absent' : 'registers once'} when ${label}`, count === (name === hidden ? 0 : 1))
  }
  check(`no wiring error when ${label}`, errors.length === 0)
  for (const error of errors) console.log(`       ${error}`)
}

const savedMentions = services.chatFileMentions
delete services.chatFileMentions
registrations.length = 0
errors.length = 0
exported.apply(makeCtx(exported.inject ?? []))
const takeoverWithoutMentions = registrations.find(r => r.name === 'conversation.chat.node')
check('takeover still registers without the optional service', takeoverWithoutMentions !== undefined)
check('file mentions degrade to undefined when the service is absent',
  takeoverWithoutMentions?.entryInject?.('session-1')?.fileMentions?.({ seq: 7 }) === undefined)
check('absent optional service raises no wiring error', errors.length === 0)
services.chatFileMentions = savedMentions

registrations.length = 0
const dockSetupCtx = makeCtx(exported.inject ?? [])
const dockOff = exported.setupComposerToggle(dockSetupCtx)
check('dock setup returns a disposer', typeof dockOff === 'function')
const dockRec = registrations.find(r => r.name === 'conversation.composer.dock')
check('dock setup registers once', registrations.filter(r => r.name === 'conversation.composer.dock').length === 1)
if (typeof dockOff === 'function') dockOff()
check('disposer tears down the dock registration', dockRec?.disposed === true)

console.log(failures.length === 0 ? '\nwiring: PASS' : `\nwiring: FAIL (${failures.length})`)
process.exit(failures.length === 0 ? 0 : 1)
