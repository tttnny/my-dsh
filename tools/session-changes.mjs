#!/usr/bin/env node
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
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

function pathsIn(command, cwd) {
  const found = new Set()
  for (const [word] of command.matchAll(shellWord)) {
    const path = unquote(word.replace(/^(?:--?[\w-]+|[A-Za-z_]\w*)=/u, ''))
    if (!sourceExtension.test(path)) continue
    const rel = repoFile(resolve(cwd, path), true)
    if (rel !== undefined && !rel.startsWith('.')) found.add(rel)
  }
  return [...found]
}

const USAGE = `用法：node tools/session-changes.mjs [会话ID] [选项]

从会话日志回顾落到仓库的文件与提交；不给会话 ID 时取最新会话。

位置参数：
  会话ID           会话标识，可带或不带 session- 前缀

选项：
  -h, --help       显示本帮助并退出
  --json           输出 JSON
  --stats          只输出该会话的工具调用统计（需要会话 ID）
  --since <毫秒>    只看该时间之后的工具调用

只读：读 ~/.dsh/sessions 下的会话日志，不写文件、不联网。`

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
const dir = sessionDirOf(root)
if (dir === undefined) {
  console.error(`session-changes: 找不到 ${root} 对应的会话目录`)
  process.exit(2)
}

if (args.includes('--stats')) {
  if (!wanted || !/^(?:session-)?[a-z0-9-]+$/i.test(wanted)) throw Error('请指定目标会话 ID');
  if (!Number.isFinite(since) || since < 0) throw Error('--since 需要毫秒时间戳');
  const id = wanted.startsWith('session-') ? wanted : `session-${wanted}`;
  const path = join(dir,id,'session.v4.jsonl.zstd');
  if (!existsSync(path)) throw Error('工作区内没有该会话日志');
  const { toolSummary } = await import('./agent-inspect.mjs');
  const events = parseEvents(decodeLog(readFileSync(path)));
  if (!events.length || events[0].id !== id) throw Error('无法验证会话日志');
  console.log(JSON.stringify(toolSummary(events,since),null,2));
  process.exit(0);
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
      const cwd = typeof parsed.workdir === 'string' ? resolve(root, parsed.workdir) : root
      for (const path of pathsIn(command, cwd)) files.add(path)
      for (const match of command.matchAll(/git\s+(?:-c\s+\S+\s+)?commit\s+[^|;&]*?-m\s+(['"])([\s\S]*?)\1/g)) {
        commits.push(match[2].split('\n')[0])
      }
    } else if (name === 'edit' || name === 'write') {
      const path = String(parsed.file_path ?? '')
      if (path === '') continue
      const rel = repoFile(resolve(root, path))
      if (rel !== undefined) files.add(rel)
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
