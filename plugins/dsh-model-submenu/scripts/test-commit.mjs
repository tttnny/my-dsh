import assert from 'node:assert/strict'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { planModelCommit, sameModel } from '../src/client/selection.ts'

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

console.log(passed === total ? `\ncommit: PASS (${passed}/${total})` : `\ncommit: FAIL (${total - passed} of ${total})`)
process.exit(passed === total ? 0 : 1)
