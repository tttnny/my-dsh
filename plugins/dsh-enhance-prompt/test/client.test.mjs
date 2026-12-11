import test from 'node:test'
import assert from 'node:assert/strict'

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
const client = definition.factory((name) => {
  if (name === 'react') return React
  throw new Error(`unexpected require: ${name}`)
})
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
  cleanLine,
  streamingCandidate,
  predictionSuffix,
  predictionSnapshot,
  applySnapshot,
  deriveView,
  NO_PREDICTION,
  HIDDEN_VIEW,
  REPLICA_PROPS,
  BLOCK_PROPS,
  cssName,
  PREDICTION_STATE_ENDPOINT,
  PREDICTION_POLL_LIMIT,
  parseSseText,
  consumeStream,
  publishSettings,
  readSettings,
} = client.__testing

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
})

function renderConfig(form) {
  const states = ['ready', payloadFromForm(form), form, [], validateForm(form).errors]
  const registrations = []
  definition.factory(() => ({
    ...React,
    Fragment: Symbol('Fragment'),
    useState: (initial) => [states.length ? states.shift() : initial, () => {}],
    createElement(type, props, ...children) {
      if (typeof type === 'function') return type({ ...props, children })
      return { type, props, children }
    },
  })).apply(createCtx(registrations, []))
  const slot = registrations.find((entry) => entry.options?.name === 'plugins.bundle.config')
  const nodes = []
  function visit(node) {
    if (Array.isArray(node)) return node.forEach(visit)
    if (!node?.type) return
    nodes.push(node)
    visit(node.children)
  }
  visit(slot.component({}))
  return nodes
}

test('only the incomplete model selection is reported as invalid', () => {
  const form = formFromSettings({ predict: { provider: 'mock' }, enhance: { provider: 'mock', model: 'valid' } })
  const nodes = renderConfig(form)
  const invalid = nodes.filter(({ props }) => String(props?.['aria-invalid']) === 'true')
  assert.equal(invalid.length, 1)
  const label = nodes.find(node => node.type === 'label' && node.props.htmlFor === invalid[0].props.id)
  assert.deepEqual(label.children, ['config.predict.model'])
})

test('configuration uses labelled groups, compact fields and independent advanced limits', () => {
  const form = formFromSettings(undefined)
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
})

test('dictionaries have the same keys in both languages', () => {
  assert.deepEqual(Object.keys(DICTIONARIES.en).sort(), Object.keys(DICTIONARIES.zh).sort())
  assert.equal(DICTIONARIES.zh.predicting, '正在预测中……')
  assert.equal(DICTIONARIES.en.predicting, 'Predicting…')
  assert.equal(DICTIONARIES.zh.predictError, '预测请求错误')
  assert.equal(DICTIONARIES.en.predictError, 'Prediction request failed')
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

test('enhancement previews and copies through the registered composer slot without writing the draft', async (t) => {
  const hooks = []
  let index = 0
  const nextHook = (value) => hooks[index++] ?? (hooks[index - 1] = { current: value })
  const createElement = (type, props, ...children) => ({ type, props, children })
  const hookReact = {
    ...React, createElement,
    useState(value) {
      const state = nextHook(value)
      return [state.current, (next) => { state.current = next }]
    },
    useRef: nextHook,
    useId: () => 'preview-id',
  }
  const requests = []
  t.mock.method(globalThis, 'fetch', (url) => url !== '/enhance-prompt/v1'
    ? Promise.reject(new Error('offline'))
    : new Promise((resolve) => requests.push((value) => resolve(new Response(JSON.stringify({ text: value }))))))
  const copied = []
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text) => copied.push(text) } })
  t.after(() => { delete navigator.clipboard })
  const registrations = []
  definition.factory(() => hookReact).apply(createCtx(registrations, []))
  const slot = registrations.find((entry) => entry.options?.id === 'enhance-prompt').component
  const input = { draft: '根据 @README.md 整理更新说明', draftRev: 2, phase: 'plain' }
  const render = () => {
    index = 0
    const element = slot({ sessionId: 'session-a', useDocumentPortal: () => ({ children }) => children, useInput: (selector) => selector(input), inputActions: {
      setDraft: () => assert.fail('enhancement attempted to replace the composer'),
    } })
    return element.type(element.props)
  }
  const renderPreview = () => {
    const [element] = render().children[2].children
    return element.type(element.props)
  }
  const settle = () => new Promise((resolve) => setImmediate(resolve))
  render().children[1].props.onClick()
  assert.equal(render().children[1].props.disabled, true)
  input.draftRev++
  render()
  requests.shift()('stale result')
  await settle()
  assert.equal(render().children[2], null)
  assert.deepEqual(render().children[0].children, ['error.draftChanged'])

  render().children[1].props.onClick()
  requests.shift()('增强结果正文')
  await settle()
  const preview = renderPreview()
  assert.equal(preview.type, 'section')
  assert.deepEqual(preview.children[1].children, ['增强结果正文'])
  await preview.children[2].children[1].props.onClick()
  assert.deepEqual(copied, ['增强结果正文'])
  assert.deepEqual(renderPreview().children[3].children, ['copiedResult'])
  render().props.onKeyDown({ key: 'Escape', nativeEvent: {}, preventDefault() {}, stopPropagation() {} })
  assert.equal(render().children[2], null)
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

test('enhancement SSE text parsing returns the final text or an error code', () => {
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
})

test('the enhancement SSE reader joins delta chunks and prefers the done text', async () => {
  const body = streamOf([
    'data: {"type":"delta","text":"你"}\n\n',
    'data: {"type":"delta","text":"好"}\n\ndata: {"type":"done","text":"你好！"}\n\n',
  ])
  const seen = []
  const result = await consumeEnhanceSse(body, new AbortController().signal, (text) => seen.push(text))
  assert.deepEqual(result, { text: '你好！' })
  assert.deepEqual(seen, ['你', '好'])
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

test('config forms round-trip settings and validate ranges', () => {
  const form = formFromSettings(undefined)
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
  assert.equal(validateForm(form).valid, true)
  assert.equal(sameSettings(payload, payloadFromForm(formFromSettings(payload))), true)

  const badCandidates = { ...form, predict: { ...form.predict, maxSuggestions: '9' } }
  assert.equal(validateForm(badCandidates).errors['predict.maxSuggestions'], true)
  assert.equal(validateForm(badCandidates).valid, false)

  const halfPair = { ...form, predict: { ...form.predict, provider: 'mock', model: '' } }
  assert.equal(validateForm(halfPair).errors['predict.provider'], true)
  assert.equal(validateForm(halfPair).errors['predict.model'], true)

  const badFlag = { ...form, predict: { ...form.predict, enabled: 'yes' } }
  assert.equal(validateForm(badFlag).errors['predict.enabled'], true)

  const badEffort = { ...form, enhance: { ...form.enhance, reasoningEffort: 'thinking' } }
  assert.equal(validateForm(badEffort).errors['enhance.reasoningEffort'], true)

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
  const value = payloadFromForm(formFromSettings(undefined))
  publishSettings(value)
  assert.deepEqual(readSettings(), value)
})

test('prediction helpers clean candidates and stream them', async () => {
  assert.equal(cleanLine('- "try this"'), 'try this')
  assert.equal(streamingCandidate('  \n  more\n'), 'more')
  assert.equal(predictionSuffix('hello world', ''), 'hello world')
  assert.equal(predictionSuffix('hello world', 'hello'), ' world')
  assert.equal(predictionSuffix('hello world', 'hello world'), '')
  assert.equal(predictionSuffix('hello world', 'goodbye'), '')
  assert.deepEqual(
    parseSseText('data: {"type":"done","items":["a"]}\n\n'),
    [{ type: 'done', items: ['a'] }],
  )
  const body = streamOf([
    'data: {"type":"delta","text":"a"}\n\n',
    'data: {"type":"done","items":["a"]}\n\n',
  ])
  const seen = []
  const terminal = await consumeStream(body, new AbortController().signal, (event) => seen.push(event))
  assert.equal(terminal, true)
  assert.deepEqual(seen.at(-1), { type: 'done', items: ['a'] })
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
