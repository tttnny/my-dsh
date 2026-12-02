#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { exchangeWebLogin, resolveWebLogin } from './lib/web-login.mjs'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function parseArgs(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i]
    if (!key.startsWith('--')) continue
    const name = key.slice(2)
    if (name in out) throw new Error(`参数 --${name} 给了两次；同一参数只认一次`)
    const next = argv[i + 1]
    out[name] = next === undefined || next.startsWith('--') ? true : (i++, next)
  }
  return out
}

function findChrome() {
  const cache = join(homedir(), 'Library/Caches/ms-playwright')
  if (existsSync(cache)) {
    const versions = readdirSync(cache)
      .filter((n) => /^chromium-\d+$/.test(n))
      .sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]))
    for (const v of versions) {
      const bin = join(cache, v, 'chrome-mac-arm64', 'Google Chrome for Testing.app', 'Contents', 'MacOS', 'Google Chrome for Testing')
      if (existsSync(bin)) return bin
    }
  }
  for (const bin of ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium']) {
    if (existsSync(bin)) return bin
  }
  throw new Error('找不到 Chrome：装 playwright 的 chromium，或装系统 Chrome')
}

class Cdp {
  constructor(ws) {
    this.ws = ws
    this.seq = 0
    this.pending = new Map()
    this.events = []
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data)
      if (msg.id === undefined) { this.events.push(msg); return }
      const entry = this.pending.get(msg.id)
      if (!entry) return
      this.pending.delete(msg.id)
      msg.error ? entry.reject(new Error(JSON.stringify(msg.error))) : entry.resolve(msg.result)
    })
  }

  send(method, params = {}, sessionId) {
    const id = ++this.seq
    this.ws.send(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }))
    return new Promise((resolve, reject) => this.pending.set(id, { resolve, reject }))
  }
}

const refuse = (message) => {
  console.error(`gui-shot: ${message}`)
  process.exit(2)
}

let args
try {
  args = parseArgs(process.argv.slice(2))
} catch (error) {
  refuse(error.message)
}
async function freePort() {
  const net = await import('node:net')
  return new Promise((resolve, reject) => {
    const server = net.createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port: picked } = server.address()
      server.close(() => { resolve(picked) })
    })
  })
}

const KNOWN = new Set([
  'port', 'shot', 'size', 'wait', 'click', 'eval', 'session', 'plugin',
  'url', 'login-file', 'after-click-wait', 'allow-mutation',
])
for (const key of Object.keys(args)) {
  if (!KNOWN.has(key)) refuse(`认不得的参数 --${key}`)
}

const port = args.port === undefined ? await freePort() : Number(args.port)
const profile = `tmp/chrome-profile-${String(process.pid)}`
const shotPath = String(args.shot ?? 'tmp/ui.png')
let rootUrl, cookie
try {
  const { root, login } = resolveWebLogin(args.url ?? process.env.DSH_WEB_URL, args['login-file'])
  rootUrl = root
  cookie = await exchangeWebLogin(login)
} catch (error) {
  refuse(error.message)
}

mkdirSync('tmp', { recursive: true })
rmSync(profile, { recursive: true, force: true })
mkdirSync(profile, { recursive: true })

let chromeBin
try {
  chromeBin = findChrome()
} catch (error) {
  refuse(error.message)
}

const chrome = spawn(chromeBin, [
  '--headless=new',
  `--remote-debugging-port=${port}`,
  `--user-data-dir=${profile}`,
  '--no-first-run',
  '--no-default-browser-check',
  `--window-size=${args.size ?? '1280,900'}`,
  'about:blank',
], { stdio: 'ignore' })

const finish = (code) => {
  try { chrome.kill() } catch {}
  for (let i = 0; i < 20; i++) {
    try {
      rmSync(profile, { recursive: true, force: true })
      break
    } catch {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50)
    }
  }
  process.exit(code)
}

let wsUrl
for (let i = 0; i < 60 && !wsUrl; i++) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/json/version`)
    if (res.ok) wsUrl = (await res.json()).webSocketDebuggerUrl
  } catch {}
  if (!wsUrl) await sleep(250)
}
if (!wsUrl) { console.error('chrome 没起远程调试端口'); finish(1) }

const ws = new WebSocket(wsUrl)
await new Promise((resolve, reject) => {
  ws.addEventListener('open', resolve)
  ws.addEventListener('error', reject)
})
const cdp = new Cdp(ws)
const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' })
const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true })
await cdp.send('Page.enable', {}, sessionId)
await cdp.send('Runtime.enable', {}, sessionId)

const evaluate = async (expression) => {
  const { result, exceptionDetails } = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId)
  if (exceptionDetails) throw new Error(`${exceptionDetails.text} ${exceptionDetails.exception?.description ?? ''}`)
  return result.value
}

try {
  const result = await cdp.send('Network.setCookie', {
    ...cookie, url: rootUrl.href, path: '/', httpOnly: true, sameSite: 'Strict',
  }, sessionId)
  if (!result.success) throw new Error()
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `window.__errors = []; window.addEventListener('error', e => window.__errors.push(String(e.message)))`,
  }, sessionId)
  const page = await cdp.send('Page.navigate', { url: rootUrl.href }, sessionId)
  if (page.errorText) throw new Error()
} catch {
  console.error('gui-shot: 无法在浏览器中打开已登录的 Web GUI')
  ws.close()
  finish(2)
}

let booted = false
for (let attempt = 0; attempt < 60 && !booted; attempt++) {
  try {
    booted = await evaluate(`location.href === ${JSON.stringify(rootUrl.href)} && !!globalThis.__DSH_BOOT__`)
  } catch {}
  if (!booted) await sleep(250)
}
if (!booted) {
  console.error('gui-shot: 浏览器没有收到 Web GUI 启动数据，请检查实例的鉴权与页面装载')
  ws.close()
  finish(2)
}

const failures = []

if (args.wait) {
  let seen = false
  for (let i = 0; i < 120 && !seen; i++) {
    seen = await evaluate(`!!document.querySelector(${JSON.stringify(String(args.wait))})`)
    if (!seen) await sleep(500)
  }
  console.log(`wait ${args.wait}: ${seen ? 'ok' : '没等到'}`)
  if (!seen) {
    failures.push(`--wait 没等到 ${args.wait}（等了 60 秒）`)
    console.log('页面文字前 300 字：', await evaluate('document.body.innerText.slice(0, 300)'))
  }
}

if (args.session) {
  const id = String(args.session)
  const opened = await evaluate(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
    const rowSelector = '[data-row-key="session:' + ${JSON.stringify(id)} + '"]'
    // 展开与会话行都可能在好几秒后才出现：侧栏自己是渲染出来的，组里的会话是
    // 展开时去取的。所以「展开 → 找行」一起轮询，而不是先展开再干等。
    let row = null
    for (let i = 0; i < 40 && row === null; i++) {
      for (const group of document.querySelectorAll('[data-row-key^="workspace:"]')) {
        if (group.getAttribute('aria-expanded') === 'false') group.click()
      }
      await sleep(500)
      row = document.querySelector(rowSelector)
    }
    if (row === null) return { ok: false, reason: '侧栏里没有这个会话的行（id 写错了？这个工作区没在侧栏？）' }
    row.click()
    for (let i = 0; i < 40; i++) {
      const now = document.querySelector(rowSelector)
      if (now && now.getAttribute('aria-selected') === 'true'
        && document.querySelector('[data-composer-card]')) return { ok: true }
      await sleep(250)
    }
    return { ok: false, reason: '点了行，但会话没切过去（aria-selected 没变 true）' }
  })()`)
  console.log(`session ${id}: ${opened.ok ? 'ok' : opened.reason}`)
  if (!opened.ok) failures.push(`--session ${id}: ${opened.reason}`)
}

if (args.plugin) {
  const name = String(args.plugin)
  const opened = await evaluate(`(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
    // 侧栏是应用启动后才渲染的：入口本身也要轮询，不能只看一眼。
    let nav = null
    for (let i = 0; i < 40 && nav === null; i++) {
      await sleep(300)
      nav = [...document.querySelectorAll('a,button,[role="button"],[role="tab"]')]
        .find((e) => e.textContent.trim() === '插件') ?? null
    }
    if (nav === null) return { ok: false, reason: '侧栏里没有「插件」入口' }
    nav.click()
    let card = null
    for (let i = 0; i < 40 && card === null; i++) {
      await sleep(300)
      card = [...document.querySelectorAll('li')]
        .find((e) => e.textContent.trim().startsWith(${JSON.stringify(name)})) ?? null
    }
    if (card === null) return { ok: false, reason: '插件列表里没有以「' + ${JSON.stringify(name)} + '」开头的卡片' }
    card.scrollIntoView({ block: 'center' })
    await sleep(200)
    const open = card.querySelector('button')
    if (!open) return { ok: false, reason: '卡片上没有可点的按钮' }
    open.click()
    for (let i = 0; i < 40; i++) {
      await sleep(300)
      const heading = [...document.querySelectorAll('h1,h2,h3')]
        .some((h) => h.textContent.includes(${JSON.stringify(name)}))
      if (heading) {
        const scrollers = [...document.querySelectorAll('*')]
          .filter((e) => e.scrollHeight > e.clientHeight + 10 && getComputedStyle(e).overflowY !== 'visible')
        for (const el of scrollers) el.scrollTop = 0
        document.scrollingElement.scrollTop = 0
        await sleep(300)
        return { ok: true }
      }
    }
    return { ok: false, reason: '点了卡片，但详情页没出来（标题没出现在页面标题里）' }
  })()`)
  console.log(`plugin ${name}: ${opened.ok ? 'ok' : opened.reason}`)
  if (!opened.ok) failures.push(`--plugin ${name}: ${opened.reason}`)
}

const SNAPSHOT = `(() => {
  const trigger = document.querySelector('[data-composer-card] button[aria-haspopup="menu"]')
  const read = (key) => { try { return globalThis.localStorage.getItem(key) } catch { return null } }
  return {
    model: trigger ? trigger.getAttribute('aria-label') : null,
    favorites: read('dsh-model-submenu.favorites'),
    efforts: read('dsh-model-submenu.efforts'),
  }
})()`

for (let i = 0; i < 40; i++) {
  if (await evaluate(`!!document.querySelector('[data-composer-card] button[aria-haspopup="menu"]')`)) break
  await sleep(250)
}

const before = await evaluate(SNAPSHOT)

if (args.click) {
  const clicked = await evaluate(`(() => {
    const el = document.querySelector(${JSON.stringify(String(args.click))})
    if (!el) return false
    el.click()
    return true
  })()`)
  console.log(`click ${args.click}: ${clicked ? 'ok' : '找不到'}`)
  if (!clicked) failures.push(`--click 找不到 ${args.click}`)
  await sleep(Number(args['after-click-wait'] ?? 900))
}

if (args.eval) {
  try {
    const value = await evaluate(String(args.eval))
    console.log('eval:', typeof value === 'string' ? value : JSON.stringify(value, null, 2))
  } catch (error) {
    failures.push(`--eval 抛异常：${error.message}`)
  }
}

const after = await evaluate(SNAPSHOT)

const shot = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId)
mkdirSync(shotPath.replace(/\/[^/]*$/, '') || '.', { recursive: true })
writeFileSync(shotPath, Buffer.from(shot.data, 'base64'))
console.log('screenshot:', shotPath)

const errors = await evaluate('window.__errors ?? []')
console.log('page errors:', errors.length ? JSON.stringify(errors) : '(none)')
if (errors.length) failures.push(`页面报了 ${errors.length} 个错`)

const changed = Object.keys(after).filter((key) => before[key] !== null && before[key] !== after[key])
if (changed.length > 0 && !args['allow-mutation']) {
  console.log('')
  console.log('gui-shot: 这次运行改掉了会话状态（真浏览器里的一次点击就是一次真实操作）：')
  for (const key of changed) {
    console.log(`  ${key}: ${JSON.stringify(before[key])}  ->  ${JSON.stringify(after[key])}`)
  }
  console.log('照上面的「改动前」改回去；如果这次就是要改状态，加 --allow-mutation 再跑。')
  failures.push(`会话状态变了：${changed.join('、')}`)
}

if (failures.length > 0) {
  console.log('')
  console.log('gui-shot: 这次没做成：')
  for (const failure of failures) console.log(`  - ${failure}`)
  console.log('图已经落下去了，用它看清当时页面上是什么；别把这一趟当成验过的证据。')
  ws.close()
  try { spawn('pkill', ['-f', `remote-debugging-port=${port}`], { stdio: 'ignore' }) } catch {}
  finish(1)
}

ws.close()
try { spawn('pkill', ['-f', `remote-debugging-port=${port}`], { stdio: 'ignore' }) } catch {}
finish(0)
