import assert from 'node:assert/strict'

import { readRows, storageOf, writeRows } from '../src/client/safe-storage.ts'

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
  const rows = new Map(seed === undefined ? [] : Object.entries(seed))
  return {
    getItem: (key) => rows.get(key) ?? null,
    setItem: (key, value) => { rows.set(key, value) },
    read: (key) => rows.get(key),
  }
}

const isPair = (value) => typeof value === 'object' && value !== null
  && typeof value.provider === 'string' && typeof value.model === 'string'

await test('readRows returns an empty list for a missing, malformed or non-array value', () => {
  assert.deepEqual(readRows(fakeStorage(), 'k', isPair), [])
  assert.deepEqual(readRows(fakeStorage({ k: 'not json' }), 'k', isPair), [])
  assert.deepEqual(readRows(fakeStorage({ k: 'null' }), 'k', isPair), [])
  assert.deepEqual(readRows(fakeStorage({ k: '{"not":"a list"}' }), 'k', isPair), [])
  assert.deepEqual(readRows(undefined, 'k', isPair), [])
})

await test('readRows keeps only rows the predicate accepts', () => {
  const storage = fakeStorage({ k: JSON.stringify([
    { provider: 'a', model: '1' },
    { provider: 'a' },
    null,
    7,
    { provider: 'b', model: '2' },
  ]) })
  assert.deepEqual(readRows(storage, 'k', isPair), [
    { provider: 'a', model: '1' }, { provider: 'b', model: '2' },
  ])
})

await test('a storage whose getItem throws reads as empty instead of failing', () => {
  const hostile = { getItem: () => { throw new Error('blocked') }, setItem: () => {} }
  assert.deepEqual(readRows(hostile, 'k', isPair), [])
})

await test('writeRows persists json and swallows storage write failures', () => {
  const storage = fakeStorage()
  writeRows(storage, 'k', [{ provider: 'a', model: '1' }])
  assert.equal(storage.read('k'), JSON.stringify([{ provider: 'a', model: '1' }]))
  assert.doesNotThrow(() => writeRows({ getItem: () => null, setItem: () => { throw new Error('blocked') } }, 'k', []))
  assert.doesNotThrow(() => writeRows(undefined, 'k', []))
})

await test('storageOf reads the ambient localStorage and survives an accessor that throws', () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  try {
    const value = fakeStorage()
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: () => value })
    assert.equal(storageOf(), value)
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: () => { throw new Error('blocked') } })
    assert.equal(storageOf(), undefined)
  } finally {
    if (descriptor === undefined) delete globalThis.localStorage
    else Object.defineProperty(globalThis, 'localStorage', descriptor)
  }
})

console.log(passed === total ? `\nsafe-storage: PASS (${passed}/${total})` : `\nsafe-storage: FAIL (${total - passed} of ${total})`)
process.exit(passed === total ? 0 : 1)
