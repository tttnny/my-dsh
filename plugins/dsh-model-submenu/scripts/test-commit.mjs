import assert from 'node:assert/strict'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { commitSelection, planModelCommit, sameModel } from '../src/client/selection.ts'
import { isEffortOffered, modelSelectable, rememberedEffortLabel, resolveEffortRestore } from '../src/client/model-policy.ts'

const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'))

let passed = 0
let total = 0
async function test(label, fn) {
  total += 1
  try {
    await fn()
    passed += 1
    console.log(`  ok   ${label}`)
  } catch (error) {
    console.error(`  FAIL ${label}: ${error.message}`)
    throw error
  }
}

const four = { efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }, { id: 'max', name: 'Max' }], defaultEffort: 'high' }
const three = { efforts: [{ id: 'low', name: 'Low' }, { id: 'medium', name: 'Medium' }, { id: 'xhigh', name: 'XHigh' }] }
const models = { 'magpie/a': four, 'magpie/b': three, 'magpie/c': undefined }
const reasoning = (provider, model) => models[`${provider}/${model}`]

function fakeStorage(seed = {}) {
  const rows = new Map(Object.entries(seed))
  return {
    getItem: (key) => rows.get(key) ?? null,
    setItem: (key, value) => { rows.set(key, value) },
  }
}

function translate(key, values) {
  return key === 'error.sessionInUse' ? '会话被占用' : `模型操作失败：${values?.message ?? ''}`
}

function commitOptions(overrides = {}) {
  return {
    live: { provider: 'magpie', model: 'a', reasoningEffort: 'high' },
    provider: 'magpie',
    model: 'b',
    reasoningOf: reasoning,
    isPending: () => false,
    active: () => true,
    select: async () => ({ ok: true }),
    close: () => {},
    reportFailure: () => {},
    t: translate,
    storage: fakeStorage(),
    ...overrides,
  }
}

await test('clicking the model already in use submits nothing', () => {
  assert.equal(planModelCommit(
    { provider: 'magpie', model: 'a', reasoningEffort: 'high' },
    'magpie', 'a', (provider, model) => models[`${provider}/${model}`],
  ), null)
})

await test('a model click restores what that model last used', () => {
  assert.deepEqual(planModelCommit(
    { provider: 'magpie', model: 'a', reasoningEffort: 'high' },
    'magpie', 'b', (provider, model) => models[`${provider}/${model}`], 'medium',
  ), { provider: 'magpie', model: 'b', reasoningEffort: 'medium' })
})

await test('a remembered level the target model does not advertise is dropped', () => {
  assert.deepEqual(planModelCommit(
    { provider: 'magpie', model: 'a', reasoningEffort: 'high' },
    'magpie', 'b', (provider, model) => models[`${provider}/${model}`], 'max',
  ), { provider: 'magpie', model: 'b' })
})

await test('a model with no reasoning takes no remembered level', () => {
  assert.deepEqual(planModelCommit(
    { provider: 'magpie', model: 'a', reasoningEffort: 'high' },
    'magpie', 'c', (provider, model) => models[`${provider}/${model}`], 'high',
  ), { provider: 'magpie', model: 'c' })
})

await test('modelSelectable matches official ordinary and continuable rules', () => {
  assert.equal(modelSelectable(undefined), true)
  assert.equal(modelSelectable({ mode: 'continuable' }), true)
  assert.equal(modelSelectable({ mode: 'one-shot' }), false)
  assert.equal(modelSelectable({ mode: 'unknown' }), false)
})

await test('deepseek non-default off is filtered and falls back to defaultEffort', () => {
  const deepseek = { efforts: [{ id: 'off', name: 'Off' }, { id: 'high', name: 'High' }], defaultEffort: 'high' }
  for (const provider of ['deepseek-official', 'deepseek-account']) {
    assert.equal(isEffortOffered(provider, deepseek, 'off'), false)
    assert.equal(isEffortOffered(provider, deepseek, 'high'), true)
    assert.equal(resolveEffortRestore(provider, deepseek, 'off'), 'high')
    assert.deepEqual(planModelCommit(null, provider, 'm', () => deepseek, 'off'), {
      provider, model: 'm', reasoningEffort: 'high',
    })
  }
  assert.equal(isEffortOffered('custom-gateway', deepseek, 'off'), true)
  assert.equal(resolveEffortRestore('custom-gateway', deepseek, 'off'), 'off')
  assert.equal(isEffortOffered('deepseek-official', { ...deepseek, defaultEffort: 'off' }, 'off'), true)
  assert.equal(resolveEffortRestore('deepseek-official', { ...deepseek, defaultEffort: 'off' }, 'off'), 'off')
  assert.equal(resolveEffortRestore('deepseek-official', deepseek, 'missing'), 'high')
  assert.equal(resolveEffortRestore('deepseek-official', { ...deepseek, defaultEffort: undefined }, 'off'), undefined)
})

await test('rememberedEffortLabel names only non-default restorable remembered levels', () => {
  const deepseek = { efforts: [{ id: 'off', name: 'Off' }, { id: 'high', name: 'High' }, { id: 'max', name: 'Max' }], defaultEffort: 'high' }
  assert.equal(rememberedEffortLabel('deepseek-official', deepseek, 'max'), 'Max')
  assert.equal(rememberedEffortLabel('deepseek-official', deepseek, 'high'), undefined)
  assert.equal(rememberedEffortLabel('deepseek-official', deepseek, 'off'), undefined)
  assert.equal(rememberedEffortLabel('deepseek-official', deepseek, 'missing'), undefined)
  assert.equal(rememberedEffortLabel('custom-gateway', deepseek, 'off'), 'Off')
  assert.equal(rememberedEffortLabel('deepseek-official', undefined, 'max'), undefined)
})

await test('a first selection with no live model still restores the remembered level', () => {
  assert.deepEqual(planModelCommit(null, 'magpie', 'b', (provider, model) => models[`${provider}/${model}`], 'medium'), {
    provider: 'magpie', model: 'b', reasoningEffort: 'medium',
  })
})

await test('the pending capture names the new selection only, never the empty one', () => {
  const pending = { provider: 'magpie', model: 'b', reasoningEffort: 'high' }
  assert.equal(sameModel(pending, 'magpie', 'b'), true)
  assert.equal(sameModel(pending, 'magpie', 'a'), false)
})

await test('commitSelection guards locked and pending directories before selecting', async () => {
  for (const overrides of [{ locked: true }, { isPending: () => true }]) {
    let selected = 0
    let closed = 0
    const outcome = await commitSelection(commitOptions({
      ...overrides,
      select: async () => { selected += 1; return { ok: true } },
      close: () => { closed += 1 },
    }))
    assert.equal(outcome, 'skipped')
    assert.equal(selected, 0)
    assert.equal(closed, 0)
  }
})

await test('commitSelection closes without selecting when the target is already live', async () => {
  let selected = 0
  let closed = 0
  const outcome = await commitSelection(commitOptions({
    model: 'a',
    select: async () => { selected += 1; return { ok: true } },
    close: () => { closed += 1 },
  }))
  assert.equal(outcome, 'closed')
  assert.equal(selected, 0)
  assert.equal(closed, 1)
})

await test('commitSelection plans with remembered effort, writes memory and recent, then closes', async () => {
  const storage = fakeStorage({
    'dsh-model-submenu.efforts': JSON.stringify([{ provider: 'magpie', model: 'b', effort: 'medium' }]),
    'dsh-model-submenu.recent': JSON.stringify([{ provider: 'magpie', model: 'c' }]),
  })
  const selected = []
  let closes = 0
  const outcome = await commitSelection(commitOptions({
    storage,
    select: async (selection) => { selected.push(selection); return { ok: true } },
    close: () => { closes += 1 },
  }))
  assert.equal(outcome, 'switched')
  assert.deepEqual(selected, [{ provider: 'magpie', model: 'b', reasoningEffort: 'medium' }])
  assert.equal(closes, 1)
  assert.deepEqual(JSON.parse(storage.getItem('dsh-model-submenu.efforts')), [
    { provider: 'magpie', model: 'b', effort: 'medium' },
  ])
  assert.deepEqual(JSON.parse(storage.getItem('dsh-model-submenu.recent')), [
    { provider: 'magpie', model: 'b' },
    { provider: 'magpie', model: 'c' },
  ])
})

await test('commitSelection remembers a cleared/default effort and writes nothing for an inactive success', async () => {
  const storage = fakeStorage({
    'dsh-model-submenu.efforts': JSON.stringify([{ provider: 'magpie', model: 'c', effort: 'max' }]),
  })
  let closes = 0
  const outcome = await commitSelection(commitOptions({
    storage,
    model: 'c',
    active: () => false,
    close: () => { closes += 1 },
  }))
  assert.equal(outcome, 'switched')
  assert.equal(closes, 0)
  assert.deepEqual(JSON.parse(storage.getItem('dsh-model-submenu.efforts')), [])
  assert.deepEqual(JSON.parse(storage.getItem('dsh-model-submenu.recent')), [
    { provider: 'magpie', model: 'c' },
  ])
})

await test('commitSelection maps writer-held and generic failures without mutating memory', async () => {
  for (const [error, message] of [
    [{ code: 'session/writer-held', message: 'held' }, '会话被占用'],
    [{ code: 'session/closed', message: 'gone' }, '模型操作失败：session/closed: gone'],
  ]) {
    const storage = fakeStorage()
    const failures = []
    let closes = 0
    const outcome = await commitSelection(commitOptions({
      storage,
      select: async () => ({ ok: false, error }),
      close: () => { closes += 1 },
      reportFailure: (text) => { failures.push(text) },
    }))
    assert.equal(outcome, 'failed')
    assert.deepEqual(failures, [message])
    assert.equal(closes, 0)
    assert.equal(storage.getItem('dsh-model-submenu.efforts'), null)
    assert.equal(storage.getItem('dsh-model-submenu.recent'), null)
  }
})

await test('commitSelection ignores failures after the picker closed and unavailable selections', async () => {
  const failures = []
  let closes = 0
  const failed = await commitSelection(commitOptions({
    active: () => false,
    select: async () => ({ ok: false, error: { code: 'session/writer-held', message: 'held' } }),
    close: () => { closes += 1 },
    reportFailure: (text) => { failures.push(text) },
  }))
  assert.equal(failed, 'failed')
  assert.deepEqual(failures, [])
  assert.equal(closes, 0)
  const unavailable = await commitSelection(commitOptions({
    select: async () => undefined,
    close: () => { closes += 1 },
  }))
  assert.equal(unavailable, 'unavailable')
  assert.equal(closes, 0)
})

console.log(passed === total ? `\ncommit: PASS (${passed}/${total})` : `\ncommit: FAIL (${total - passed} of ${total})`)
process.exit(passed === total ? 0 : 1)
