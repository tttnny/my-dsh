import assert from 'node:assert/strict'

import {
  RECENT_KEY,
  RECENT_LIMIT,
  readRecent,
  rememberRecent,
} from '../src/client/recent.ts'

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

function fakeStorage(seed) {
  const rows = new Map(seed === undefined ? [] : [[RECENT_KEY, seed]])
  return {
    getItem: (key) => rows.get(key) ?? null,
    setItem: (key, value) => { rows.set(key, value) },
  }
}

await test('the recent list lives under one browser-wide key and caps at five', () => {
  assert.equal(RECENT_KEY, 'dsh-model-submenu.recent')
  assert.equal(RECENT_LIMIT, 5)
})

await test('an absent or malformed value reads as empty', () => {
  assert.deepEqual(readRecent(fakeStorage()), [])
  assert.deepEqual(readRecent(fakeStorage('not json')), [])
  assert.deepEqual(readRecent(fakeStorage('{"not":"a list"}')), [])
  assert.deepEqual(readRecent(fakeStorage('null')), [])
})

await test('a successful switch moves the model to the front', () => {
  const storage = fakeStorage()
  rememberRecent(storage, 'magpie', 'a')
  rememberRecent(storage, 'a6api', 'kimi')
  assert.deepEqual(readRecent(storage), [
    { provider: 'a6api', model: 'kimi' },
    { provider: 'magpie', model: 'a' },
  ])
  rememberRecent(storage, 'magpie', 'a')
  assert.deepEqual(readRecent(storage), [
    { provider: 'magpie', model: 'a' },
    { provider: 'a6api', model: 'kimi' },
  ])
})

await test('only the five latest models are kept', () => {
  const storage = fakeStorage()
  for (const model of ['a', 'b', 'c', 'd', 'e', 'f']) rememberRecent(storage, 'magpie', model)
  assert.deepEqual(readRecent(storage).map((row) => row.model), ['f', 'e', 'd', 'c', 'b'])
})

await test('bad rows are dropped, duplicates collapse, and the rest read in order', () => {
  const storage = fakeStorage(JSON.stringify([
    { provider: 'magpie', model: 'a' },
    { provider: 'magpie', model: 'a' },
    { provider: 'magpie' },
    { model: 'b' },
    { provider: 7, model: 'c' },
    null,
    { provider: 'a6api', model: 'kimi' },
  ]))
  assert.deepEqual(readRecent(storage), [
    { provider: 'magpie', model: 'a' },
    { provider: 'a6api', model: 'kimi' },
  ])
})

await test('a storage that throws reads as empty and writes nowhere', () => {
  const hostile = {
    getItem: () => { throw new Error('blocked') },
    setItem: () => { throw new Error('blocked') },
  }
  assert.deepEqual(readRecent(hostile), [])
  assert.deepEqual(rememberRecent(hostile, 'magpie', 'a'), [{ provider: 'magpie', model: 'a' }])
  assert.deepEqual(readRecent(undefined), [])
  assert.deepEqual(rememberRecent(undefined, 'magpie', 'a'), [{ provider: 'magpie', model: 'a' }])
})

console.log(passed === total ? `\nrecent: PASS (${passed}/${total})` : `\nrecent: FAIL (${total - passed} of ${total})`)
process.exit(passed === total ? 0 : 1)
