import { lstat, realpath } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

const sessionIdPattern = /^(?:session-)?[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
const taskIdPattern = /^task-[0-9]{1,8}$/
const taskStatuses = new Set(['pending', 'in_progress', 'completed', 'deleted'])
const turnFailures = new Set(['error', 'blocked', 'max-tokens', 'interrupted'])
const namedTools = new Set([
  'apply_patch', 'ask_user_question', 'bash', 'edit', 'glob', 'grep', 'job_output', 'pwsh',
  'read', 'read_image', 'run_code', 'send_message', 'session_event_read', 'session_event_search',
  'session_search', 'session_trace', 'skill', 'subagent', 'subagent_fork', 'team_task_update',
  'terminal_send', 'web_fetch', 'web_search', 'write',
])
const usage = 'Usage: node session-index.mjs --project-dir PATH --workspace PATH [--compression zstd|none] ROOT_ID [DESCENDANT_ID ...]'

class IndexError extends Error {}

function assertHeader(header, workspace, id, parentId) {
  if (header.id !== id || header.cwd !== workspace) throw new IndexError('header-scope-mismatch')
  if (parentId && header.parentSession !== parentId) throw new IndexError('header-parent-mismatch')
}

async function readLog(backend, projectDir, workspace, compression, id, parentId) {
  const dir = join(projectDir, id)
  const path = join(dir, compression === 'zstd' ? 'session.v4.jsonl.zstd' : 'session.v4.jsonl')
  if (!(await lstat(dir)).isDirectory() || !(await lstat(path)).isFile()) throw new IndexError('invalid-log-path')
  const meta = await backend.stat(id)
  if (meta?.formatStatus !== 'current' || meta.location?.path !== path) throw new IndexError('missing-or-unsupported-log')
  assertHeader(meta.header, workspace, id, parentId)
  const handle = await backend.open(id, 'read')
  try {
    assertHeader(handle.header, workspace, id, parentId)
    const { events } = await handle.read()
    return { header: handle.header, events, inheritedEventCount: handle.inheritedEventCount }
  } finally {
    await handle.close()
  }
}

function shellExit(name, blocks) {
  if (name !== 'bash' && name !== 'pwsh') return undefined
  const lastText = blocks?.findLast(block => block.type === 'text')?.text
  if (typeof lastText !== 'string') return undefined
  const text = lastText.trimEnd()
  const line = text.slice(text.lastIndexOf(String.fromCharCode(10)) + 1)
  return Number(/^[[]exit code: (-?[0-9]{1,10})\]$/.exec(line)?.[1]) || undefined
}

export function indexLog(log, parentId, requested) {
  const { header, events, inheritedEventCount } = log
  const evidence = []
  const children = []
  const nativeTools = new Map()
  const lastAssistant = new Map()
  let directMessages = 0
  for (const { seq, type, data } of events.slice(inheritedEventCount)) {
    const add = (kind, fields = {}) => evidence.push({ seq, kind, ...fields })
    const toolFailure = (reason, name, fields = {}) => add(reason, { tool: namedTools.has(name) ? name : 'other', ...fields })
    switch (type) {
      case 'subagent/catalog':
        if (requested.has(data.childId)) {
          children.push(data.childId)
          add('child-dispatch', { childSessionId: data.childId })
        }
        break
      case 'team/task': {
        const { id, status } = data.task ?? {}
        if (typeof id === 'string' && taskIdPattern.test(id) && taskStatuses.has(status)) add('team-task', { taskId: id, status })
        break
      }
      case 'user/message': {
        const { kind, senderSessionId } = data.source ?? {}
        if (kind === 'user') add(directMessages++ === 0 ? 'initial-user-message' : 'user-message')
        if (kind === 'agent-message' && senderSessionId && requested.has(senderSessionId)) {
          add(senderSessionId === parentId ? 'parent-message' : 'agent-message', { senderSessionId })
        }
        if (kind === 'subagent-settled' && requested.has(senderSessionId)) add('child-settled', { senderSessionId })
        break
      }
      case 'assistant/message': {
        const content = data.message?.content ?? []
        const standalone = content.some(block => block.type === 'text' && block.text?.trim())
          && !content.some(block => block.type === 'tool-call')
        lastAssistant.set(data.turn, standalone ? seq : undefined)
        break
      }
      case 'turn/end': {
        const finalSeq = lastAssistant.get(data.turn)
        if (data.reason?.kind === 'completed' && finalSeq !== undefined) {
          evidence.push({ seq: finalSeq, kind: 'final-report', endSeq: seq })
        }
        if (turnFailures.has(data.reason?.kind)) add('turn-failure', { reason: data.reason.kind })
        lastAssistant.delete(data.turn)
        break
      }
      case 'tool/call':
        nativeTools.set(data.callId, data.name)
        break
      case 'tool/result': {
        const name = nativeTools.get(data.message?.toolCallId)
        const exitCode = shellExit(name, data.message?.content)
        if (data.message?.isError) toolFailure('tool-error', name)
        else if (exitCode) toolFailure('nonzero-exit', name, { exitCode })
        if (name === 'send_message' && !data.message?.isError) add('outbound-agent-message')
        break
      }
      case 'tool/ptc-dispatch': {
        const exitCode = shellExit(data.name, data.content)
        if (data.isError) toolFailure('tool-error', data.name)
        else if (exitCode) toolFailure('nonzero-exit', data.name, { exitCode })
        if (data.name === 'send_message' && !data.isError) add('outbound-agent-message')
        break
      }
      case 'job/settled': {
        const commandJob = data.kind === 'bash' || data.kind === 'pwsh'
        const exitCode = commandJob && typeof data.detail === 'string'
          ? Number(/^exit code: (-?[0-9]{1,10})(?:;|$)/.exec(data.detail)?.[1]) : 0
        if (data.status === 'failed') add('job-failure')
        else if (data.status === 'completed' && exitCode) add('job-nonzero-exit', { exitCode })
        break
      }
      case 'llm/retry':
        add('model-retry')
        break
    }
  }
  evidence.sort((a, b) => a.seq - b.seq)
  return { id: header.id, parentId: parentId ?? null, inheritedEventCount, events: events.length,
    lastSeq: events.at(-1)?.seq ?? null, children, evidence }
}

async function loadBackend(root, compression) {
  if (!process.env.DSH_INSTALL_DIR) throw new IndexError('missing-dsh-install-dir')
  const require = createRequire(join(process.env.DSH_INSTALL_DIR, 'package.json'))
  const load = name => import(pathToFileURL(require.resolve(name)).href)
  const { sessionFormatCatalog } = await load('@deepseek-ai/dsh-session-format-catalog')
  if (sessionFormatCatalog.currentVersion !== 4) throw new IndexError('unsupported-installed-format')
  const { Context } = await load('@deepseek-ai/cordis')
  const { JsonlSessionPersistence } = await load('@deepseek-ai/dsh-session-persistence-jsonl')
  return new JsonlSessionPersistence(new Context(), { root, compression })
}

async function main() {
  const { values, positionals: ids } = parseArgs({
    options: { 'project-dir': { type: 'string' }, workspace: { type: 'string' },
      compression: { type: 'string', default: 'zstd' }, help: { type: 'boolean' } },
    allowPositionals: true,
  })
  if (values.help) {
    process.stdout.write(usage + String.fromCharCode(10))
    return
  }
  if (!ids.length || !ids.every(id => sessionIdPattern.test(id)) || new Set(ids).size !== ids.length
      || !values['project-dir'] || !isAbsolute(values['project-dir']) || !values.workspace || !isAbsolute(values.workspace)
      || !['zstd', 'none'].includes(values.compression)) {
    throw new IndexError('invalid-arguments')
  }
  const [rootSessionId] = ids
  const requested = new Set(ids)
  const pending = new Map([[rootSessionId, undefined]])
  const sessions = []
  const unavailable = []
  const projectDir = await realpath(values['project-dir'])
  const backend = await loadBackend(dirname(projectDir), values.compression)
  for (const [id, parentId] of pending) {
    try {
      const log = await readLog(backend, projectDir, values.workspace, values.compression, id, parentId)
      const { children, ...session } = indexLog(log, parentId, requested)
      for (const child of children) if (!pending.has(child)) pending.set(child, id)
      sessions.push(session)
    } catch (error) {
      unavailable.push({ id, reason: error instanceof IndexError ? error.message : 'unreadable-or-invalid-log' })
    }
  }
  for (const id of requested) {
    if (!pending.has(id)) unavailable.push({ id, reason: 'not-linked-by-indexed-parent' })
  }
  process.stdout.write(JSON.stringify({ schemaVersion: 1, rootSessionId, requestedSessions: ids.length, sessions, unavailable }, null, 2) + String.fromCharCode(10))
  if (unavailable.length) process.exitCode = 1
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => {
    const reason = error instanceof IndexError ? error.message : 'invalid-arguments-or-unavailable-runtime'
    process.stderr.write(`session-index: ${reason}
  ${usage}
  `)
    process.exitCode = 2
  })
}
