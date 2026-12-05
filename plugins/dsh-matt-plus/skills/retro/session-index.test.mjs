import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { indexLog } from './session-index.mjs'

const root = 'session-00000000-0000-4000-8000-000000000001'
const child = '00000000-0000-4000-8000-000000000002'
const unrelated = '00000000-0000-4000-8000-000000000003'
const canary = 'synthetic-secret-that-must-never-leave-the-log'
const text = value => ({ type: 'text', text: value })
const record = (type, data, seq) => ({ type, data, seq, time: 1 })

test('indexes only stable evidence and skips fork-inherited events', () => {
  const events = [
    record('user/message', { source: { kind: 'user' }, content: [text(canary)] }, 0),
    record('user/message', { source: { kind: 'agent-message', senderSessionId: root }, content: [text(canary)] }, 1),
    record('user/message', { source: { kind: 'agent-message', senderSessionId: unrelated }, content: [text(canary)] }, 2),
    record('user/message', { source: { kind: 'user' }, content: [text(canary)] }, 3),
    record('tool/ptc-dispatch', { name: canary, isError: true, arguments: { token: canary } }, 4),
    record('tool/ptc-dispatch', { name: 'bash', content: [text('[exit code: 3]' + String.fromCharCode(10) + canary)] }, 5),
    record('tool/ptc-dispatch', { name: 'bash', content: [text(canary + String.fromCharCode(10) + '[exit code: 2]')] }, 6),
    record('job/settled', { status: 'completed', kind: 'bash', detail: 'exit code: 9; ' + canary }, 7),
    record('job/settled', { status: 'completed', kind: 'other', detail: 'exit code: 9; ' + canary }, 8),
    record('assistant/message', { turn: 1, message: { content: [text(canary)] } }, 9),
    record('turn/end', { turn: 1, reason: { kind: 'completed' } }, 10),
    record('assistant/message', { turn: 2, message: { content: [text(canary), { type: 'tool-call' }] } }, 11),
    record('turn/end', { turn: 2, reason: { kind: 'aborted' } }, 12),
  ]
  const indexed = indexLog({ header: { id: child }, inheritedEventCount: 1, events }, root, new Set([root, child]))
  assert.deepEqual(indexed.evidence, [
    { seq: 1, kind: 'parent-message', senderSessionId: root },
    { seq: 3, kind: 'initial-user-message' },
    { seq: 4, kind: 'tool-error', tool: 'other' },
    { seq: 6, kind: 'nonzero-exit', tool: 'bash', exitCode: 2 },
    { seq: 7, kind: 'job-nonzero-exit', exitCode: 9 },
    { seq: 9, kind: 'final-report', endSeq: 10 },
  ])
  assert.equal(JSON.stringify(indexed).includes(canary), false)
})

test('opens only the requested lineage and checks persisted parent identity', { skip: !process.env.DSH_INSTALL_DIR }, async t => {
  const temp = resolve('tmp/evolution/retro-index')
  await mkdir(temp, { recursive: true })
  const logs = await mkdtemp(join(temp, 'fixture-'))
  t.after(() => rm(logs, { recursive: true }))
  const workspace = '/retro-fixture'
  const project = join(logs, '--retro-fixture--')
  async function save(id, parentSession, events) {
    const dir = join(project, id)
    await mkdir(dir, { recursive: true })
    const header = { type: 'session', version: 4, id, cwd: workspace, createdAt: 1, isSeeded: false,
      parentSession, delegationDepth: parentSession ? 1 : 0, origin: parentSession ? 'subagent' : undefined }
    const newline = String.fromCharCode(10)
    await writeFile(join(dir, 'session.v4.jsonl'), [header, ...events].map(value => JSON.stringify(value)).join(newline) + newline)
  }
  const dispatch = record('subagent/catalog', { version: 1, childId: child, childCreatedAt: 1, mode: 'continuable', label: canary }, 0)
  await save(root, undefined, [dispatch])
  await save(child, root, [])
  await save(unrelated, undefined, [canary])
  const script = fileURLToPath(new URL('./session-index.mjs', import.meta.url))
  const run = ids => spawnSync(process.execPath, [script, '--project-dir', project, '--workspace', workspace,
    '--compression', 'none', ...ids], { encoding: 'utf8' })
  const accepted = run([root, child])
  assert.equal(accepted.status, 0, accepted.stderr || accepted.stdout)
  const acceptedIndex = JSON.parse(accepted.stdout)
  assert.deepEqual(acceptedIndex.sessions.map(s => [s.id, s.parentId]), [[root, null], [child, root]])
  assert.deepEqual(acceptedIndex.sessions[0].evidence, [{ seq: 0, kind: 'child-dispatch', childSessionId: child }])
  assert.equal(accepted.stdout.includes(canary), false)
  const extra = run([root, child, unrelated])
  assert.equal(extra.status, 1, extra.stderr)
  assert.deepEqual(JSON.parse(extra.stdout).unavailable, [{ id: unrelated, reason: 'not-linked-by-indexed-parent' }])
  await save(child, unrelated, [canary])
  const wrongParent = run([root, child])
  assert.equal(wrongParent.status, 1, wrongParent.stderr)
  assert.deepEqual(JSON.parse(wrongParent.stdout).unavailable, [{ id: child, reason: 'header-parent-mismatch' }])
  assert.equal((wrongParent.stdout + wrongParent.stderr).includes(canary), false)
})
