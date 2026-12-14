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

await import('../upstream/client.js')

const definition = modules[0]
function createClientInstance(react, primitives = { HoverCard: HoverCardStub }) {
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
  payloadFromForm,
  validateForm,
  sameSettings,
  saveErrorKey,
  routeKey,
  splitRouteKey,
  predictionSuffix,
  predictionSnapshot,
  predictionPollStep,
  applySnapshot,
  deriveView,
  NO_PREDICTION,
  HIDDEN_VIEW,
  REPLICA_PROPS,
  BLOCK_PROPS,
  cssName,
  PREDICTION_STATE_ENDPOINT,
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

function createCtx(registrations, injected) {
  const allowed = new Set(['effect', 'locale', 'slots'])
  const ctx = {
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

function renderConfig(form, server = SERVER_DEFAULTS) {
  const saved = { ...server, values: payloadFromForm(form) }
  const runtime = createHookRuntime(['ready', saved, form, [], validateForm(form, server).errors])
  const react = {
    ...runtime.react,
    createElement(type, props, ...children) {
      if (typeof type === 'function') return type({ ...props, children })
      return { type, props, children }
    },
  }
  const clientImpl = createClientInstance(react)
  const registrations = []
  clientImpl.apply(createCtx(registrations, []))
  const slot = registrations.find((entry) => entry.options?.name === 'plugins.bundle.config')
  runtime.beginRender()
  const root = slot.component({})
  const nodes = []
  function visit(node) {
    if (Array.isArray(node)) return node.forEach(visit)
    if (!node?.type) return
    nodes.push(node)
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
  const overlay = registrations.find((entry) => entry.type === 'slot' && entry.options.name === 'conversation.input.overlay')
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

test('configuration uses labelled groups, compact fields and independent advanced limits', () => {
  const form = formFromSettings(SERVER_DEFAULTS.values)
  const nodes = renderConfig(form)
  const byType = (type) => nodes.filter((node) => node.type === type)
  assert.deepEqual(byType('section').map(({ props }) => props['aria-labelledby']), byType('h3').map(({ props }) => props.id))
  assert.deepEqual(byType('h3').map(({ children }) => children[0]), ['config.predict.title', 'config.enhance.title'])
  assert.equal(nodes.some(({ children }) => children.includes('config.label')), false)
  assert.equal(byType('details').length, 2)
  assert.equal(byType('input').length, 6)
  assert.equal(byType('select').length, 4)
  for (const { props } of [...byType('input'), ...byType('select')]) {
    assert.ok(byType('label').some((label) => label.props.htmlFor === props.id))
  }
  assert.equal(byType('button').find(({ props }) => props.role === 'switch').props['aria-checked'], String(form.predict.enabled))
  assert.equal(byType('button').find(({ children }) => children.includes('config.save')).props.disabled, true)
  const effortNode = byType('select').find(({ props }) => props.id === 'dep-enhance-effort')
  const effortOptions = effortNode.children.flat(Infinity).filter((node) => node?.type === 'option').map((option) => option.props.value)
  assert.deepEqual(effortOptions, SERVER_DEFAULTS.efforts)
  assert.equal(effortOptions.includes('xhigh'), true)
  const timeout = byType('input').find(({ props }) => props.id === 'dep-enhance-timeout')
  assert.equal(timeout.props.min, SERVER_DEFAULTS.ranges.enhance.timeoutMs[0])
  assert.equal(timeout.props.max, SERVER_DEFAULTS.ranges.enhance.timeoutMs[1])
})

test('the config card renders the bounds and effort options supplied by the server', () => {
  const server = {
    ...SERVER_DEFAULTS,
    ranges: {
      enhance: { ...SERVER_DEFAULTS.ranges.enhance, timeoutMs: [1000, 5000] },
      predict: { ...SERVER_DEFAULTS.ranges.predict, maxSuggestions: [2, 3] },
    },
    efforts: ['', 'low', 'xhigh'],
  }
  const form = formFromSettings(SERVER_DEFAULTS.values)
  const nodes = renderConfig(form, server)
  const input = (id) => nodes.find((node) => node.type === 'input' && node.props.id === id)
  assert.equal(input('dep-enhance-timeout').props.min, 1000)
  assert.equal(input('dep-enhance-timeout').props.max, 5000)
  assert.equal(input('dep-predict-candidates').props.min, 2)
  assert.equal(input('dep-predict-candidates').props.max, 3)
  const effort = nodes.find((node) => node.type === 'select' && node.props.id === 'dep-predict-effort')
  assert.deepEqual(effort.children.flat(Infinity).filter((node) => node?.type === 'option').map((option) => option.props.value), ['', 'low', 'xhigh'])
  assert.equal(validateForm({ ...form, predict: { ...form.predict, maxSuggestions: '1' } }, server).errors['predict.maxSuggestions'], true)
  assert.equal(validateForm({ ...form, predict: { ...form.predict, maxSuggestions: '3' } }, server).errors['predict.maxSuggestions'], undefined)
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
  assert.equal(result.children[2].children[2].props.disabled, false)
  assert.equal(result.children[2].children[2].props['data-primary'], 'true')

  await preview.onCopy()
  tree = render()
  assert.deepEqual(copied, ['最终改写'])
  assert.equal(previewProps(tree).copyStatus, 'copiedResult')
  assert.equal(renderResult(tree).children[4].children[0], 'copiedResult')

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

test('draft replacement is disabled with an explanation when references or attachments exist', async (t) => {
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
    assert.equal(preview.replaceBlocked, true)
    const result = renderResult(tree)
    const replace = result.children[2].children[2]
    assert.equal(replace.children[0], 'replaceResult')
    assert.equal(replace.props.disabled, true)
    assert.equal(result.children[3].type, 'div')
    assert.deepEqual(result.children[3].children, ['replaceBlocked'])
    replace.props.onClick()
    assert.deepEqual(drafts, [])
    assert.notEqual(previewProps(render()), null)
    preview.onReplace()
    assert.deepEqual(drafts, [])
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

test('config forms round-trip settings and validate ranges with server metadata', () => {
  const form = formFromSettings(SERVER_DEFAULTS.values)
  assert.equal(form.enhance.timeoutMs, '20000')
  assert.equal(form.predict.enabled, true)
  assert.equal(Object.hasOwn(form.predict, 'delaySeconds'), false)
  assert.equal(Object.hasOwn(form.predict, 'nextEnabled'), false)
  assert.equal(Object.hasOwn(form.predict, 'maxMessages'), false)
  assert.equal(Object.hasOwn(form.predict, 'maxChars'), false)
  assert.equal(Object.hasOwn(form.predict, 'maxToolNotes'), false)
  const payload = payloadFromForm(form)
  assert.equal(payload.enhance.timeoutMs, 20000)
  assert.equal(payload.predict.enabled, true)
  assert.equal(validateForm(form, SERVER_DEFAULTS).valid, true)
  assert.equal(sameSettings(payload, payloadFromForm(formFromSettings(payload))), true)

  const badCandidates = { ...form, predict: { ...form.predict, maxSuggestions: '9' } }
  assert.equal(validateForm(badCandidates, SERVER_DEFAULTS).errors['predict.maxSuggestions'], true)
  assert.equal(validateForm(badCandidates, SERVER_DEFAULTS).valid, false)

  const halfPair = { ...form, predict: { ...form.predict, provider: 'mock', model: '' } }
  assert.equal(validateForm(halfPair, SERVER_DEFAULTS).errors['predict.provider'], true)
  assert.equal(validateForm(halfPair, SERVER_DEFAULTS).errors['predict.model'], true)

  const badFlag = { ...form, predict: { ...form.predict, enabled: 'yes' } }
  assert.equal(validateForm(badFlag, SERVER_DEFAULTS).errors['predict.enabled'], true)

  const badEffort = { ...form, enhance: { ...form.enhance, reasoningEffort: 'thinking' } }
  assert.equal(validateForm(badEffort, SERVER_DEFAULTS).errors['enhance.reasoningEffort'], true)

  const xhighEffort = { ...form, enhance: { ...form.enhance, reasoningEffort: 'xhigh' } }
  assert.equal(validateForm(xhighEffort, SERVER_DEFAULTS).valid, true)

  assert.equal(sameSettings(payload, { ...payload, predict: { ...payload.predict, maxSuggestions: 2 } }), false)
  assert.equal(saveErrorKey({ reason: 'invalid-model' }), 'config.error.invalidModel')
  assert.equal(saveErrorKey({ reason: 'models-unavailable' }), 'config.error.modelsUnavailable')
  assert.equal(saveErrorKey({ reason: 'settings-unavailable' }), 'config.error.settingsUnavailable')
  assert.equal(saveErrorKey({ reason: 'invalid-settings' }), 'config.invalid')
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
  const value = settingsWith(payloadFromForm(formFromSettings(SERVER_DEFAULTS.values)))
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

test('the view is derived from the snapshot, the draft, the caret, and Escape', () => {
  const ready = { status: 'ready', turn: 3, items: ['我刷新看下效果', '我刷新看下'], index: 0 }
  const base = {
    prediction: ready,
    dismissed: null,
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

  const dismissed = { turn: 3, draft: '我刷新' }
  assert.deepEqual(view('我刷新', { dismissed }), HIDDEN_VIEW)
  assert.equal(view('我刷新看', { dismissed }).suffix, '下效果')
  assert.equal(view('我刷新', { dismissed: { turn: 2, draft: '我刷新' } }).kind, 'suggestion')

  const idle = { focused: false }
  assert.deepEqual(view('', { ...idle, prediction: { status: 'pending', turn: 3, items: [], index: 0 } }), { kind: 'pending' })
  assert.deepEqual(view('', { ...idle, prediction: { status: 'error', turn: 3, items: [], index: 0 } }), { kind: 'error' })
  assert.deepEqual(view('我', { ...idle, prediction: { status: 'pending', turn: 3, items: [], index: 0 } }), HIDDEN_VIEW)
  assert.deepEqual(view('', { prediction: { status: 'error', turn: 3, items: [], index: 0 } }), HIDDEN_VIEW)
  assert.deepEqual(view('', { ...idle, prediction: { status: 'idle', turn: 3, items: [], index: 0 } }), HIDDEN_VIEW)
  assert.deepEqual(view('', { ...idle, prediction: { ...ready, items: [] } }), HIDDEN_VIEW)
  assert.deepEqual(view('', { ...idle, dismissed: { turn: 3, draft: '' }, prediction: { status: 'pending', turn: 3, items: [], index: 0 } }), HIDDEN_VIEW)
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
