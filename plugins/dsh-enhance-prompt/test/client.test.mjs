import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

import { resolveOptions, settingsPayload } from '../upstream/config.js'

const modules = []
globalThis.window = {
  __ModuleLoader__: {
    load(definition) {
      modules.push(definition)
    },
  },
  localStorage: {
    getItem: () => null,
    setItem: () => {},
  },
  addEventListener: () => {},
  removeEventListener: () => {},
}
globalThis.fetch = async () => {
  throw new Error('offline')
}

function HoverCardStub() {
  return null
}

const React = {
  createElement: () => null,
  useState: () => [undefined, () => {}],
  useRef: (value) => ({ current: value }),
  useCallback: (callback) => callback,
  useEffect: () => {},
  useLayoutEffect: () => {},
  useReducer: (reducer, initial) => [initial, () => {}],
  useSyncExternalStore: (subscribe, get) => get(),
}

await import('../lib/client.js')

const definition = modules[0]
const HostButton = Symbol('DSH Button')
const HostMenu = Symbol('DSH Menu')
const HostSwitch = Symbol('DSH Switch')
function createClientInstance(react, primitives = { HoverCard: HoverCardStub, Button: HostButton, Menu: HostMenu, Switch: HostSwitch }) {
  return definition.factory((name) => {
    if (name === 'react') return react
    if (name === '@deepseek-ai/dsh-client-ui-primitives') {
      if (primitives === 'throw') throw new Error('primitives unavailable')
      return primitives
    }
    throw new Error(`unexpected require: ${name}`)
  })
}

const client = createClientInstance(React)
const {
  DICTIONARIES,
  buttonState,
  enhanceMessageKey,
  enhanceParseFrame,
  enhanceParseSseText,
  consumeEnhanceSse,
  formFromSettings,
  validateForm,
  sameSettings,
  saveErrorKey,
  routeKey,
  splitRouteKey,
  predictionSuffix,
  predictionSnapshot,
  predictionPollStep,
  predictionPollDelay,
  applySnapshot,
  deriveView,
  NO_PREDICTION,
  HIDDEN_VIEW,
  REPLICA_PROPS,
  BLOCK_PROPS,
  cssName,
  replicaContentHeight,
  suggestionHintKeys,
  suggestionHintText,
  HINT_GROUP_STYLE,
  KEYCAP_STYLE,
  HINT_SEPARATOR_STYLE,
  BADGE_STYLE,
  initialEnhancePanelX,
  PREDICTION_STATE_ENDPOINT,
  PREDICTION_POLL_INITIAL_MS,
  PREDICTION_POLL_MAX_MS,
  PREDICTION_POLL_BUDGET_MS,
  PREDICTION_POLL_LIMIT,
  publishSettings,
  readSettings,
} = client.__testing

const SERVER_DEFAULTS = settingsPayload(resolveOptions())
function settingsWith(values) {
  return { ...SERVER_DEFAULTS, values }
}

function streamOf(frames) {
  return new ReadableStream({
    start(controller) {
      for (const frame of frames) controller.enqueue(new TextEncoder().encode(frame))
      controller.close()
    },
  })
}

function createCtx(registrations, injected, services = {}) {
  const allowed = new Set(['effect', 'locale', 'slots', 'get'])
  const ctx = {
    get(name) {
      return services[name]
    },
    effect(fn) {
      return fn()
    },
    locale: {
      bind: () => (key) => key,
      register(namespace) {
        registrations.push({ type: 'locale', namespace })
      },
    },
    slots: {
      inject(name, callback) {
        injected.push(name)
        return callback()
      },
      register(options, component) {
        registrations.push({ type: 'slot', options, component })
        return () => {}
      },
    },
  }
  return new Proxy(ctx, {
    get(target, key) {
      if (!allowed.has(String(key))) throw new Error(`undeclared service read: ${String(key)}`)
      return target[key]
    },
  })
}

function createHookRuntime(seeds = []) {
  const hooks = []
  let index = 0
  let seedIndex = 0
  const createElement = (type, props, ...children) => ({ type, props, children })
  const react = {
    ...React,
    createElement,
    Fragment: Symbol('Fragment'),
    useState(initial) {
      const slotIndex = index
      if (!(slotIndex in hooks)) {
        const seed = seedIndex < seeds.length ? seeds[seedIndex++] : initial
        hooks[slotIndex] = { value: typeof seed === 'function' ? seed() : seed }
      }
      index += 1
      const slot = hooks[slotIndex]
      return [slot.value, (next) => {
        slot.value = typeof next === 'function' ? next(slot.value) : next
      }]
    },
    useRef(initial) {
      const slotIndex = index
      if (!(slotIndex in hooks)) hooks[slotIndex] = { current: initial }
      index += 1
      return hooks[slotIndex]
    },
    useId: () => 'preview-id',
  }
  return {
    react,
    beginRender() {
      index = 0
    },
  }
}

function mountEnhancement(options = {}) {
  const runtime = createHookRuntime()
  const clientImpl = createClientInstance(runtime.react, options.primitives)
  const registrations = []
  clientImpl.apply(createCtx(registrations, []))
  const slot = registrations.find((entry) => entry.options?.id === 'enhance-prompt').component
  const input = {
    draft: '根据 @README.md 整理更新说明',
    draftRev: 2,
    phase: 'plain',
    occurrences: [],
    attachmentIds: [],
    ...options.input,
  }
  const drafts = []
  const inputActions = options.inputActions ?? {
    setDraft(text) {
      drafts.push(text)
    },
  }
  const render = () => {
    runtime.beginRender()
    const element = slot({
      sessionId: options.sessionId ?? 'session-a',
      useDocumentPortal: () => ({ children }) => children,
      useInput: (selector) => selector(input),
      inputActions,
    })
    return element.type(element.props)
  }
  return { render, input, drafts }
}

function buttonOf(tree) {
  const anchor = tree.children[1]
  return anchor != null && anchor.type === HoverCardStub ? anchor.props.anchor : anchor
}

function hoverOf(tree) {
  const anchor = tree.children[1]
  return anchor != null && anchor.type === HoverCardStub ? anchor : null
}

function previewElement(tree) {
  const portal = tree.children[2]
  if (portal === null || portal === undefined) return null
  return portal.children[0]
}

function previewProps(tree) {
  const element = previewElement(tree)
  return element === null ? null : element.props
}

function renderResult(tree) {
  const element = previewElement(tree)
  if (element === null) return null
  return element.type(element.props)
}

function collectText(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return []
  if (typeof node === 'string' || typeof node === 'number') return [String(node)]
  if (Array.isArray(node)) return node.flatMap(collectText)
  return collectText(node.children)
}

function renderConfig(form, server = SERVER_DEFAULTS, { phase = 'ready', catalog = [], modelDirectories, primitives } = {}) {
  const saved = { ...server, values: form }
  const runtime = createHookRuntime([phase, saved, form, catalog, validateForm(form, server).errors])
  const react = {
    ...runtime.react,
    createElement(type, props, ...children) {
      if (typeof type === 'function') return type({ ...props, children })
      return { type, props, children }
    },
  }
  const clientImpl = createClientInstance(react, primitives)
  const registrations = []
  clientImpl.apply(createCtx(registrations, [], modelDirectories === undefined ? {} : { modelDirectories }))
  const slot = registrations.find((entry) => entry.options?.name === 'plugins.bundle.config')
  runtime.beginRender()
  return collectNodes(slot.component({}))
}

function collectNodes(root) {
  const nodes = []
  function visit(node) {
    if (Array.isArray(node)) return node.forEach(visit)
    if (!node?.type) return
    nodes.push(node)
    if (node.type === HostMenu) visit(node.props.anchor)
    visit(node.children)
  }
  visit(root)
  return nodes
}

const settle = async () => {
  await new Promise((resolve) => setImmediate(resolve))
  await new Promise((resolve) => setImmediate(resolve))
}

test('registers prediction, enhancement, and the bundle config card', () => {
  const registrations = []
  const injected = []
  const ctx = createCtx(registrations, injected)

  client.apply(ctx)

  assert.deepEqual(injected.sort(), [
    'conversation.input.overlay',
    'conversation.input.right',
    'plugins.bundle.config',
  ])
  const overlays = registrations.filter((entry) => entry.type === 'slot' && entry.options.name === 'conversation.input.overlay')
  const overlay = overlays.find((entry) => entry.options.id === 'enhance-prompt-prediction')
  const button = registrations.find((entry) => entry.type === 'slot' && entry.options.name === 'conversation.input.right')
  const config = registrations.find((entry) => entry.type === 'slot' && entry.options.name === 'plugins.bundle.config')
  assert.equal(overlay.options.id, 'enhance-prompt-prediction')
  assert.equal(overlay.options.order, 10)
  assert.equal(button.options.id, 'enhance-prompt')
  assert.equal(button.options.order, -10)
  assert.equal(config.options.key, '@lynn123411/dsh-enhance-prompt')
  assert.equal(registrations.some((entry) => entry.type === 'locale' && entry.namespace === 'enhance-prompt'), true)

  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(manifest.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-primitives'), true)
})

test('only the incomplete model selection is reported as invalid', () => {
  const values = {
    ...SERVER_DEFAULTS.values,
    predict: { ...SERVER_DEFAULTS.values.predict, provider: 'mock', model: '' },
    enhance: { ...SERVER_DEFAULTS.values.enhance, provider: 'mock', model: 'valid' },
  }
  const nodes = renderConfig(formFromSettings(values))
  const invalid = nodes.filter(({ props }) => String(props?.['aria-invalid']) === 'true')
  assert.equal(invalid.length, 1)
  const label = nodes.find((node) => node.type === 'label' && node.props.htmlFor === invalid[0].props.id)
  assert.deepEqual(label.children, ['config.predict.model'])
})

test('config actions use unstyled host buttons in normal and retry states', () => {
  const form = formFromSettings(SERVER_DEFAULTS.values)
  const actions = ['config.reset', 'config.save']
  for (const [state, expected] of [[{}, actions], [{ phase: 'failed' }, ['config.retry']], [{ catalog: false }, ['config.retry', ...actions]]]) {
    const nodes = renderConfig(form, SERVER_DEFAULTS, state)
    const buttons = nodes.filter((node) => node.type === HostButton && !node.props['aria-haspopup'])
    assert.deepEqual(buttons.map(({ children }) => children[0]), expected)
    for (const { props, children } of buttons) {
      assert.equal(props.variant, children[0] === 'config.save' ? 'primary' : 'outline')
      assert.equal(props.size, 'sm')
      assert.equal(props.className, undefined)
      assert.equal(props.style, undefined)
    }
  }
})

test('config exposes model, reasoning effort, and the prediction suggestion count', () => {
  const form = formFromSettings(SERVER_DEFAULTS.values)
  const nodes = renderConfig(form)
  const byType = (type) => nodes.filter((node) => node.type === type)
  const switches = byType(HostSwitch)
  assert.equal(switches.length, 1)
  assert.equal(switches[0].props.checked, true)
  assert.equal(switches[0].props.label, 'config.predict.enabled')
  assert.equal(switches[0].props.className, undefined)
  assert.equal(switches[0].props.style, undefined)
  const predictSection = byType('section')[0]
  const predictCard = predictSection.children.find((child) => child?.props?.className === 'dep-config-card')
  assert.equal(collectNodes(predictCard.children[0]).some((node) => node.type === HostSwitch), true)
  assert.equal(renderConfig({ ...form, predict: { ...form.predict, enabled: false } }).find((node) => node.type === HostSwitch).props.checked, false)
  assert.deepEqual(byType('section').map(({ props }) => props['aria-labelledby']), byType('h3').map(({ props }) => props.id))
  assert.deepEqual(byType('h3').map(({ children }) => children[0]), ['config.predict.title', 'config.enhance.title'])
  assert.equal(nodes.some(({ children }) => children.includes('config.label')), false)
  assert.equal(byType('details').length + byType('button').length, 0)
  assert.deepEqual(byType('input').map(node => node.props.id), ['dep-predict-maxSuggestions'])
  const count = byType('input')[0]
  assert.equal(count.props.type, 'number')
  assert.equal(count.props.min, 1)
  assert.equal(count.props.max, 5)
  assert.equal(count.props.step, 1)
  assert.equal(count.props.value, '1')
  assert.equal(count.props['aria-invalid'], undefined)
  assert.equal(byType(HostMenu).filter(node => collectText(node.props.anchor).includes('config.effort.follow')).length, 2)
  assert.equal(collectText(nodes).includes('config.cacheWarning'), false)
  for (const section of ['predict', 'enhance']) {
    for (const override of [{ provider: 'p', model: 'm' }, { reasoningEffort: 'off' }]) {
      const changed = renderConfig({ ...form, [section]: { ...form[section], ...override } })
      assert.equal(changed.filter((node) => node.children.includes('config.cacheWarning')).length, 1)
    }
  }
  assert.equal(byType('select').length, 0)
  assert.equal(byType(HostMenu).length, 4)
  for (const [index, feature] of ['predict', 'enhance'].entries()) {
    const controls = collectNodes(byType('section')[index]).filter(({ type }) => type === HostMenu)
    assert.deepEqual(controls.map(({ props }) => props.anchor.props.id), [`dep-${feature}-model`, `dep-${feature}-effort`])
  }
  for (const { props } of byType(HostMenu)) {
    assert.ok(props.portal && props.minWidthFromAnchor)
    assert.ok(byType('label').some((label) => label.props.htmlFor === props.anchor.props.id))
  }
  assert.equal(byType(HostButton).find(({ children }) => children.includes('config.save')).props.disabled, true)
  const effortOptions = byType(HostMenu)[3].props.items.map(item => item.id)
  assert.deepEqual(effortOptions, SERVER_DEFAULTS.efforts)
  assert.equal(effortOptions.includes('xhigh'), true)

  const fallback = renderConfig(form, SERVER_DEFAULTS, { primitives: 'throw' })
  const toggle = fallback.find((node) => node.type === 'button' && node.props['aria-label'] === 'config.predict.enabled')
  assert.ok(toggle)
  assert.equal(toggle.props['aria-pressed'], true)
  assert.equal(toggle.props.size, 'sm')
  assert.equal(toggle.props.variant, 'outline')
  assert.deepEqual(toggle.children, ['config.on'])
  assert.equal(fallback.some((node) => node.type === HostSwitch), false)
  const unchecked = renderConfig({ ...form, predict: { ...form.predict, enabled: false } }, SERVER_DEFAULTS, { primitives: 'throw' })
  const offToggle = unchecked.find((node) => node.type === 'button' && node.props['aria-label'] === 'config.predict.enabled')
  assert.equal(offToggle.props['aria-pressed'], false)
  assert.deepEqual(offToggle.children, ['config.off'])
})

test('model menus group names, disambiguate routes and retain unavailable selections', () => {
  const form = formFromSettings(SERVER_DEFAULTS.values)
  const catalog = ['first', 'second'].map(id => ({ id, name: id, models: [{ id: 'm', name: 'Same model' }] }))
  const render = (provider, groups) => {
    const values = { ...form, predict: { ...form.predict, provider, model: 'm' } }
    return renderConfig(values, SERVER_DEFAULTS, { catalog: groups }).find(node => node.type === HostMenu).props
  }
  const menu = render('second', catalog)
  assert.equal(menu.selectedId, routeKey('second', 'm'))
  assert.deepEqual(menu.items.map(item => item.id), [
    routeKey('', ''), 'provider:first', routeKey('first', 'm'), 'provider:second', routeKey('second', 'm'),
  ])
  assert.deepEqual(menu.items.filter(item => item.type === 'label').map(item => item.text), ['first', 'second'])
  assert.deepEqual(collectText(menu.anchor), ['Same model · second'])
  assert.equal(menu.search, undefined)
  assert.equal(Boolean(render('second', null).anchor.props.disabled), false)
  assert.ok(collectText(render('second', []).anchor).join('').includes('unavailableModel'))
  assert.ok(render('second', Array.from({ length: 14 }, (_, i) => ({ ...catalog[0], id: String(i) }))).search)
})

test('the config card uses effort options supplied by the server', () => {
  const server = {
    ...SERVER_DEFAULTS,
    efforts: ['', 'low', 'xhigh'],
  }
  const form = formFromSettings(SERVER_DEFAULTS.values)
  const nodes = renderConfig(form, server)
  const effort = nodes.find(node => node.type === HostMenu && node.props.anchor.props.id === 'dep-predict-effort')
  assert.deepEqual(effort.props.items.map(item => item.id), ['', 'low', 'xhigh'])
  assert.equal(validateForm({ ...form, enhance: { ...form.enhance, reasoningEffort: 'high' } }, server).errors['enhance.reasoningEffort'], true)
  assert.equal(validateForm({ ...form, enhance: { ...form.enhance, reasoningEffort: 'xhigh' } }, server).errors['enhance.reasoningEffort'], undefined)
})

test('dictionaries have the same keys in both languages', () => {
  assert.deepEqual(Object.keys(DICTIONARIES.en).sort(), Object.keys(DICTIONARIES.zh).sort())
  assert.equal(DICTIONARIES.zh.predicting, '正在预测中……')
  assert.equal(DICTIONARIES.en.predicting, 'Predicting…')
  assert.equal(DICTIONARIES.zh.predictError, '预测请求错误')
  assert.equal(DICTIONARIES.en.predictError, 'Prediction request failed')
  assert.equal(DICTIONARIES.en['config.effort.xhigh'], 'Extra high')
  assert.equal(DICTIONARIES.zh['config.effort.xhigh'], '超高')
  assert.equal(DICTIONARIES.zh.stopResult, '停止')
  assert.equal(DICTIONARIES.en.replaceResult, 'Replace draft')
  assert.equal(DICTIONARIES.zh.configureModel, '配置模型')
  assert.equal(DICTIONARIES.en.configureModel, 'Configure model')
  assert.ok(DICTIONARIES.zh.replaceReferenceNote.includes('@'))
  assert.equal(Object.hasOwn(DICTIONARIES.en, 'replaceBlocked'), false)
  assert.equal(Object.hasOwn(DICTIONARIES.zh, 'replaceBlocked'), false)
  assert.equal(DICTIONARIES.zh.ready.includes('Escape'), false)
  assert.equal(DICTIONARIES.zh.readyOne.includes('Alt'), false)
  assert.equal(DICTIONARIES.zh['config.label'], '输入区增强')
  assert.match(client.__testing.PREDICTION_CSS, /:has\(\[data-composer-prediction\]\)/)
  assert.doesNotMatch(client.__testing.PREDICTION_CSS, /:focus/)
})

test('the client test stand-in rejects undeclared services', () => {
  const ctx = createCtx([], [])
  assert.throws(() => ctx.configForms, /undeclared service read/)
})

test('button state follows draft, phase, and request', () => {
  assert.deepEqual(
    buttonState({ busy: false, phase: 'plain', draft: '' }),
    { mode: 'empty', disabled: true, label: 'tooShort' },
  )
  assert.deepEqual(
    buttonState({ busy: false, phase: 'sending', draft: '   ' }),
    { mode: 'empty', disabled: true, label: 'tooShort' },
  )
  assert.deepEqual(
    buttonState({ busy: false, phase: 'plain', draft: 'hello' }),
    { mode: 'idle', disabled: false, label: 'label' },
  )
  assert.deepEqual(
    buttonState({ busy: true, phase: 'plain', draft: 'hello' }),
    { mode: 'busy', disabled: true, label: 'enhancing' },
  )
  assert.deepEqual(
    buttonState({ busy: false, phase: 'sending', draft: 'hello' }),
    { mode: 'blocked', disabled: true, label: 'blocked' },
  )
  assert.deepEqual(
    buttonState({ busy: false, phase: 'plain', draft: 'x'.repeat(20_001) }),
    { mode: 'long', disabled: true, label: 'tooLong' },
  )
})

test('HoverCard wraps the button with label, reason, settings hint, and a native-title fallback', async (t) => {
  let fetchController
  let signal
  t.mock.method(globalThis, 'fetch', (url, init) => {
    if (url !== '/enhance-prompt/v1') return Promise.reject(new Error('offline'))
    signal = init.signal
    return Promise.resolve(new Response(new ReadableStream({ start(controller) { fetchController = controller } }), {
      headers: { 'content-type': 'text/event-stream' },
    }))
  })
  const { render, input } = mountEnhancement({ input: { draft: 'hello', phase: 'plain' } })
  let tree = render()
  let hover = hoverOf(tree)
  assert.notEqual(hover, null)
  assert.equal(hover.props.surface, 'theme')
  assert.equal(hover.props.disabled, false)
  const button = hover.props.anchor
  assert.equal(button.props.title, 'label')
  assert.equal(button.props['aria-label'], 'label')
  let texts = collectText(hover.props.content)
  assert.equal(texts.includes('label'), true)
  assert.equal(texts.includes('hoverIdle'), true)
  assert.equal(texts.includes('hoverSettings'), true)

  input.phase = 'sending'
  tree = render()
  hover = hoverOf(tree)
  assert.equal(hover.props.anchor.props.disabled, true)
  assert.equal(hover.props.anchor.props.title, 'blocked')
  assert.equal(collectText(hover.props.content).includes('blocked'), true)

  input.phase = 'plain'
  tree = render()
  buttonOf(tree).props.onClick({ detail: 1 })
  await settle()
  tree = render()
  hover = hoverOf(tree)
  assert.equal(hover.props.disabled, true)
  assert.equal(hover.props.anchor.props.title, 'enhancing')
  assert.equal(collectText(hover.props.content).includes('enhancing'), true)
  assert.ok(fetchController)
  assert.ok(signal)

  const fallback = mountEnhancement({ primitives: 'throw', input: { draft: 'hello', phase: 'plain' } })
  const fallbackTree = fallback.render()
  assert.equal(fallbackTree.children[1].type, 'button')
  assert.equal(fallbackTree.children[1].props.title, 'label')
  assert.equal(fallbackTree.children[1].props['aria-label'], 'label')
})

test('enhancement streams deltas into the preview, resets on repair, and can replace the draft', async (t) => {
  const streams = []
  t.mock.method(globalThis, 'fetch', (url, init) => {
    if (url !== '/enhance-prompt/v1') return Promise.reject(new Error('offline'))
    const controllerRef = {}
    const body = new ReadableStream({ start(controller) { controllerRef.controller = controller } })
    streams.push({ ...controllerRef, signal: init.signal, body })
    return Promise.resolve(new Response(body, { headers: { 'content-type': 'text/event-stream' } }))
  })
  const copied = []
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text) => copied.push(text) } })
  t.after(() => { delete navigator.clipboard })

  const { render, drafts } = mountEnhancement()
  const push = (event) => streams.at(-1).controller.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(event)}\n\n`))

  let tree = render()
  buttonOf(tree).props.onClick({ detail: 1 })
  await settle()
  tree = render()
  let preview = previewProps(tree)
  assert.equal(preview.streaming, true)
  assert.equal(preview.text, '')
  let result = renderResult(tree)
  assert.equal(result.children[1].children[0], 'enhancing')
  assert.deepEqual(result.children[2].children.map((b) => b.children[0]), ['closeResult', 'stopResult'])

  push({ type: 'delta', text: '第一段' })
  await settle()
  tree = render()
  assert.equal(previewProps(tree).text, '第一段')

  push({ type: 'reset' })
  push({ type: 'delta', text: '第二段' })
  await settle()
  tree = render()
  assert.equal(previewProps(tree).text, '第二段')

  push({ type: 'done', text: '最终改写' })
  streams.at(-1).controller.close()
  await settle()
  tree = render()
  preview = previewProps(tree)
  assert.equal(preview.streaming, false)
  assert.equal(preview.text, '最终改写')
  result = renderResult(tree)
  assert.deepEqual(result.children[2].children.map((b) => b.children[0]), ['closeResult', 'copyResult', 'replaceResult'])
  assert.equal(result.children[2].children[2].props.disabled, undefined)
  assert.equal(result.children[2].children[2].props['data-primary'], 'true')

  await preview.onCopy()
  tree = render()
  assert.deepEqual(copied, ['最终改写'])
  assert.equal(previewProps(tree).copyStatus, 'copiedResult')
  assert.equal(renderResult(tree).children[3].children[0], 'copiedResult')

  previewProps(tree).onReplace()
  assert.deepEqual(drafts, ['最终改写'])
  tree = render()
  assert.equal(tree.children[2], null)
})

test('stopping an enhancement aborts the request and keeps the draft', async (t) => {
  let signal
  let controller
  t.mock.method(globalThis, 'fetch', (url, init) => {
    if (url !== '/enhance-prompt/v1') return Promise.reject(new Error('offline'))
    signal = init.signal
    const body = new ReadableStream({ start(value) { controller = value } })
    return Promise.resolve(new Response(body, { headers: { 'content-type': 'text/event-stream' } }))
  })
  const { render, drafts, input } = mountEnhancement()
  let tree = render()
  buttonOf(tree).props.onClick({ detail: 1 })
  await settle()
  tree = render()
  assert.equal(previewProps(tree).streaming, true)
  const result = renderResult(tree)
  result.children[2].children[1].props.onClick()
  assert.equal(signal.aborted, true)
  tree = render()
  assert.equal(tree.children[2], null)
  assert.deepEqual(tree.children[0].children, ['error.cancelled'])
  assert.equal(input.draft, '根据 @README.md 整理更新说明')
  assert.deepEqual(drafts, [])
  controller.close()
})

test('draft replacement still works when references or attachments exist', async (t) => {
  t.mock.method(globalThis, 'fetch', (url) => {
    if (url !== '/enhance-prompt/v1') return Promise.reject(new Error('offline'))
    return Promise.resolve(new Response(JSON.stringify({ text: '改写结果' }), {
      headers: { 'content-type': 'application/json' },
    }))
  })
  for (const input of [
    { draft: '参考 @README.md', occurrences: [{ from: 3, to: 12 }], attachmentIds: [] },
    { draft: '看这个附件', occurrences: [], attachmentIds: ['attachment-1'] },
  ]) {
    const { render, drafts } = mountEnhancement({ input })
    let tree = render()
    buttonOf(tree).props.onClick({ detail: 1 })
    await settle()
    tree = render()
    const preview = previewProps(tree)
    assert.equal(preview.streaming, false)
    assert.equal('replaceBlocked' in preview, false)
    const result = renderResult(tree)
    const replace = result.children[2].children[2]
    assert.equal(replace.children[0], 'replaceResult')
    assert.equal(replace.props.disabled, undefined)
    if (input.occurrences.length > 0) {
      assert.equal(result.children.length, 5)
      assert.deepEqual(result.children[4].children, ['replaceReferenceNote'])
      assert.equal(result.children[4].props.role, 'note')
    } else {
      assert.equal(result.children.length, 4)
      assert.equal(result.children[4], undefined)
    }
    replace.props.onClick()
    assert.deepEqual(drafts, ['改写结果'])
  }
})

test('stale enhancement results report draft changes and errors preserve the draft', async (t) => {
  const requests = []
  t.mock.method(globalThis, 'fetch', (url) => {
    if (url !== '/enhance-prompt/v1') return Promise.reject(new Error('offline'))
    return new Promise((resolve) => requests.push((value) => resolve(new Response(JSON.stringify({ text: value }), {
      headers: { 'content-type': 'application/json' },
    }))))
  })
  const { render, input, drafts } = mountEnhancement()
  let tree = render()
  buttonOf(tree).props.onClick({ detail: 1 })
  await settle()
  tree = render()
  assert.equal(previewProps(tree).streaming, true)
  input.draftRev += 1
  render()
  requests.shift()('stale result')
  await settle()
  tree = render()
  assert.equal(tree.children[2], null)
  assert.deepEqual(tree.children[0].children, ['error.draftChanged'])

  tree = render()
  buttonOf(tree).props.onClick({ detail: 1 })
  await settle()
  requests.shift()('增强结果正文')
  await settle()
  tree = render()
  const preview = previewProps(tree)
  assert.equal(preview.text, '增强结果正文')
  preview.onClose()
  tree = render()
  assert.equal(tree.children[2], null)
  assert.deepEqual(drafts, [])
})

test('enhancement error codes map to localized messages', () => {
  assert.equal(enhanceMessageKey('network'), 'error.network')
  assert.equal(enhanceMessageKey('timeout'), 'error.timeout')
  assert.equal(enhanceMessageKey('unauthorized'), 'error.unauthorized')
  assert.equal(enhanceMessageKey('forbidden'), 'error.unauthorized')
  assert.equal(enhanceMessageKey('rate-limit'), 'error.rateLimit')
  assert.equal(enhanceMessageKey('server'), 'error.server')
  assert.equal(enhanceMessageKey('cancelled'), 'error.cancelled')
  assert.equal(enhanceMessageKey('truncated'), 'error.truncated')
  assert.equal(enhanceMessageKey('empty'), 'error.empty')
  assert.equal(enhanceMessageKey('no-model'), 'error.noModel')
  assert.equal(enhanceMessageKey('too-short'), 'tooShort')
  assert.equal(enhanceMessageKey('too-long'), 'tooLong')
  assert.equal(enhanceMessageKey('draft-changed'), 'error.draftChanged')
  assert.equal(enhanceMessageKey('something-else'), 'error.default')
})

test('enhancement SSE frames parse one JSON event per data line', () => {
  assert.deepEqual(enhanceParseFrame('data: {"type":"delta","text":"你好"}\n\n'), { type: 'delta', text: '你好' })
  assert.deepEqual(enhanceParseFrame('data:{"type":"done","text":"ok"}'), { type: 'done', text: 'ok' })
  assert.equal(enhanceParseFrame('event: ping\ndata:'), undefined)
  assert.equal(enhanceParseFrame('data: {broken'), undefined)
})

test('enhancement SSE text parsing returns the final text, resets, or an error code', () => {
  assert.deepEqual(
    enhanceParseSseText('data: {"type":"delta","text":"你"}\n\ndata: {"type":"done","text":"你好"}\n\n'),
    { text: '你好' },
  )
  assert.deepEqual(
    enhanceParseSseText('data: {"type":"delta","text":"你"}\n\ndata: {"type":"error","code":"rate-limit"}\n\n'),
    { error: 'rate-limit' },
  )
  assert.deepEqual(enhanceParseSseText('data: {"type":"delta","text":"你"}\n\n'), { error: 'default' })
  assert.deepEqual(enhanceParseSseText('data: {"type":"done","text":""}\n\n'), { error: 'empty' })
  const seen = []
  let resets = 0
  assert.deepEqual(
    enhanceParseSseText(
      'data: {"type":"delta","text":"old"}\n\ndata: {"type":"reset"}\n\ndata: {"type":"delta","text":"new"}\n\ndata: {"type":"done","text":"new!"}\n\n',
      (text) => seen.push(text),
      () => { resets += 1 },
    ),
    { text: 'new!' },
  )
  assert.deepEqual(seen, ['old', 'new'])
  assert.equal(resets, 1)
})

test('the enhancement SSE reader joins delta chunks, resets, and prefers the done text', async () => {
  const body = streamOf([
    'data: {"type":"delta","text":"你"}\n\n',
    'data: {"type":"reset"}\n\n',
    'data: {"type":"delta","text":"好"}\n\ndata: {"type":"done","text":"你好！"}\n\n',
  ])
  const seen = []
  let resets = 0
  const result = await consumeEnhanceSse(
    body,
    new AbortController().signal,
    (text) => seen.push(text),
    () => { resets += 1 },
  )
  assert.deepEqual(result, { text: '你好！' })
  assert.deepEqual(seen, ['你', '好'])
  assert.equal(resets, 1)
})

test('the enhancement SSE reader reports an error event and unfinished streams', async () => {
  assert.deepEqual(
    await consumeEnhanceSse(streamOf(['data: {"type":"error","code":"rate-limit"}\n\n']), new AbortController().signal),
    { error: 'rate-limit' },
  )
  assert.deepEqual(
    await consumeEnhanceSse(streamOf(['data: {"type":"delta","text":"partial"}\n\n']), new AbortController().signal),
    { error: 'default' },
  )
})

test('config submits model routes, effort, and the prediction suggestion count', () => {
  const form = formFromSettings(SERVER_DEFAULTS.values)
  const { valid, payload } = validateForm(form, SERVER_DEFAULTS)
  assert.equal(valid, true)
  assert.deepEqual(Object.keys(payload.enhance).sort(), ['model', 'provider', 'reasoningEffort'])
  assert.deepEqual(Object.keys(payload.predict).sort(), ['enabled', 'maxSuggestions', 'model', 'provider', 'reasoningEffort'])
  assert.equal(payload.predict.maxSuggestions, 1)
  assert.equal(payload.predict.enabled, true)
  assert.equal(formFromSettings({ predict: { enabled: false } }).predict.enabled, false)
  assert.equal(sameSettings(payload, formFromSettings(payload)), true)

  const halfPair = { ...form, predict: { ...form.predict, provider: 'mock', model: '' } }
  assert.equal(validateForm(halfPair, SERVER_DEFAULTS).errors['predict.provider'], true)
  assert.equal(validateForm(halfPair, SERVER_DEFAULTS).errors['predict.model'], true)

  const badEffort = { ...form, enhance: { ...form.enhance, reasoningEffort: 'thinking' } }
  assert.equal(validateForm(badEffort, SERVER_DEFAULTS).errors['enhance.reasoningEffort'], true)

  const xhighEffort = { ...form, enhance: { ...form.enhance, reasoningEffort: 'xhigh' } }
  assert.equal(validateForm(xhighEffort, SERVER_DEFAULTS).valid, true)

  for (const maxSuggestions of [0, 6, 1.5, '', '2']) {
    const invalidCount = { ...form, predict: { ...form.predict, maxSuggestions } }
    assert.equal(validateForm(invalidCount, SERVER_DEFAULTS).errors['predict.maxSuggestions'], true)
  }
  for (const maxSuggestions of [1, 5]) {
    const validCount = { ...form, predict: { ...form.predict, maxSuggestions } }
    assert.equal(validateForm(validCount, SERVER_DEFAULTS).valid, true)
  }

  assert.equal(sameSettings(payload, { ...payload, predict: { ...payload.predict, reasoningEffort: 'low' } }), false)
  assert.equal(saveErrorKey({ reason: 'invalid-model' }), 'config.error.invalidModel')
  assert.equal(saveErrorKey({ reason: 'models-unavailable' }), 'config.error.modelsUnavailable')
  assert.equal(saveErrorKey({ reason: 'settings-unavailable' }), 'config.error.settingsUnavailable')
  assert.equal(saveErrorKey({ reason: 'invalid-settings' }), 'config.saveFailed')
  assert.equal(saveErrorKey({ reason: 'other' }), 'config.saveFailed')
})

test('model route keys survive a round-trip', () => {
  assert.deepEqual(splitRouteKey(routeKey('p', 'm')), { provider: 'p', model: 'm' })
  assert.deepEqual(splitRouteKey(routeKey('', '')), { provider: '', model: '' })
  assert.equal(routeKey('p', 'm'), '["p","m"]')
})

test('settings store publishes and reads one snapshot', () => {
  const initial = readSettings()
  assert.equal(initial, null)
  const value = settingsWith(SERVER_DEFAULTS.values)
  publishSettings(value)
  assert.deepEqual(readSettings(), value)
})

test('prediction helpers clean candidates and pause or bound polling', () => {
  assert.equal(predictionSuffix('hello world', ''), 'hello world')
  assert.equal(predictionSuffix('hello world', 'hello'), ' world')
  assert.equal(predictionSuffix('hello world', 'hello world'), '')
  assert.equal(predictionSuffix('hello world', 'goodbye'), '')

  const pending = { status: 'pending', turn: 2, items: [] }
  assert.deepEqual(predictionPollStep(pending, 0, false), { snapshot: pending, schedule: true, polls: 1 })
  assert.deepEqual(predictionPollStep(pending, 0, true), { snapshot: pending, schedule: false, polls: 0 })
  assert.deepEqual(predictionPollStep(pending, PREDICTION_POLL_LIMIT, false), {
    snapshot: { status: 'error', turn: 2, items: [] },
    schedule: false,
    polls: PREDICTION_POLL_LIMIT,
  })
  assert.deepEqual(predictionPollStep(pending, PREDICTION_POLL_LIMIT, true), {
    snapshot: { status: 'error', turn: 2, items: [] },
    schedule: false,
    polls: PREDICTION_POLL_LIMIT,
  })
  const exhausted = predictionPollStep(pending, PREDICTION_POLL_LIMIT, false).snapshot
  const held = applySnapshot({ status: 'pending', turn: 2, items: [], index: 0 }, exhausted)
  const view = deriveView({
    prediction: held,
    draft: '',
    dismissed: null,
    focused: false,
    caretAtEnd: null,
    enabled: true,
    running: false,
  })
  assert.deepEqual(view, { kind: 'error' })
  const ready = { status: 'ready', turn: 2, items: ['a'] }
  assert.deepEqual(predictionPollStep(ready, 5, false), { snapshot: ready, schedule: false, polls: 5 })
})

test('prediction snapshots distinguish pending, ready, error, and idle states', () => {
  assert.equal(PREDICTION_STATE_ENDPOINT, '/enhance-prompt/prediction')
  assert.equal(PREDICTION_POLL_LIMIT, 300)
  assert.equal(PREDICTION_POLL_INITIAL_MS, 500)
  assert.equal(PREDICTION_POLL_MAX_MS, 8000)
  assert.equal(PREDICTION_POLL_BUDGET_MS, 150000)
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 50].map(predictionPollDelay), [500, 500, 1000, 2000, 4000, 8000, 8000, 8000])
  const pending = { status: 'pending', turn: 2, items: [] }
  assert.deepEqual(predictionPollStep(pending, 0, false, PREDICTION_POLL_BUDGET_MS - 1), { snapshot: pending, schedule: true, polls: 1 })
  assert.deepEqual(predictionPollStep(pending, 0, false, PREDICTION_POLL_BUDGET_MS), {
    snapshot: { status: 'error', turn: 2, items: [] },
    schedule: false,
    polls: 0,
  })
  assert.deepEqual(predictionPollStep(pending, 0, true, PREDICTION_POLL_BUDGET_MS - 1), { snapshot: pending, schedule: false, polls: 0 })
  assert.deepEqual(predictionSnapshot({ status: 'ready', turn: 2, items: ['a', '', 3] }), {
    status: 'ready',
    turn: 2,
    items: ['a'],
  })
  assert.deepEqual(predictionSnapshot({ status: 'pending', turn: 2, items: ['ignored'] }), {
    status: 'pending',
    turn: 2,
    items: [],
  })
  assert.deepEqual(predictionSnapshot({ status: 'waiting', turn: 3 }), {
    status: 'pending',
    turn: 3,
    items: [],
  })
  assert.deepEqual(predictionSnapshot({ status: 'error', turn: 2 }), {
    status: 'error',
    turn: 2,
    items: [],
  })
  assert.deepEqual(predictionSnapshot({ status: 'none', turn: 2 }), {
    status: 'idle',
    turn: 2,
    items: [],
  })
  assert.equal(predictionSnapshot(null), null)
})

test('the held snapshot keeps the selected candidate within a turn and never goes back', () => {
  assert.deepEqual(NO_PREDICTION, { status: 'idle', turn: 0, items: [], index: 0 })
  const pending = applySnapshot(NO_PREDICTION, { status: 'pending', turn: 1, items: [] })
  assert.deepEqual(pending, { status: 'pending', turn: 1, items: [], index: 0 })
  const ready = applySnapshot(pending, { status: 'ready', turn: 1, items: ['a', 'b'] })
  assert.deepEqual(ready, { status: 'ready', turn: 1, items: ['a', 'b'], index: 0 })
  const cycled = { ...ready, index: 1 }
  assert.equal(applySnapshot(cycled, { status: 'ready', turn: 1, items: ['a', 'b'] }).index, 1)
  assert.equal(applySnapshot(cycled, { status: 'ready', turn: 1, items: ['a'] }).index, 0)
  const changed = applySnapshot(cycled, { status: 'ready', turn: 2, items: ['c'] })
  assert.equal(changed.index, 0)
  assert.equal(applySnapshot(changed, { status: 'ready', turn: 1, items: ['a', 'b'] }), changed)
  assert.deepEqual(applySnapshot(ready, { status: 'error', turn: 1, items: [] }), {
    status: 'error',
    turn: 1,
    items: [],
    index: 0,
  })
  assert.deepEqual(applySnapshot(ready, { status: 'idle', turn: 1, items: [] }), {
    status: 'idle',
    turn: 1,
    items: [],
    index: 0,
  })
})

test('the view is derived from the snapshot, the draft, and the caret', () => {
  const ready = { status: 'ready', turn: 3, items: ['我刷新看下效果', '我刷新看下'], index: 0 }
  const base = {
    prediction: ready,
    focused: true,
    caretAtEnd: true,
    enabled: true,
    running: false,
  }
  const view = (draft, extra = {}) => deriveView({ ...base, draft, ...extra })

  assert.deepEqual(view(''), {
    kind: 'suggestion',
    candidate: '我刷新看下效果',
    suffix: '我刷新看下效果',
    index: 0,
    count: 2,
  })
  assert.equal(view('我刷新看下效').suffix, '果')
  assert.deepEqual(view('别的'), HIDDEN_VIEW)
  assert.deepEqual(view('我刷新', { caretAtEnd: false }), HIDDEN_VIEW)
  assert.deepEqual(view('我刷新', { focused: false, caretAtEnd: null }), HIDDEN_VIEW)
  assert.equal(view('', { focused: false }).suffix, '我刷新看下效果')
  assert.equal(view('', { prediction: { ...ready, index: 1 } }).candidate, '我刷新看下')
  assert.deepEqual(view('', { enabled: false }), HIDDEN_VIEW)
  assert.deepEqual(view('', { running: true }), HIDDEN_VIEW)

  assert.deepEqual(view('我刷新', { caretAtEnd: null }), HIDDEN_VIEW)
  assert.equal(view('', { caretAtEnd: null }).suffix, '我刷新看下效果')
  assert.equal(view('', { focused: false, caretAtEnd: null }).suffix, '我刷新看下效果')
  assert.equal(view('', { caretAtEnd: false }).suffix, '我刷新看下效果')

  assert.deepEqual(view('我刷新看下效果'), HIDDEN_VIEW)
  assert.equal(view('我刷新看下效').suffix, '果')
  assert.equal(view('').suffix, '我刷新看下效果')

  const idle = { focused: false }
  assert.deepEqual(view('', { ...idle, prediction: { status: 'pending', turn: 3, items: [], index: 0 } }), { kind: 'pending' })
  assert.deepEqual(view('', { ...idle, prediction: { status: 'error', turn: 3, items: [], index: 0 } }), { kind: 'error' })
  assert.deepEqual(view('我', { ...idle, prediction: { status: 'pending', turn: 3, items: [], index: 0 } }), HIDDEN_VIEW)
  assert.deepEqual(view('', { prediction: { status: 'error', turn: 3, items: [], index: 0 } }), HIDDEN_VIEW)
  assert.deepEqual(view('', { ...idle, prediction: { status: 'idle', turn: 3, items: [], index: 0 } }), HIDDEN_VIEW)
  assert.deepEqual(view('', { ...idle, prediction: { ...ready, items: [] } }), HIDDEN_VIEW)
})

test('prediction hints only show the candidate controls that apply', () => {
  assert.equal(suggestionHintText(1), 'Tab')
  assert.equal(suggestionHintText(2), 'Tab / Alt+↓ / Alt+↑')
  assert.equal(suggestionHintText(5), 'Tab / Alt+↓ / Alt+↑')
  assert.deepEqual(suggestionHintKeys(1), ['Tab'])
  assert.deepEqual(suggestionHintKeys(2), ['Tab', 'Alt+↓', 'Alt+↑'])
  assert.deepEqual(suggestionHintKeys(5), ['Tab', 'Alt+↓', 'Alt+↑'])
})

test('candidate hint keycaps scale with the composer font and align on the text line', () => {
  assert.match(HINT_GROUP_STYLE.fontSize, /em$/)
  assert.match(BADGE_STYLE.fontSize, /em$/)
  assert.equal(KEYCAP_STYLE.fontSize, 'inherit')
  for (const value of [HINT_GROUP_STYLE, KEYCAP_STYLE, HINT_SEPARATOR_STYLE, BADGE_STYLE]) {
    assert.equal(value.verticalAlign, 'text-bottom')
  }
  assert.equal(HINT_GROUP_STYLE.whiteSpace, 'nowrap')
  assert.match(KEYCAP_STYLE.border, /1px solid/)
  assert.match(KEYCAP_STYLE.padding, /em$/)
  assert.match(KEYCAP_STYLE.borderRadius, /em$/)
  assert.match(HINT_SEPARATOR_STYLE.margin, /em/)
})

test('the prediction replica measures the ghost paragraph instead of its own editor-sized box', (t) => {
  const previous = globalThis.window.getComputedStyle
  const host = {
    firstElementChild: { getBoundingClientRect: () => ({ height: 40 }) },
    scrollHeight: 400,
  }
  globalThis.window.getComputedStyle = (node) => ({
    getPropertyValue: (name) => {
      if (node === host) {
        return {
          'padding-top': '4px',
          'padding-bottom': '6px',
          'border-top-width': '1px',
          'border-bottom-width': '2px',
        }[name] ?? '0px'
      }
      return { 'margin-top': '3px', 'margin-bottom': '5px' }[name] ?? '0px'
    },
  })
  t.after(() => {
    if (previous === undefined) delete globalThis.window.getComputedStyle
    else globalThis.window.getComputedStyle = previous
  })
  assert.equal(replicaContentHeight(host), 40 + 3 + 5 + 4 + 6 + 1 + 2)
  assert.equal(replicaContentHeight({ firstElementChild: null, scrollHeight: 20 }), 20)
  assert.equal(replicaContentHeight(null), 0)
  assert.equal(initialEnhancePanelX(1000, 390), 305)
  assert.equal(initialEnhancePanelX(300, 390), 0)
})

test('the replica copies every property that moves glyphs', () => {
  assert.equal(cssName('WebkitFontSmoothing'), '-webkit-font-smoothing')
  assert.equal(cssName('fontVariantEastAsian'), 'font-variant-east-asian')
  assert.equal(cssName('lineHeight'), 'line-height')
  for (const property of [
    'boxSizing',
    'paddingLeft',
    'fontFamily',
    'fontSize',
    'lineHeight',
    'letterSpacing',
    'wordSpacing',
    'tabSize',
    'whiteSpace',
    'wordBreak',
    'overflowWrap',
    'lineBreak',
  ]) {
    assert.equal(REPLICA_PROPS.includes(property), true, property)
  }
  for (const property of ['marginTop', 'marginBottom', ...REPLICA_PROPS]) {
    assert.equal(BLOCK_PROPS.includes(property), true, property)
  }
})

test('the plugin is renamed to 输入区增强 while keeping its package identity', () => {
  const zh = JSON.parse(readFileSync(new URL('../locale/zh.json', import.meta.url), 'utf8'))
  const en = JSON.parse(readFileSync(new URL('../locale/en.json', import.meta.url), 'utf8'))
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(zh.meta.title, '输入区增强')
  assert.equal(en.meta.title, 'Composer enhancements')
  assert.equal(zh.meta.description, '按 Tab 采纳下一句建议；点模型选择器旁的六芒星可流式预览并替换增强后的草稿。')
  assert.equal(en.meta.description, 'Press Tab to accept a predicted reply; use the star beside the model picker to stream an enhanced prompt, then copy or replace your draft.')
  assert.match(manifest.description, /^输入区增强/)
  assert.match(manifest.dsh.catalog.summary.zh, /^输入区增强/)
  assert.equal(manifest.name, '@lynn123411/dsh-enhance-prompt')
  assert.equal(JSON.stringify(zh).includes('增强提示词与输入预测'), false)
})

test('reasoning effort options follow the selected model supported efforts', () => {
  const { effortsForModel } = client.__testing
  const catalog = [
    { id: 'p', name: 'P', models: [{ id: 'm', name: 'M', efforts: ['low', 'high'] }, { id: 'plain', name: 'Plain' }] },
  ]
  assert.deepEqual(effortsForModel(catalog, 'p', 'm', SERVER_DEFAULTS.efforts), ['', 'low', 'high'])
  assert.deepEqual(effortsForModel(catalog, 'p', 'plain', SERVER_DEFAULTS.efforts), SERVER_DEFAULTS.efforts)
  assert.deepEqual(effortsForModel(catalog, 'p', 'missing', SERVER_DEFAULTS.efforts), SERVER_DEFAULTS.efforts)
  assert.deepEqual(effortsForModel(null, 'p', 'm', SERVER_DEFAULTS.efforts), SERVER_DEFAULTS.efforts)

  const form = { ...formFromSettings(SERVER_DEFAULTS.values), predict: { ...formFromSettings(SERVER_DEFAULTS.values).predict, provider: 'p', model: 'm' } }
  const nodes = renderConfig(form, SERVER_DEFAULTS, { catalog })
  const effort = nodes.find(node => node.type === HostMenu && node.props.anchor.props.id === 'dep-predict-effort')
  assert.deepEqual(effort.props.items.map(item => item.id), ['', 'low', 'high'])
  assert.equal(effort.props.items.some(item => item.id === 'xhigh' || item.id === 'max'), false)
})

test('model-unavailable maps to a specific message and prediction error reason', () => {
  assert.equal(enhanceMessageKey('model-unavailable'), 'error.modelUnavailable')
  assert.equal(enhanceMessageKey('history-unavailable'), 'error.historyUnavailable')
  assert.equal(DICTIONARIES.zh['error.modelUnavailable'], '所选模型不在当前模型目录中，请重新选择')
  assert.ok(DICTIONARIES.en['error.modelUnavailable'].length > 0)
  const snap = predictionSnapshot({ status: 'error', turn: 2, items: [], reason: 'model-unavailable' })
  assert.deepEqual(snap, { status: 'error', turn: 2, items: [], reason: 'model-unavailable' })
  const view = deriveView({ prediction: { ...snap, index: 0 }, draft: '', focused: false, caretAtEnd: null, enabled: true, running: false })
  assert.deepEqual(view, { kind: 'error', reason: 'model-unavailable' })
})

test('ComposerPrediction subscribes running through slot useSession without reading useSessionStatus', () => {
  const runtime = createHookRuntime()
  const react = {
    ...React,
    ...runtime.react,
    useLayoutEffect: () => {},
    useEffect: () => {},
    useSyncExternalStore: (sub, get) => get(),
  }
  const clientImpl = createClientInstance(react)
  const registrations = []
  clientImpl.apply(createCtx(registrations, []))
  const overlay = registrations.find(entry => entry.options?.id === 'enhance-prompt-prediction')
  const seen = []
  const useSession = (selector) => {
    seen.push(selector)
    return selector({ running: false })
  }
  const slotProps = {
    sessionId: 'session-a',
    useInput: (selector) => selector({ draft: '' }),
    useSession,
    inputActions: {},
  }
  const props = new Proxy(slotProps, {
    get(target, key) {
      if (key === 'useSessionStatus') throw new Error('useSessionStatus must not be read')
      return Reflect.get(target, key)
    },
  })
  const element = overlay.component(props)
  assert.doesNotThrow(() => element.type(element.props))
  assert.equal(seen.length, 2)
  assert.equal(seen[0]({ running: true }), true)
  assert.equal(seen[0]({ running: false }), false)
  assert.equal(seen[0](undefined), false)
  assert.equal(seen[1]({ subagent: { address: {} } }), true)
  assert.equal(seen[1]({ subagent: null }), false)
  assert.equal(seen[1](undefined), false)
})

test('ComposerPrediction renders nothing and stays disabled for subagent sessions', () => {
  const runtime = createHookRuntime()
  const react = {
    ...React,
    ...runtime.react,
    useLayoutEffect: () => {},
    useEffect: () => {},
    useSyncExternalStore: (sub, get) => get(),
  }
  const clientImpl = createClientInstance(react)
  const registrations = []
  clientImpl.apply(createCtx(registrations, []))
  const overlay = registrations.find(entry => entry.options?.id === 'enhance-prompt-prediction')
  for (const isSubagent of [true, false]) {
    const element = overlay.component({
      sessionId: 'session-sub-check',
      useInput: (selector) => selector({ draft: '' }),
      useSession: (selector) => selector({ running: false, subagent: isSubagent ? { address: {} } : null }),
      inputActions: {},
      t: (key) => key,
    })
    const rendered = element.type(element.props)
    if (isSubagent) assert.equal(rendered, null)
    else assert.notEqual(rendered, null)
  }
})

test('plainDraftOf caches getComputedStyle per call without retaining stale styles', () => {
  const { plainDraftOf } = client.__testing
  const editor = { childElementCount: 1, textContent: 'hello' }
  const block = { tagName: 'DIV', parentElement: editor, _display: 'block', _fontSize: '14px' }
  const spans = Array.from({ length: 6 }, () => ({ tagName: 'SPAN', parentElement: block, _display: 'inline', _fontSize: '14px' }))
  editor.querySelectorAll = () => [block, ...spans]
  const nodes = [block, ...spans]
  const counts = new Map()
  const previous = globalThis.window.getComputedStyle
  globalThis.window.getComputedStyle = (node) => {
    counts.set(node, (counts.get(node) ?? 0) + 1)
    return {
      display: node._display,
      getPropertyValue(name) {
        if (/^(padding|margin|border)-/.test(name)) return '0px'
        return node._fontSize
      },
    }
  }
  try {
    assert.equal(plainDraftOf(editor, 'hello'), 'hello')
    assert.equal(counts.get(block), 1)
    for (const span of spans) assert.equal(counts.get(span), 1)

    block._fontSize = '20px'
    assert.equal(plainDraftOf(editor, 'hello'), null)
    assert.equal(counts.get(block), 2)
    assert.equal(counts.get(spans[0]), 2)
  } finally {
    if (previous === undefined) delete globalThis.window.getComputedStyle
    else globalThis.window.getComputedStyle = previous
  }
})

test('plainDraftOf reads line breaks and blocks as newlines', () => {
  const { plainDraftOf } = client.__testing
  const textNode = (value) => ({ nodeType: 3, nodeValue: value })
  const lineBreak = (managed) => ({
    nodeType: 1,
    tagName: 'BR',
    getAttribute: (name) => (managed && name === 'data-lexical-managed-linebreak' ? '' : null),
    childNodes: [],
  })
  const paragraph = (children) => ({ nodeType: 1, tagName: 'P', parentElement: null, childNodes: children, _display: 'block' })
  const editor = { childElementCount: 1, childNodes: [], textContent: '', querySelectorAll: () => [] }
  const first = paragraph([textNode('第一行'), lineBreak(false), textNode('第二行')])
  first.parentElement = editor
  editor.childNodes = [first]
  editor.querySelectorAll = () => [first]
  const previous = globalThis.window.getComputedStyle
  globalThis.window.getComputedStyle = (node) => ({
    display: node._display,
    getPropertyValue(name) {
      if (/^(padding|margin|border)-/.test(name)) return '0px'
      return '14px'
    },
  })
  try {
    assert.equal(plainDraftOf(editor, '第一行\n第二行'), '第一行\n第二行')
    assert.equal(plainDraftOf(editor, '第一行第二行'), null)

    first.childNodes = [textNode('第一行'), lineBreak(false), lineBreak(true)]
    assert.equal(plainDraftOf(editor, '第一行\n'), '第一行\n')

    first.childNodes = [textNode('第一行')]
    const second = paragraph([textNode('第二行')])
    second.parentElement = editor
    editor.childNodes = [first, second]
    editor.childElementCount = 2
    editor.querySelectorAll = () => [first, second]
    assert.equal(plainDraftOf(editor, '第一行\n第二行'), '第一行\n第二行')

    second._display = 'flex'
    assert.equal(plainDraftOf(editor, '第一行\n第二行'), null)
    second._display = 'block'
    second._margin = '8px'
    const original = globalThis.window.getComputedStyle
    globalThis.window.getComputedStyle = (node) => ({
      display: node._display,
      getPropertyValue(name) {
        if (name === 'margin-top') return node._margin ?? '0px'
        if (/^(padding|margin|border)-/.test(name)) return '0px'
        return '14px'
      },
    })
    assert.equal(plainDraftOf(editor, '第一行\n第二行'), null)
    globalThis.window.getComputedStyle = original
  } finally {
    if (previous === undefined) delete globalThis.window.getComputedStyle
    else globalThis.window.getComputedStyle = previous
  }
})

test('caretAtDraftEnd counts line breaks and block gaps', () => {
  const { caretAtDraftEnd } = client.__testing
  const textNode = (value) => ({ nodeType: 3, nodeValue: value })
  const lineBreak = () => ({ nodeType: 1, tagName: 'BR', getAttribute: () => null, childNodes: [] })
  const paragraph = (children) => ({ nodeType: 1, tagName: 'P', childNodes: children })
  const editor = { contains: () => true }
  const fragment = { childNodes: [paragraph([textNode('第一行'), lineBreak(), textNode('第二行')])] }
  const previous = globalThis.window.getSelection
  const range = {
    startContainer: editor,
    startOffset: 0,
    cloneRange: () => ({
      selectNodeContents() {},
      setEnd() {},
      cloneContents: () => fragment,
      toString: () => '第一行第二行',
    }),
  }
  globalThis.window.getSelection = () => ({ rangeCount: 1, isCollapsed: true, getRangeAt: () => range })
  try {
    assert.equal(caretAtDraftEnd(editor, '第一行\n第二行'), true)
    assert.equal(caretAtDraftEnd(editor, '第一行\n第二行继续'), false)
    fragment.childNodes = [paragraph([textNode('第一行')]), paragraph([textNode('第二行')])]
    assert.equal(caretAtDraftEnd(editor, '第一行\n第二行'), true)
  } finally {
    if (previous === undefined) delete globalThis.window.getSelection
    else globalThis.window.getSelection = previous
  }
})

function createFullHookRuntime({ anchorNode = null, replicaNode = { scrollHeight: 20 } } = {}) {
  const hooks = []
  let index = 0
  const depsChanged = (prev, next) => {
    if (prev === null || prev === undefined || next === undefined) return true
    if (prev.length !== next.length) return true
    return next.some((value, i) => !Object.is(value, prev[i]))
  }
  const react = {
    Fragment: Symbol('Fragment'),
    createElement(type, props, ...children) {
      const flat = children.flat(Infinity)
      if (props?.ref && typeof props.ref === 'object') {
        if (props['data-composer-prediction-anchor'] !== undefined) props.ref.current = anchorNode
        else if (props['data-composer-prediction'] !== undefined) props.ref.current = replicaNode
      }
      if (typeof type === 'function') return type({ ...props, children: flat })
      return { type, props, children: flat }
    },
    useState(initial) {
      const i = index++
      if (!(i in hooks)) hooks[i] = { kind: 'state', value: typeof initial === 'function' ? initial() : initial }
      return [hooks[i].value, (next) => {
        hooks[i].value = typeof next === 'function' ? next(hooks[i].value) : next
      }]
    },
    useReducer(reducer, initial) {
      const i = index++
      if (!(i in hooks)) hooks[i] = { kind: 'reducer', value: initial }
      return [hooks[i].value, (action) => {
        hooks[i].value = reducer(hooks[i].value, action)
      }]
    },
    useRef(initial) {
      const i = index++
      if (!(i in hooks)) hooks[i] = { kind: 'ref', current: initial }
      return hooks[i]
    },
    useMemo(fn) {
      index += 1
      return fn()
    },
    useCallback(fn) {
      index += 1
      return fn
    },
    useId() {
      index += 1
      return 'full-id-' + index
    },
    useSyncExternalStore(sub, get) {
      index += 1
      return get()
    },
    useEffect(fn, deps) {
      const i = index++
      if (!(i in hooks)) hooks[i] = { kind: 'effect', deps: null, cleanup: undefined, effect: fn, nextDeps: deps, pending: true }
      const slot = hooks[i]
      slot.effect = fn
      slot.nextDeps = deps
      if (depsChanged(slot.deps, deps)) slot.pending = true
    },
    useLayoutEffect(fn, deps) {
      react.useEffect(fn, deps)
    },
  }
  return {
    react,
    beginRender() {
      index = 0
    },
    flushEffects() {
      for (const slot of hooks) {
        if (slot?.kind !== 'effect' || !slot.pending) continue
        slot.pending = false
        if (typeof slot.cleanup === 'function') slot.cleanup()
        slot.cleanup = undefined
        slot.deps = slot.nextDeps ?? null
        const returned = slot.effect()
        slot.cleanup = typeof returned === 'function' ? returned : undefined
      }
    },
  }
}

function findAllNodes(root, predicate) {
  return collectNodes(root).filter(predicate)
}

function setupPredictionDom(t) {
  const editorRect = { left: 10, top: 10, width: 240, height: 24 }
  const cardRect = { left: 0, top: 0, width: 260, height: 44 }
  const fakeEditor = {
    childElementCount: 0,
    textContent: '',
    parentElement: null,
    lastElementChild: null,
    style: {},
    querySelectorAll: () => [],
    getBoundingClientRect: () => editorRect,
    addEventListener: () => {},
    removeEventListener: () => {},
    contains: () => false,
    focus: () => {},
  }
  const fakeCard = {
    parentElement: null,
    querySelector: () => fakeEditor,
    getBoundingClientRect: () => cardRect,
    addEventListener: () => {},
    removeEventListener: () => {},
    contains: () => false,
  }
  const fakeAnchor = {
    isConnected: true,
    parentElement: fakeCard,
    closest: (selector) => (selector === '[data-composer-card]' ? fakeCard : null),
  }
  const prevDocument = globalThis.document
  globalThis.document = {
    hidden: false,
    activeElement: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    createElement: () => ({ dataset: {}, remove() {} }),
    head: { append() {} },
  }
  const prevComputed = globalThis.window.getComputedStyle
  const prevSelection = globalThis.window.getSelection
  globalThis.window.getComputedStyle = () => ({
    display: 'block',
    position: 'static',
    overflowX: 'visible',
    overflowY: 'visible',
    getPropertyValue: () => '0px',
  })
  globalThis.window.getSelection = () => ({ rangeCount: 0 })
  t.after(() => {
    if (prevDocument === undefined) delete globalThis.document
    else globalThis.document = prevDocument
    if (prevComputed === undefined) delete globalThis.window.getComputedStyle
    else globalThis.window.getComputedStyle = prevComputed
    if (prevSelection === undefined) delete globalThis.window.getSelection
    else globalThis.window.getSelection = prevSelection
  })
  return { fakeAnchor, fakeEditor, fakeCard }
}

async function settleRenders(render, rounds = 4) {
  for (let i = 0; i < rounds; i += 1) {
    render()
    await settle()
  }
  render()
}

function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  })
}

test('config Switch edits predict.enabled in draft and saves through the footer Save button', async (t) => {
  const server = settingsPayload(resolveOptions({ predict: { enabled: true } }))
  const posts = []
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    if (url !== '/enhance-prompt/settings') throw new Error('unexpected fetch ' + url)
    if (init.method !== 'POST') return jsonResponse(server)
    const body = JSON.parse(init.body)
    posts.push(body)
    return jsonResponse({
      ...server,
      values: {
        ...server.values,
        predict: { ...server.values.predict, ...body.predict },
      },
    })
  })

  const runtime = createFullHookRuntime()
  const clientImpl = createClientInstance(runtime.react)
  const registrations = []
  clientImpl.apply(createCtx(registrations, []))
  const slot = registrations.find((entry) => entry.options?.name === 'plugins.bundle.config')
  const tFn = (key) => DICTIONARIES.zh[key] ?? key
  let tree
  const render = () => {
    runtime.beginRender()
    tree = slot.component({ t: tFn })
    runtime.flushEffects()
    return tree
  }
  await settleRenders(() => render())
  let switchNode = findAllNodes(tree, (node) => node.type === HostSwitch)[0]
  assert.ok(switchNode)
  assert.equal(switchNode.props.checked, true)

  switchNode.props.onChange(false)
  await settleRenders(() => render(), 2)
  assert.equal(posts.length, 0)
  switchNode = findAllNodes(tree, (node) => node.type === HostSwitch)[0]
  assert.equal(switchNode.props.checked, false)
  assert.equal(collectText(tree).includes('config.dirty'), true)

  const saveButton = findAllNodes(tree, (node) => node.type === HostButton && node.props.variant === 'primary')[0]
  assert.equal(saveButton.props.disabled, false)
  saveButton.props.onClick()
  await settleRenders(() => render())
  assert.equal(posts.length, 1)
  assert.equal(posts[0].predict.enabled, false)
  assert.equal(posts[0].predict.maxSuggestions, 1)
})

test('config fallback button edits predict.enabled when Switch is missing', async (t) => {
  const server = settingsPayload(resolveOptions({ predict: { enabled: true } }))
  const posts = []
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    if (url !== '/enhance-prompt/settings') throw new Error('unexpected fetch ' + url)
    if (init.method !== 'POST') return jsonResponse(server)
    const body = JSON.parse(init.body)
    posts.push(body)
    return jsonResponse({
      ...server,
      values: {
        ...server.values,
        predict: { ...server.values.predict, ...body.predict },
      },
    })
  })
  const runtime = createFullHookRuntime()
  const clientImpl = createClientInstance(runtime.react, 'throw')
  const registrations = []
  clientImpl.apply(createCtx(registrations, []))
  const slot = registrations.find((entry) => entry.options?.name === 'plugins.bundle.config')
  const tFn = (key) => DICTIONARIES.zh[key] ?? key
  let tree
  const render = () => {
    runtime.beginRender()
    tree = slot.component({ t: tFn })
    runtime.flushEffects()
    return tree
  }
  await settleRenders(() => render())
  const toggleOf = () => findAllNodes(tree, (node) => node.type === 'button' && node.props['aria-label'] === 'config.predict.enabled')[0]
  let toggle = toggleOf()
  assert.ok(toggle)
  assert.equal(toggle.props['aria-pressed'], true)
  assert.deepEqual(toggle.children, ['config.on'])
  toggle.props.onClick()
  await settleRenders(() => render(), 2)
  toggle = toggleOf()
  assert.equal(toggle.props['aria-pressed'], false)
  assert.deepEqual(toggle.children, ['config.off'])
  const saveButton = findAllNodes(tree, (node) => node.type === 'button' && node.props.variant === 'primary')[0]
  saveButton.props.onClick()
  await settleRenders(() => render())
  assert.equal(posts.length, 1)
  assert.equal(posts[0].predict.enabled, false)
})

test('config prefers cached modelDirectories and lazy-loads /models only when opened without cache', async (t) => {
  const cachedValue = {
    groups: [{
      id: 'cached-p',
      name: 'Cached Provider',
      models: [{ id: 'cm', name: 'Cached Model', reasoning: { efforts: [{ id: 'low' }, { id: 'xhigh' }] } }],
    }],
  }
  const sharedState = { status: 'ready', value: cachedValue, error: null }
  let readCalls = 0
  let subscriptions = 0
  const listeners = new Set()
  const modelDirectories = {
    catalogState: {
      getSnapshot: () => sharedState,
      subscribe(listener) {
        subscriptions++
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
    },
    readCatalog: async () => {
      readCalls += 1
      return sharedState
    },
  }
  assert.deepEqual(client.__testing.catalogFromModelCatalog(cachedValue), [
    { id: 'cached-p', name: 'Cached Provider', models: [{ id: 'cm', name: 'Cached Model', efforts: ['low', 'xhigh'] }] },
  ])
  assert.equal(client.__testing.cachedCatalogOf(modelDirectories)[0].id, 'cached-p')

  const modelsFetches = []
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url === '/enhance-prompt/settings') return jsonResponse(SERVER_DEFAULTS)
    if (url === '/enhance-prompt/models') {
      modelsFetches.push(url)
      return jsonResponse([{ id: 'lazy-p', name: 'Lazy P', models: [{ id: 'lm', name: 'Lazy M' }] }])
    }
    throw new Error('unexpected fetch ' + url)
  })

  const mountCard = (services) => {
    const runtime = createFullHookRuntime()
    const clientImpl = createClientInstance(runtime.react)
    const registrations = []
    clientImpl.apply(createCtx(registrations, [], services))
    const slot = registrations.find((entry) => entry.options?.name === 'plugins.bundle.config')
    let tree
    const render = () => {
      runtime.beginRender()
      tree = slot.component({ t: (key) => key })
      runtime.flushEffects()
      return tree
    }
    return { render, tree: () => tree }
  }

  const cachedCard = mountCard({
    get modelDirectories() { return new Proxy(modelDirectories, {}) },
  })
  await settleRenders(() => cachedCard.render(), 3)
  assert.equal(modelsFetches.length, 0)
  assert.equal(readCalls, 1)
  assert.equal(subscriptions, 1)
  assert.equal(listeners.size, 1)
  const predictMenu = (tree) => findAllNodes(tree, (node) =>
    node.type === HostMenu && node.props.anchor?.props?.id === 'dep-predict-model')[0]
  assert.ok(predictMenu(cachedCard.tree()).props.items.some((item) => item.id === routeKey('cached-p', 'cm')))

  sharedState.value = { groups: [{ id: 'updated', models: [{ id: 'new' }] }] }
  for (const listener of listeners) listener()
  const updatedMenu = predictMenu(cachedCard.render())
  assert.ok(updatedMenu.props.items.some((item) => item.id === routeKey('updated', 'new')))
  assert.equal(readCalls, 1)
  assert.equal(subscriptions, 1)

  const previousListeners = [...listeners]
  modelDirectories.catalogState = { ...modelDirectories.catalogState }
  await settleRenders(() => cachedCard.render(), 2)
  assert.equal(readCalls, 2)
  assert.equal(subscriptions, 2)
  assert.equal(listeners.size, 1)
  assert.ok(!listeners.has(previousListeners[0]))

  const lazyCard = mountCard({})
  await settleRenders(() => lazyCard.render(), 3)
  assert.equal(modelsFetches.length, 0)
  let menu = predictMenu(lazyCard.tree())
  assert.ok(menu)
  assert.equal(Boolean(menu.props.anchor.props.disabled), false)
  menu.props.anchor.props.onClick()
  await settleRenders(() => lazyCard.render(), 3)
  assert.equal(modelsFetches.length, 1)
  menu = predictMenu(lazyCard.tree())
  assert.ok(menu.props.items.some((item) => item.id === routeKey('lazy-p', 'lm')))
})

test('ComposerPrediction separates retry button from replica and retries into success', async (t) => {
  const dom = setupPredictionDom(t)
  const calls = []
  const retryResponse = { status: 'pending', turn: 3, items: [] }
  let pollState = { status: 'error', turn: 3, items: [], reason: 'provider down' }
  publishSettings(SERVER_DEFAULTS)
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    if (url === '/enhance-prompt/settings') return jsonResponse(SERVER_DEFAULTS)
    if (url !== '/enhance-prompt/prediction') throw new Error('unexpected fetch ' + url)
    const body = JSON.parse(init.body)
    calls.push(body)
    if (body.action === 'retry') return jsonResponse(retryResponse)
    return jsonResponse(pollState)
  })

  const runtime = createFullHookRuntime({ anchorNode: dom.fakeAnchor })
  const clientImpl = createClientInstance(runtime.react)
  const registrations = []
  clientImpl.apply(createCtx(registrations, []))
  const slot = registrations.find((entry) => entry.options?.id === 'enhance-prompt-prediction')
  const tFn = (key) => DICTIONARIES.zh[key] ?? key
  let tree
  const render = () => {
    runtime.beginRender()
    tree = slot.component({
      sessionId: 'session-a',
      useInput: (selector) => selector({ draft: '' }),
      useSession: (selector) => selector({ running: false, subagent: null }),
      inputActions: {},
      t: tFn,
    })
    runtime.flushEffects()
    return tree
  }
  await settleRenders(() => render(), 5)

  const errorBoxes = findAllNodes(tree, (node) => node?.props?.['data-composer-prediction'] === 'next' && node.props['data-state'] === 'error')
  assert.equal(errorBoxes.length, 1)
  assert.notEqual(errorBoxes[0].props['aria-hidden'], 'true')
  assert.equal(errorBoxes[0].props.style.pointerEvents, 'none')
  assert.match(client.__testing.PREDICTION_CSS, /\.dep-predict-retry\{[^}]*height:22px[^}]*pointer-events:auto/)
  const buttons = findAllNodes(errorBoxes[0], (node) => node.type === 'button' && node.props.className === 'dep-predict-retry')
  assert.equal(buttons.length, 1)
  assert.deepEqual(buttons[0].children, ['retry'])

  buttons[0].props.onClick({ preventDefault() {}, stopPropagation() {} })
  render()
  assert.equal(findAllNodes(tree, (node) => node?.props?.['data-state'] === 'error').length, 0)
  assert.ok(collectText(tree).includes('predicting'))
  pollState = { status: 'ready', turn: 3, items: ['重新执行测试'] }
  await settleRenders(() => render(), 4)
  assert.ok(collectText(tree).includes('重新执行测试'))
  assert.equal(findAllNodes(tree, (node) => node?.props?.['data-state'] === 'error').length, 0)
  const retryBodies = calls.filter((body) => body.action === 'retry')
  assert.equal(retryBodies.length, 1)
  assert.deepEqual(retryBodies[0], { sessionId: 'session-a', action: 'retry', turn: 3 })
})

test('ComposerPrediction backs off between pending polls', async (t) => {
  const dom = setupPredictionDom(t)
  publishSettings(SERVER_DEFAULTS)
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url === '/enhance-prompt/settings') return jsonResponse(SERVER_DEFAULTS)
    if (url !== '/enhance-prompt/prediction') throw new Error('unexpected fetch ' + url)
    return jsonResponse({ status: 'pending', turn: 7, items: [] })
  })
  const timers = []
  t.mock.method(globalThis, 'setTimeout', (callback, delay) => {
    timers.push({ callback, delay })
    return timers.length
  })
  const runtime = createFullHookRuntime({ anchorNode: dom.fakeAnchor })
  const clientImpl = createClientInstance(runtime.react)
  const registrations = []
  clientImpl.apply(createCtx(registrations, []))
  const slot = registrations.find((entry) => entry.options?.id === 'enhance-prompt-prediction')
  let tree
  const render = () => {
    runtime.beginRender()
    tree = slot.component({
      sessionId: 'session-a',
      useInput: (selector) => selector({ draft: '' }),
      useSession: (selector) => selector({ running: false, subagent: null }),
      inputActions: {},
      t: (key) => DICTIONARIES.zh[key] ?? key,
    })
    runtime.flushEffects()
    return tree
  }
  await settleRenders(() => render(), 4)
  for (const delay of [500, 1000, 2000, 4000, 8000, 8000]) {
    assert.equal(timers.length, 1)
    assert.equal(timers[0].delay, delay)
    const { callback } = timers.shift()
    callback()
    await settle()
  }
});

test('ComposerPrediction offers a configure-model entry only for model-unavailable errors', async (t) => {
  const dom = setupPredictionDom(t)
  publishSettings(SERVER_DEFAULTS)
  let pollState = { status: 'error', turn: 5, items: [], reason: 'model-unavailable' }
  const opened = []
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    if (url === '/enhance-prompt/settings') return jsonResponse(SERVER_DEFAULTS)
    if (url !== '/enhance-prompt/prediction') throw new Error('unexpected fetch ' + url)
    const body = JSON.parse(init.body)
    calls.push(body)
    return jsonResponse(pollState)
  })

  const runtime = createFullHookRuntime({ anchorNode: dom.fakeAnchor })
  const clientImpl = createClientInstance(runtime.react)
  const registrations = []
  clientImpl.apply(createCtx(registrations, [], { pluginNavigation: { openBundle: (name) => opened.push(name) } }))
  const slot = registrations.find((entry) => entry.options?.id === 'enhance-prompt-prediction')
  let tree
  const render = () => {
    runtime.beginRender()
    tree = slot.component({
      sessionId: 'session-a',
      useInput: (selector) => selector({ draft: '' }),
      useSession: (selector) => selector({ running: false, subagent: null }),
      inputActions: {},
      t: (key) => DICTIONARIES.zh[key] ?? key,
    })
    runtime.flushEffects()
    return tree
  }
  await settleRenders(() => render(), 5)

  let buttons = findAllNodes(tree, (node) => node.type === 'button' && node.props.className === 'dep-predict-retry')
  assert.deepEqual(buttons.map((button) => button.children[0]), ['configureModel', 'retry'])
  buttons[0].props.onClick({ preventDefault() {}, stopPropagation() {} })
  assert.deepEqual(opened, ['@lynn123411/dsh-enhance-prompt'])
  assert.equal(calls.filter((body) => body.action === 'retry').length, 0)

  pollState = { status: 'error', turn: 5, items: [], reason: 'provider down' }
  buttons[1].props.onClick({ preventDefault() {}, stopPropagation() {} })
  await settleRenders(() => render(), 5)
  buttons = findAllNodes(tree, (node) => node.type === 'button' && node.props.className === 'dep-predict-retry')
  assert.deepEqual(buttons.map((button) => button.children[0]), ['retry'])
});

test('ComposerPrediction hides the configure-model entry without pluginNavigation', async (t) => {
  const dom = setupPredictionDom(t)
  publishSettings(SERVER_DEFAULTS)
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url === '/enhance-prompt/settings') return jsonResponse(SERVER_DEFAULTS)
    if (url !== '/enhance-prompt/prediction') throw new Error('unexpected fetch ' + url)
    return jsonResponse({ status: 'error', turn: 6, items: [], reason: 'model-unavailable' })
  })
  const runtime = createFullHookRuntime({ anchorNode: dom.fakeAnchor })
  const clientImpl = createClientInstance(runtime.react)
  const registrations = []
  clientImpl.apply(createCtx(registrations, []))
  const slot = registrations.find((entry) => entry.options?.id === 'enhance-prompt-prediction')
  let tree
  const render = () => {
    runtime.beginRender()
    tree = slot.component({
      sessionId: 'session-a',
      useInput: (selector) => selector({ draft: '' }),
      useSession: (selector) => selector({ running: false, subagent: null }),
      inputActions: {},
      t: (key) => DICTIONARIES.zh[key] ?? key,
    })
    runtime.flushEffects()
    return tree
  }
  await settleRenders(() => render(), 5)
  const buttons = findAllNodes(tree, (node) => node.type === 'button' && node.props.className === 'dep-predict-retry')
  assert.deepEqual(buttons.map((button) => button.children[0]), ['retry'])
});

test('ComposerPrediction shows error and retry button again when manual retry fails', async (t) => {
  const dom = setupPredictionDom(t)
  let retryAttempts = 0
  let pollState = { status: 'error', turn: 4, items: [], reason: 'first failure' }
  publishSettings(SERVER_DEFAULTS)
  t.mock.method(globalThis, 'fetch', async (url, init = {}) => {
    if (url === '/enhance-prompt/settings') return jsonResponse(SERVER_DEFAULTS)
    if (url !== '/enhance-prompt/prediction') throw new Error('unexpected fetch ' + url)
    const body = JSON.parse(init.body)
    if (body.action === 'retry') {
      retryAttempts += 1
      pollState = { status: 'error', turn: 4, items: [], reason: 'retry failed' }
      return jsonResponse(pollState)
    }
    return jsonResponse(pollState)
  })

  const runtime = createFullHookRuntime({ anchorNode: dom.fakeAnchor })
  const clientImpl = createClientInstance(runtime.react)
  const registrations = []
  clientImpl.apply(createCtx(registrations, []))
  const slot = registrations.find((entry) => entry.options?.id === 'enhance-prompt-prediction')
  let tree
  const render = () => {
    runtime.beginRender()
    tree = slot.component({
      sessionId: 'session-a',
      useInput: (selector) => selector({ draft: '' }),
      useSession: (selector) => selector({ running: false, subagent: null }),
      inputActions: {},
      t: (key) => DICTIONARIES.zh[key] ?? key,
    })
    runtime.flushEffects()
    return tree
  }
  await settleRenders(() => render(), 5)
  const firstBtn = findAllNodes(tree, (node) => node.type === 'button' && node.props.className === 'dep-predict-retry')[0]
  assert.ok(firstBtn)

  firstBtn.props.onClick({ preventDefault() {}, stopPropagation() {} })
  await settleRenders(() => render(), 4)
  assert.equal(retryAttempts, 1)
  assert.equal(findAllNodes(tree, (node) => node?.props?.['data-composer-prediction'] === 'next' && node.props['data-state'] === 'error').length, 1)
  assert.equal(findAllNodes(tree, (node) => node.type === 'button' && node.props.className === 'dep-predict-retry').length, 1)
});

test('ComposerPrediction shrinks the reserved editor height and keeps it across scroll frames', async (t) => {
  const dom = setupPredictionDom(t)
  let paragraphHeight = 200
  const paragraph = { getBoundingClientRect: () => ({ height: paragraphHeight }) }
  const minHeightLog = []
  dom.fakeEditor.style = new Proxy({}, {
    set(target, property, value) {
      if (property === 'minHeight') minHeightLog.push(value)
      target[property] = value
      return true
    },
  })
  dom.fakeEditor.style.minHeight = ''
  const scrollHandlers = []
  dom.fakeCard.addEventListener = (type, handler) => {
    if (type === 'scroll') scrollHandlers.push(handler)
  }
  const visibilityHandlers = []
  globalThis.document.addEventListener = (type, handler) => {
    if (type === 'visibilitychange') visibilityHandlers.push(handler)
  }
  globalThis.document.removeEventListener = () => {}
  let pollState = { status: 'ready', turn: 1, items: ['很长的第一条预测候选'] }
  publishSettings(SERVER_DEFAULTS)
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url === '/enhance-prompt/settings') return jsonResponse(SERVER_DEFAULTS)
    if (url !== '/enhance-prompt/prediction') throw new Error('unexpected fetch ' + url)
    return jsonResponse(pollState)
  })

  const runtime = createFullHookRuntime({ anchorNode: dom.fakeAnchor, replicaNode: { firstElementChild: paragraph, scrollHeight: 20 } })
  const clientImpl = createClientInstance(runtime.react)
  const registrations = []
  clientImpl.apply(createCtx(registrations, []))
  const slot = registrations.find((entry) => entry.options?.id === 'enhance-prompt-prediction')
  const render = () => {
    runtime.beginRender()
    slot.component({
      sessionId: 'session-a',
      useInput: (selector) => selector({ draft: '' }),
      useSession: (selector) => selector({ running: false, subagent: null }),
      inputActions: {},
      t: (key) => DICTIONARIES.zh[key] ?? key,
    })
    runtime.flushEffects()
  }
  await settleRenders(() => render(), 5)
  assert.equal(dom.fakeEditor.style.minHeight, '200px')

  paragraphHeight = 80
  pollState = { status: 'ready', turn: 2, items: ['短预测'] }
  for (const handler of visibilityHandlers) handler()
  await settleRenders(() => render(), 5)
  assert.equal(dom.fakeEditor.style.minHeight, '80px')

  paragraphHeight = 18
  pollState = { status: 'ready', turn: 3, items: ['更短'] }
  for (const handler of visibilityHandlers) handler()
  await settleRenders(() => render(), 5)
  assert.equal(dom.fakeEditor.style.minHeight, '')

  paragraphHeight = 80
  pollState = { status: 'ready', turn: 4, items: ['短预测'] }
  for (const handler of visibilityHandlers) handler()
  await settleRenders(() => render(), 5)
  assert.equal(dom.fakeEditor.style.minHeight, '80px')
  const loggedBeforeScroll = minHeightLog.length

  dom.fakeEditor.getBoundingClientRect().top = -30
  for (const handler of scrollHandlers) handler()
  await settleRenders(() => render(), 4)
  assert.equal(dom.fakeEditor.style.minHeight, '80px')
  assert.equal(minHeightLog.slice(loggedBeforeScroll).includes(''), false)
});

test('ComposerPrediction rebuilds the mirror when the editor text settles after composition', async (t) => {
  const dom = setupPredictionDom(t)
  const editor = dom.fakeEditor
  const draft = '提交'
  editor.childElementCount = 1
  editor.textContent = draft + '\u200b'
  editor.querySelectorAll = () => []
  editor.contains = () => true
  globalThis.document.activeElement = editor
  globalThis.window.getSelection = () => ({
    rangeCount: 1,
    isCollapsed: true,
    getRangeAt: () => ({
      startContainer: editor,
      startOffset: draft.length,
      cloneRange: () => ({ selectNodeContents() {}, setEnd() {}, toString: () => draft }),
    }),
  })
  const observers = []
  const previousObserver = globalThis.MutationObserver
  globalThis.MutationObserver = class {
    constructor(callback) {
      this.callback = callback
      this.target = null
      observers.push(this)
    }
    observe(target) {
      this.target = target
    }
    disconnect() {
      this.disconnected = true
    }
  }
  t.after(() => {
    if (previousObserver === undefined) delete globalThis.MutationObserver
    else globalThis.MutationObserver = previousObserver
  })
  publishSettings(SERVER_DEFAULTS)
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url === '/enhance-prompt/settings') return jsonResponse(SERVER_DEFAULTS)
    if (url !== '/enhance-prompt/prediction') throw new Error('unexpected fetch ' + url)
    return jsonResponse({ status: 'ready', turn: 1, items: ['提交并推送'] })
  })
  const runtime = createFullHookRuntime({ anchorNode: dom.fakeAnchor, replicaNode: { firstElementChild: null, scrollHeight: 20 } })
  const clientImpl = createClientInstance(runtime.react)
  const registrations = []
  clientImpl.apply(createCtx(registrations, []))
  const slot = registrations.find((entry) => entry.options?.id === 'enhance-prompt-prediction')
  let tree
  const render = () => {
    runtime.beginRender()
    tree = slot.component({
      sessionId: 'session-a',
      useInput: (selector) => selector({ draft }),
      useSession: (selector) => selector({ running: false, subagent: null }),
      inputActions: {},
      t: (key) => DICTIONARIES.zh[key] ?? key,
    })
    runtime.flushEffects()
  }
  await settleRenders(() => render(), 5)
  assert.equal(observers.length, 1)
  assert.equal(observers[0].target, editor)
  assert.equal(findAllNodes(tree, (node) => node?.props?.['data-composer-prediction'] === 'next').length, 0)

  editor.textContent = draft
  observers[0].callback()
  await settleRenders(() => render(), 4)
  const overlays = findAllNodes(tree, (node) => node?.props?.['data-composer-prediction'] === 'next')
  assert.equal(overlays.length, 1)
  assert.equal(overlays[0].props['data-state'], 'ready')
  assert.ok(collectText(tree).includes('并推送'))
});

test('ComposerPrediction stays enabled with defaults until settings load', async (t) => {
  const dom = setupPredictionDom(t)
  publishSettings(null)
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url === '/enhance-prompt/settings') return jsonResponse(SERVER_DEFAULTS)
    if (url !== '/enhance-prompt/prediction') throw new Error('unexpected fetch ' + url)
    return jsonResponse({ status: 'ready', turn: 1, items: ['继续'] })
  })
  const runtime = createFullHookRuntime({ anchorNode: dom.fakeAnchor })
  const clientImpl = createClientInstance(runtime.react)
  const registrations = []
  clientImpl.apply(createCtx(registrations, []))
  const slot = registrations.find((entry) => entry.options?.id === 'enhance-prompt-prediction')
  let tree
  const render = () => {
    runtime.beginRender()
    tree = slot.component({
      sessionId: 'session-a',
      useInput: (selector) => selector({ draft: '' }),
      useSession: (selector) => selector({ running: false, subagent: null }),
      inputActions: {},
      t: (key) => DICTIONARIES.zh[key] ?? key,
    })
    runtime.flushEffects()
  }
  await settleRenders(() => render(), 5)
  const overlays = findAllNodes(tree, (node) => node?.props?.['data-composer-prediction'] === 'next')
  assert.equal(overlays.length, 1)
  assert.equal(overlays[0].props['data-state'], 'ready')
  publishSettings(SERVER_DEFAULTS)
})

test('fetchPredictionRetry sends action retry and maps non-OK responses to null', async (t) => {
  const bodies = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    bodies.push(JSON.parse(init.body))
    if (bodies.length === 1) return jsonResponse({ status: 'pending', turn: 5, items: [] })
    return jsonResponse({ reason: 'nope' }, 403)
  })
  const ok = await client.__testing.fetchPredictionRetry({ sessionId: 'session-a', turn: 5 })
  assert.deepEqual(ok, { status: 'pending', turn: 5, items: [] })
  assert.deepEqual(bodies[0], { sessionId: 'session-a', action: 'retry', turn: 5 })
  assert.equal(await client.__testing.fetchPredictionRetry({ sessionId: 'session-a', turn: 5 }), null)
});
