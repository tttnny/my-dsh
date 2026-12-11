import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'

import { __testing } from '../upstream/index.js'

const {
  SYSTEM_TEMPLATE,
  USER_TEMPLATE,
  buildUserPrompt,
  finalizeText,
  resolveOptions,
  resolveRoute,
  classifyFailure,
  selectEffort,
  selectPredictEffort,
  publicSettings,
} = __testing

const SYSTEM_HASH = 'ae9cfb7166f54e6058aedd866bd5c448fede35712ecfebdd535d68d95a268ae9'
const USER_HASH = 'd8da3f95bf16d470d3423d15c681047b5a409e2f28e9e94693422356060fd632'

async function hash(path) {
  return createHash('sha256').update(await readFile(path)).digest('hex')
}

test('prompt templates match expected hashes and constraints', async () => {
  assert.equal(await hash(new URL('../templates/enhance-prompt-system.txt', import.meta.url)), SYSTEM_HASH)
  assert.equal(await hash(new URL('../templates/enhance-prompt-user.txt', import.meta.url)), USER_HASH)
  assert.equal(Buffer.byteLength(SYSTEM_TEMPLATE), 6258)
  assert.equal(Buffer.byteLength(USER_TEMPLATE), 1248)
  assert.equal(USER_TEMPLATE.split('{input}').length - 1, 1)
  assert.match(SYSTEM_TEMPLATE, /Match structure to complexity/)
  assert.match(SYSTEM_TEMPLATE, /Preserve command and path\/reference tokens character-for-character/)
  assert.match(SYSTEM_TEMPLATE, /NEVER shorten, abbreviate, or strip parent directory prefixes/)
})

test('user prompt replaces the placeholder without a template engine', () => {
  const prompt = buildUserPrompt('我想优化一下ui')
  assert.match(prompt, /^You are a language consistency assistant\./)
  assert.match(prompt, /USER INPUT: 我想优化一下ui/)
  assert.equal(prompt.includes('{input}'), false)
  const literal = buildUserPrompt('use {input} literally')
  assert.match(literal, /USER INPUT: use \{input\} literally/)
})

test('finalize trims and strips one wrapping quote from either side', () => {
  assert.equal(finalizeText('  "请帮我优化 UI。"  '), '请帮我优化 UI。')
  assert.equal(finalizeText("'hello'"), 'hello')
  assert.equal(finalizeText('“中文引号”'), '中文引号')
  assert.equal(finalizeText('""double""'), '"double"')
  assert.equal(finalizeText('```text\nno fences stripped\n```'), '```text\nno fences stripped\n```')
  assert.equal(finalizeText('   '), '')
})

test('resolveOptions defaults, clamps, and ignores half a model pair', () => {
  const defaults = resolveOptions(undefined)
  assert.deepEqual(defaults, {
    enhance: {
      provider: '',
      model: '',
      timeoutMs: 20000,
      maxOutputTokens: 1000,
      minTextLength: 1,
      reasoningEffort: 'off',
    },
    predict: {
      enabled: true,
      provider: '',
      model: '',
      maxOutputTokens: 220,
      timeoutMs: 20000,
      maxSuggestions: 3,
      reasoningEffort: '',
    },
  })
  const configured = resolveOptions({
    enhance: { provider: 'p', model: 'm', timeoutMs: 1000, maxOutputTokens: 200, minTextLength: 3, reasoningEffort: 'low' },
    predict: {
      enabled: false,
      provider: 'pp',
      model: 'mm',
      maxOutputTokens: 100,
      timeoutMs: 5000,
      maxSuggestions: 2,
      reasoningEffort: 'high',
    },
  })
  assert.deepEqual(configured.enhance, {
    provider: 'p', model: 'm', timeoutMs: 1000, maxOutputTokens: 200, minTextLength: 3, reasoningEffort: 'low',
  })
  assert.deepEqual(configured.predict, {
    enabled: false,
    provider: 'pp',
    model: 'mm',
    maxOutputTokens: 100,
    timeoutMs: 5000,
    maxSuggestions: 2,
    reasoningEffort: 'high',
  })
  assert.equal(resolveOptions({ enhance: { provider: 'p' } }).enhance.model, '')
  assert.equal(resolveOptions({ enhance: { model: 'm' } }).enhance.provider, '')
  assert.equal(resolveOptions({ enhance: { timeoutMs: 1 } }).enhance.timeoutMs, 20000)
  assert.equal(resolveOptions({ enhance: { maxOutputTokens: 9999 } }).enhance.maxOutputTokens, 1000)
  assert.equal(resolveOptions({ enhance: { minTextLength: 0 } }).enhance.minTextLength, 1)
  assert.equal(resolveOptions({ enhance: { reasoningEffort: 'thinking' } }).enhance.reasoningEffort, 'off')
  assert.equal(resolveOptions({ enhance: { reasoningEffort: '' } }).enhance.reasoningEffort, '')
  assert.equal(Object.hasOwn(resolveOptions({ predict: { maxChars: 1 } }).predict, 'maxChars'), false)
  assert.equal(resolveOptions({ predict: { nextEnabled: false } }).predict.enabled, false)
  assert.equal(resolveOptions({ predict: { enabled: false, nextEnabled: true } }).predict.enabled, false)
  assert.equal(resolveOptions({ predict: { reasoningEffort: 'thinking' } }).predict.reasoningEffort, '')
  assert.equal(resolveOptions({ provider: 'legacy-p', model: 'legacy-m' }).enhance.provider, 'legacy-p')
  assert.deepEqual(
    publicSettings(resolveOptions({ enhance: { provider: 'p', model: 'm' } })).enhance.provider,
    'p',
  )
})

test('selectEffort prefers the request and falls back to the lowest supported level', () => {
  const model = { reasoning: { efforts: [{ id: 'off' }, { id: 'low' }, { id: 'high' }] } }
  assert.equal(selectEffort(model, 'off'), 'off')
  assert.equal(selectEffort(model, 'high'), 'high')
  assert.equal(selectEffort(model, 'max'), 'off')
  assert.equal(selectEffort({ reasoning: { efforts: [{ id: 'low' }, { id: 'high' }] } }, 'off'), 'low')
  assert.equal(selectEffort({}, 'off'), undefined)
  assert.equal(selectEffort(model, ''), undefined)
})

test('prediction effort falls back to the lowest supported level', () => {
  const model = { reasoning: { efforts: [{ id: 'off' }, { id: 'low' }, { id: 'high' }] } }
  assert.equal(selectPredictEffort(model, 'high'), 'high')
  assert.equal(selectPredictEffort(model, '', 'high'), 'high')
  assert.equal(selectPredictEffort(model, 'max'), 'off')
  assert.equal(selectPredictEffort(model, ''), undefined)
  assert.equal(selectPredictEffort({ reasoning: { efforts: [{ id: 'low' }, { id: 'high' }] } }, 'off'), 'low')
  assert.equal(selectPredictEffort({}, 'off'), undefined)
})

test('classifyFailure maps provider and transport failures to UI codes', () => {
  assert.equal(classifyFailure({ status: 429, code: 'RATE_LIMIT', message: 'too many requests' }), 'rate-limit')
  assert.equal(classifyFailure({ status: 401, code: 'UNAUTHORIZED', message: 'bad key' }), 'unauthorized')
  assert.equal(classifyFailure({ code: 'ECONNREFUSED', message: 'fetch failed' }), 'network')
  assert.equal(classifyFailure({ code: 'TIMEOUT', message: 'timed out' }), 'timeout')
  assert.equal(classifyFailure({ code: 'CONTEXT_LENGTH', message: 'maximum context length exceeded' }), 'too-long')
  assert.equal(classifyFailure({ status: 503, message: 'service unavailable' }), 'server')
  assert.equal(classifyFailure({ code: 'WHATEVER', message: 'odd' }), 'default')
})

test('resolveRoute prefers the configured pair, then the Session, then the default', () => {
  const session = { requestHeader: () => ({ config: { provider: 'session-p', model: 'session-m' } }) }
  const ctx = {
    sessions: { get: () => session },
    get: () => ({ currentSelection: () => ({ provider: 'default-p', model: 'default-m' }) }),
  }
  assert.deepEqual(
    resolveRoute(ctx, 's1', { provider: 'config-p', model: 'config-m' }),
    { provider: 'config-p', model: 'config-m' },
  )
  assert.deepEqual(
    resolveRoute(ctx, 's1', { provider: '', model: '' }),
    { provider: 'session-p', model: 'session-m' },
  )
  assert.deepEqual(
    resolveRoute({ sessions: { get: () => undefined }, get: ctx.get }, 's1', { provider: '', model: '' }),
    { provider: 'default-p', model: 'default-m' },
  )
  assert.equal(
    resolveRoute({ sessions: { get: () => undefined }, get: () => undefined }, 's1', { provider: '', model: '' }),
    undefined,
  )
})
