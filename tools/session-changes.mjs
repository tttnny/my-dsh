#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { zstdDecompressSync } from 'node:zlib'
import { dshHome, repoRoot } from './lib/repo.mjs'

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

function projectKey(cwd) {
  if (cwd.length === 0) throw new Error('cannot encode an empty project path')
  let readable = ''
  let separatorRun = false
  for (let i = 0; i < cwd.length; i++) {
    const code = cwd.charCodeAt(i)
    const ch = String.fromCharCode(code)
    if (ch === '/' || ch === '\\' || ch === ':') {
      if (!separatorRun) readable += '-'
      separatorRun = true
    } else if (ch !== '~' && /^[A-Za-z0-9._-]$/.test(ch)) {
      readable += ch
      separatorRun = false
    } else {
      readable += '~' + code.toString(16).toUpperCase().padStart(4, '0')
      separatorRun = false
    }
  }
  const slug = readable.replace(/^-+/u, '') || 'root'
  return `--${slug.slice(0, 251)}--`
}

function logFileIn(sessionDir) {
  if (!existsSync(sessionDir)) return undefined
  const candidates = readdirSync(sessionDir)
    .map((name) => /^session\.v(\d+)\.jsonl\.zstd$/u.exec(name))
    .filter(Boolean)
    .sort((a, b) => Number(b[1]) - Number(a[1]))
  return candidates.length > 0 ? join(sessionDir, candidates[0][0]) : undefined
}

function headerOf(file) {
  const text = decodeLog(readFileSync(file))
  const firstLine = text.split('\n').find((line) => line.trim() !== '')
  if (!firstLine) return undefined
  try {
    return JSON.parse(firstLine)
  } catch {
    return undefined
  }
}

function identityOf(file, first = headerOf(file)) {
  return {
    id: first?.id ?? '',
    version: first?.version,
    cwd: first?.cwd,
    createdAt: first?.createdAt ?? statSync(file).mtimeMs,
    parent: first?.parentSession,
    origin: first?.origin,
  }
}

function sameWorkspace(cwd, root, realRoot) {
  if (typeof cwd !== 'string' || cwd === '') return false
  try {
    return realpathSync(cwd) === realRoot
  } catch {
    return resolve(cwd) === resolve(root)
  }
}

function collectSessions(root, realRoot) {
  const base = join(dshHome(), 'sessions')
  if (!existsSync(base)) return { base, sessions: [], primaryDir: undefined }
  const primaryDirs = [...new Set([join(base, projectKey(root)), join(base, projectKey(realRoot))])]
    .filter((dir) => existsSync(dir) && statSync(dir).isDirectory())
  const projectDirs = new Map(primaryDirs.map((dir) => [dir, true]))
  for (const entry of readdirSync(base, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.startsWith('--') || !entry.name.endsWith('--')) continue
    const dir = join(base, entry.name)
    if (projectDirs.has(dir)) continue
    let matched = false
    for (const sub of readdirSync(dir, { withFileTypes: true })) {
      if (!sub.isDirectory()) continue
      const file = logFileIn(join(dir, sub.name))
      if (file === undefined) continue
      const first = headerOf(file)
      if (sameWorkspace(first?.cwd, root, realRoot)) {
        matched = true
        break
      }
    }
    if (matched) projectDirs.set(dir, false)
  }
  const sessions = []
  for (const dir of projectDirs.keys()) {
    for (const sub of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (!sub.isDirectory()) continue
      const sessionDir = join(dir, sub.name)
      const file = logFileIn(sessionDir)
      if (file === undefined) continue
      const identity = identityOf(file)
      sessions.push({ ...identity, dirName: sub.name, sessionDir, file })
    }
  }
  return { base, sessions, primaryDir: primaryDirs[0] }
}

const shellWord = /(?:'[^']*'|"(?:[^"\\]|\\[\s\S])*"|\\[\s\S]|[^\s'"\\;&|<>()])+/gu
const quotedPart = /'([^']*)'|"((?:[^"\\]|\\[\s\S])*)"|\\([\s\S])/gu
const sourceExtension = /\.(?:ts|tsx|js|mjs|mts|cts|json|md|css|yml|yaml|sh)$/u
const buildPath = /^(?:lib|(?:plugins|presets)\/[^/]+\/lib)\//u

function inside(rel) {
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)
}

function trackedLib() {
  try {
    const paths = execFileSync('git', ['ls-files', '-z', '--',
      'lib', ':(glob)plugins/*/lib/**', ':(glob)presets/*/lib/**'],
    { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    return new Set(paths.split('\0'))
  } catch {
    return new Set()
  }
}

function repoFile(path, mustExist = false) {
  const rel = relative(root, path)
  if (!inside(rel) || /^(?:tmp|node_modules)\//u.test(rel)) return undefined
  try {
    if (!inside(relative(realRoot, realpathSync(path)))) return undefined
  } catch (error) {
    if (mustExist || error.code !== 'ENOENT') return undefined
  }
  if (buildPath.test(rel)) {
    tracked ??= trackedLib()
    if (!tracked.has(rel)) return undefined
  }
  return rel
}

function unquote(word) {
  return word.replace(quotedPart, (_part, single, double, escaped) => {
    if (double !== undefined) {
      return double.replace(/\\([$`"\\\n])/gu, (_escape, char) => char === '\n' ? '' : char)
    }
    return single ?? (escaped === '\n' ? '' : escaped)
  })
}

function mentionedPathsIn(command, cwd) {
  const found = new Set()
  for (const [word] of command.matchAll(shellWord)) {
    const path = unquote(word.replace(/^(?:--?[\w-]+|[A-Za-z_]\w*)=/u, ''))
    if (!sourceExtension.test(path)) continue
    const rel = repoFile(resolve(cwd, path), true)
    if (rel !== undefined && !rel.startsWith('.')) found.add(rel)
  }
  return [...found]
}

function redirectTargetsIn(command, cwd) {
  const found = new Set()
  const re = /(?<![=<>|-])>>?(?![>&=])\s*('[^']*'|"[^"]*"|[^\s;&|<>]+)/gu
  for (const match of command.matchAll(re)) {
    const raw = unquote(match[1]).trim()
    if (raw === '' || raw.startsWith('&') || /^\d+$/u.test(raw)) continue
    const rel = repoFile(resolve(cwd, raw))
    if (rel !== undefined && !rel.startsWith('.')) found.add(rel)
  }
  return [...found]
}

const USAGE = `用法：node tools/session-changes.mjs [会话ID] [选项]

从会话日志回顾成功写入仓库的文件与提交；不给会话 ID 时取最新会话。

位置参数：
  会话ID           会话标识，支持 0.4.0 裸 UUID 或旧式 session- 前缀

选项：
  -h, --help       显示本帮助并退出
  --json           输出 JSON
  --stats          只输出该会话的工具调用统计（需要会话 ID）
  --since <毫秒>    只看该时间之后的工具调用

统计口径：files/editedFiles 只统计 tool/result 成功且非 isError 的 edit/write/apply_patch 路径与 bash 重定向写入目标；
bash 提及过的其它文件仅计入 mentionedFiles 参考，不算改动。会话目录按 $DSH_HOME/sessions 与官方 projectKey/cwd 匹配。

只读：读 DSH_HOME（默认 ~/.dsh）下 sessions 的会话日志，不写文件、不联网。`

const args = process.argv.slice(2)
if (args.includes('--help') || args.includes('-h')) {
  console.log(USAGE)
  process.exit(0)
}
const knownFlags = new Set(['--json', '--stats', '--since'])
for (const arg of args) {
  if (arg.startsWith('-') && !knownFlags.has(arg)) {
    console.error(`session-changes: 认不得的参数 ${arg}；用 --help 看用法`)
    process.exit(2)
  }
}
const json = args.includes('--json')
const sinceIndex = args.indexOf('--since')
const since = sinceIndex >= 0 ? Number(args[sinceIndex + 1]) : 0
const wanted = args.find((arg, index) => !arg.startsWith('--')
  && (sinceIndex < 0 || index !== sinceIndex + 1))

const root = repoRoot(import.meta.dirname)
const realRoot = realpathSync(root)
let tracked
const normalize = (id) => String(id ?? '').replace(/^session-/, '')
const { sessions } = collectSessions(root, realRoot)

function parseCallArgs(event) {
  try {
    const raw = event.data?.arguments
    return typeof raw === 'string' ? JSON.parse(raw) : (raw ?? {})
  } catch {
    return undefined
  }
}

if (args.includes('--stats')) {
  if (!wanted || !/^(?:session-)?[a-z0-9-]+$/i.test(wanted)) throw Error('请指定目标会话 ID')
  if (!Number.isFinite(since) || since < 0) throw Error('--since 需要毫秒时间戳')
  const target = sessions.find((session) => session.id === wanted)
    ?? sessions.find((session) => normalize(session.id) === normalize(wanted)
      || session.dirName === wanted || normalize(session.dirName) === normalize(wanted))
  if (target === undefined) throw Error(`工作区内没有该会话日志：${wanted}`)
  const { toolSummary } = await import('./agent-inspect.mjs')
  const events = parseEvents(decodeLog(readFileSync(target.file)))
  if (!events.length || normalize(events[0]?.id) !== normalize(target.id || target.dirName)) throw Error('无法验证会话日志')
  console.log(JSON.stringify(toolSummary(events, since), null, 2))
  process.exit(0)
}

let target
if (wanted !== undefined) {
  target = sessions.find((session) => normalize(session.id) === normalize(wanted) || normalize(session.dirName) === normalize(wanted))
  if (target === undefined) {
    console.error(`session-changes: 没有这个会话（或工作区没有会话日志）：${wanted}`)
    process.exit(2)
  }
} else {
  if (sessions.length === 0) {
    console.error(`session-changes: 找不到 ${root} 对应的会话日志（${join(dshHome(), 'sessions')}）`)
    process.exit(2)
  }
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
  const callById = new Map()
  const mentioned = new Set()
  const edited = new Set()
  const commits = []
  const commands = []
  for (const event of events) {
    if (event.type !== 'tool/call') continue
    if (since > 0 && event.time < since) continue
    const callId = event.data?.callId
    if (callId !== undefined) callById.set(callId, event)
    const parsed = parseCallArgs(event)
    if (parsed === undefined) continue
    const name = event.data?.name
    if (name === 'bash') {
      const command = String(parsed.command ?? '')
      commands.push(command.split('\n')[0])
      const cwd = typeof parsed.workdir === 'string' ? resolve(root, parsed.workdir) : root
      for (const path of mentionedPathsIn(command, cwd)) mentioned.add(path)
      for (const match of command.matchAll(/git\s+(?:-c\s+\S+\s+)?commit\s+[^|;&]*?-m\s+(['"])([\s\S]*?)\1/g)) {
        commits.push(match[2].split('\n')[0])
      }
    } else if (name === 'edit' || name === 'write' || name === 'apply_patch') {
      const rawPath = parsed.file_path ?? parsed.path
      if (typeof rawPath === 'string' && rawPath !== '') {
        const rel = repoFile(resolve(root, rawPath))
        if (rel !== undefined) mentioned.add(rel)
      }
    }
  }
  for (const event of events) {
    if (event.type !== 'tool/result') continue
    if (since > 0 && event.time < since) continue
    if (event.data?.message?.isError || event.data?.error) continue
    const callId = event.data?.message?.toolCallId ?? event.data?.toolCallId
    if (callId === undefined) continue
    const call = callById.get(callId)
    if (call === undefined) continue
    if (since > 0 && call.time < since) continue
    const parsed = parseCallArgs(call)
    if (parsed === undefined) continue
    const name = call.data?.name
    if (name === 'edit' || name === 'write') {
      const rawPath = parsed.file_path ?? parsed.path
      if (typeof rawPath !== 'string' || rawPath === '') continue
      const rel = repoFile(resolve(root, rawPath))
      if (rel !== undefined) edited.add(rel)
    } else if (name === 'apply_patch') {
      const patchText = String(parsed.input ?? parsed.patch ?? '')
      for (const match of patchText.matchAll(/^\*\*\* (?:Update|Add) File: (.+)$/gmu)) {
        const rel = repoFile(resolve(root, match[1].trim()))
        if (rel !== undefined) edited.add(rel)
      }
    } else if (name === 'bash') {
      const cwd = typeof parsed.workdir === 'string' ? resolve(root, parsed.workdir) : root
      for (const rel of redirectTargetsIn(String(parsed.command ?? ''), cwd)) edited.add(rel)
    }
  }
  const editedList = [...edited].sort()
  report.sessions.push({
    id: session.id,
    parent: session.parent,
    origin: session.origin,
    createdAt: new Date(session.createdAt).toISOString(),
    files: editedList,
    editedFiles: editedList,
    mentionedFiles: [...mentioned].sort(),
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
  console.log(`${kind} ${session.id} · ${session.createdAt} · ${session.commandCount} 条命令 · 写入文件 ${session.files.length} 个`)
  if (session.commits.length > 0) {
    for (const commit of session.commits) console.log(`  提交 ${commit}`)
  }
  if (session.files.length > 0) {
    for (const file of session.files) console.log(`  文件 ${file}`)
  }
  if (session.commits.length === 0 && session.files.length === 0) console.log('  （没有落到仓库的改动）')
}
