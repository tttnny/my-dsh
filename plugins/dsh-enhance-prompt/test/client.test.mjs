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
  nextGhost,
  NO_GHOST,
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
      register(options) {
        registrations.push({ type: 'slot', options })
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

test('dictionaries have the same keys in both languages', () => {
  assert.deepEqual(Object.keys(DICTIONARIES.en).sort(), Object.keys(DICTIONARIES.zh).sort())
  assert.equal(DICTIONARIES.zh.predicting, '正在预测中……')
  assert.equal(DICTIONARIES.en.predicting, 'Predicting…')
  assert.equal(DICTIONARIES.zh.predictError, '预测请求错误')
  assert.equal(DICTIONARIES.en.predictError, 'Prediction request failed')
  assert.match(client.__testing.PREDICTION_CSS, /\[data-composer-input\]:focus/)
})

test('the client test stand-in rejects undeclared services', () => {
  const ctx = createCtx([], [])
  assert.throws(() => ctx.configForms, /undeclared service read/)
})

test('button state follows draft, phase, request, and revert state', () => {
  assert.deepEqual(
    buttonState({ busy: false, phase: 'plain', draft: '', revert: null }),
    { mode: 'empty', disabled: true, label: 'tooShort' },
  )
  assert.deepEqual(
    buttonState({ busy: false, phase: 'plain', draft: '   ', revert: null }),
    { mode: 'empty', disabled: true, label: 'tooShort' },
  )
  assert.deepEqual(
    buttonState({ busy: false, phase: 'plain', draft: 'hello', revert: null }),
    { mode: 'idle', disabled: false, label: 'label' },
  )
  assert.deepEqual(
    buttonState({ busy: true, phase: 'plain', draft: 'hello', revert: null }),
    { mode: 'busy', disabled: true, label: 'enhancing' },
  )
  assert.deepEqual(
    buttonState({ busy: false, phase: 'sending', draft: 'hello', revert: null }),
    { mode: 'blocked', disabled: true, label: 'blocked' },
  )
  const revert = { original: 'old', enhanced: 'new' }
  assert.deepEqual(
    buttonState({ busy: false, phase: 'plain', draft: 'new', revert }),
    { mode: 'restore', disabled: false, label: 'revert' },
  )
  assert.deepEqual(
    buttonState({ busy: false, phase: 'plain', draft: 'edited', revert }),
    { mode: 'idle', disabled: false, label: 'label' },
  )
  assert.deepEqual(
    buttonState({ busy: false, phase: 'plain', draft: 'x'.repeat(20_001), revert: null }),
    { mode: 'long', disabled: true, label: 'tooLong' },
  )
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

test('ghost state follows prediction snapshots and keeps the selected candidate', () => {
  const pending = nextGhost(NO_GHOST, { status: 'pending', turn: 1, items: [] })
  assert.equal(pending.active, true)
  assert.equal(pending.error, false)
  const ready = nextGhost(pending, { status: 'ready', turn: 1, items: ['a', 'b'] })
  assert.deepEqual(ready, { items: ['a', 'b'], index: 0, active: false, error: false, turn: 1 })
  const cycled = nextGhost({ ...ready, index: 1 }, { status: 'ready', turn: 1, items: ['a', 'b'] })
  assert.equal(cycled.index, 1)
  const changed = nextGhost(cycled, { status: 'ready', turn: 2, items: ['c'] })
  assert.equal(changed.index, 0)
  const failed = nextGhost(ready, { status: 'error', turn: 2, items: [] })
  assert.equal(failed.error, true)
  assert.equal(failed.active, false)
  assert.equal(nextGhost(failed, { status: 'idle', turn: 3, items: [] }), NO_GHOST)
})
