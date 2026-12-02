#!/usr/bin/env node
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, relative, resolve } from 'node:path'
import { zstdDecompressSync } from 'node:zlib'
import { repoRoot } from './lib/repo.mjs'

const FRAME_MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])

function decodeLog(raw) {
  let out = ''
  let offset = 0
  while (offset < raw.length) {
    try {
      out += zstdDecompressSync(raw.subarray(offset)).toString('utf8')
    } catch {
      break
    }
    const next = raw.indexOf(FRAME_MAGIC, offset + 4)
    if (next < 0) break
    offset = next
  }
  return out
}

function parseEvents(text) {
  const events = []
  for (const line of text.split('\n')) {
    if (line === '') continue
    try {
      events.push(JSON.parse(line))
    } catch {
    }
  }
  return events
}

function sessionDirOf(root) {
  const base = join(homedir(), '.dsh', 'sessions')
  if (!existsSync(base)) return undefined
  const wanted = `--${root.replace(/^\//, '').replaceAll('/', '-')}--`
  for (const name of readdirSync(base)) {
    if (name === wanted) return join(base, name)
  }
  return undefined
}

function identityOf(file) {
  const raw = readFileSync(file)
  const text = decodeLog(raw)
  const first = parseEvents(text.split('\n').slice(0, 1).join('\n'))[0]
  return {
    id: first?.id ?? '',
    createdAt: first?.createdAt ?? statSync(file).birthtimeMs,
    parent: first?.parentSession,
    origin: first?.origin,
  }
}

function pathsIn(command, root) {
  const found = new Set()
  for (const match of command.matchAll(/(?<![\w.$])((?:\.{0,2}\/)?[\w@-]+(?:\/[\w@.-]+)*\.(?:ts|tsx|js|mjs|mts|cts|json|md|css|yml|yaml|sh))\b/g)) {
    const token = match[1]
    const rel = relative(root, resolve(root, token))
    if (rel.startsWith('..') || rel === '') continue
    if (rel.startsWith('node_modules/') || rel.startsWith('tmp/') || rel.startsWith('.')) continue
    if (!existsSync(resolve(root, rel))) continue
    if (rel.startsWith('lib/')) continue
    found.add(rel)
  }
  return [...found]
}

const args = process.argv.slice(2)
const json = args.includes('--json')
const sinceIndex = args.indexOf('--since')
const since = sinceIndex >= 0 ? Number(args[sinceIndex + 1]) : 0
const wanted = args.find((arg, index) => !arg.startsWith('--')
  && (sinceIndex < 0 || index !== sinceIndex + 1))

const root = repoRoot(import.meta.dirname)
const dir = sessionDirOf(root)
if (dir === undefined) {
  console.error(`session-changes: 找不到 ${root} 对应的会话目录`)
  process.exit(2)
}

const sessions = readdirSync(dir)
  .map((name) => join(dir, name, 'session.v4.jsonl.zstd'))
  .filter((file) => existsSync(file))
  .map((file) => ({ file, ...identityOf(file) }))

const normalize = (id) => String(id).replace(/^session-/, '')

let target
if (wanted !== undefined) {
  target = sessions.find((session) => normalize(session.id) === normalize(wanted))
  if (target === undefined) {
    console.error(`session-changes: 没有这个会话：${wanted}`)
    process.exit(2)
  }
} else {
  target = sessions.reduce((best, session) => (session.createdAt > best.createdAt ? session : best))
}

const included = [target]
for (let changed = true; changed;) {
  changed = false
  for (const session of sessions) {
    if (included.includes(session)) continue
    if (included.some((parent) => normalize(parent.id) === normalize(session.parent ?? ''))) {
      included.push(session)
      changed = true
    }
  }
}

const report = { root, sessions: [] }
for (const session of included) {
  const events = parseEvents(decodeLog(readFileSync(session.file)))
  const files = new Set()
  const commits = []
  const commands = []
  for (const event of events) {
    if (event.type !== 'tool/call') continue
    if (since > 0 && event.time < since) continue
    let parsed
    try {
      parsed = JSON.parse(event.data.arguments)
    } catch {
      continue
    }
    const name = event.data.name
    if (name === 'bash') {
      const command = String(parsed.command ?? '')
      commands.push(command.split('\n')[0])
      for (const path of pathsIn(command, root)) files.add(path)
      for (const match of command.matchAll(/git\s+(?:-c\s+\S+\s+)?commit\s+[^|;&]*?-m\s+(['"])([\s\S]*?)\1/g)) {
        commits.push(match[2].split('\n')[0])
      }
    } else if (name === 'edit' || name === 'write' || name === 'read') {
      const path = String(parsed.file_path ?? '')
      if (path === '') continue
      const rel = relative(root, path.startsWith('/') ? path : resolve(root, path))
      if (rel.startsWith('..') || rel.startsWith('tmp/') || rel.startsWith('node_modules/')) continue
      if (name !== 'read') files.add(rel)
    }
  }
  report.sessions.push({
    id: session.id,
    parent: session.parent,
    origin: session.origin,
    createdAt: new Date(session.createdAt).toISOString(),
    files: [...files].sort(),
    commits,
    commandCount: commands.length,
  })
}

if (json) {
  console.log(JSON.stringify(report, null, 2))
  process.exit(0)
}

console.log(`session-changes: ${report.sessions.length} 个会话（根 ${target.id}）`)
for (const session of report.sessions) {
  const kind = session.parent === undefined ? '本会话' : '子会话'
  console.log('')
  console.log(`${kind} ${session.id} · ${session.createdAt} · ${session.commandCount} 条命令`)
  if (session.commits.length > 0) {
    for (const commit of session.commits) console.log(`  提交 ${commit}`)
  }
  if (session.files.length > 0) {
    for (const file of session.files) console.log(`  文件 ${file}`)
  }
  if (session.commits.length === 0 && session.files.length === 0) console.log('  （没有落到仓库的改动）')
}
