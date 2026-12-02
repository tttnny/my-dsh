import assert from 'node:assert/strict'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { JSDOM } from 'jsdom'
import { installDom, loadClientBundle, primitivesStub } from '../../../tools/lib/dom-harness.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

const dom = installDom(JSDOM, { storage: true, raf: true })
const { createElement, act, useEffect, useRef, useState } = await import('react')
const { createRoot } = await import('react-dom/client')

const primitives = primitivesStub({
  Modal: ({ open, onClose, closeLabel, contentClassName, children }) => open
    ? createElement('div', { role: 'dialog' },
      createElement('div', { className: contentClassName },
        createElement('button', { type: 'button', 'aria-label': closeLabel, onClick: onClose }, '×'),
        createElement('div', { 'data-modal-body': '' }, createElement('div', { 'data-added-wrapper': '' }, children)),
        createElement('div', { 'data-added-sibling': '' })))
    : null,
  Button: ({ variant, size, ...props }) => createElement('button', { type: 'button', ...props }),
  Input: ({ icon, className, ...rest }) => createElement('input', { ...rest, className }),
  ShortcutKeys: ({ keys }) => createElement('span', null, keys.join('')),
  Tooltip: ({ children }) => children,
  Toast: ({ text }) => createElement('div', { role: 'status' }, text),
  IconCheckOutlineRegular: () => createElement('span', { className: 'check' }),
  IconChevronRightOutlineRegular: () => createElement('span', null),
  IconFlatListOutlineRegular: () => createElement('span', null),
  IconWarningOutlineRegular: () => createElement('span', null),
  IconSearchOutlineRegular: () => createElement('span', null),
  MenuGroup: ({ label, children }) => createElement('div', { role: 'group', 'aria-label': label }, children),
  StateDot: () => createElement('span', null),
  Tag: ({ tone, className, children }) => createElement('span', { 'data-tone': tone, className }, children),
  isMobileDevice: () => false,
})

const exported = await loadClientBundle({ root, primitives })

const registrations = []
const disposers = new Map()
const ctx = {
  effect: (fn, label) => {
    const dispose = fn()
    disposers.set(label, dispose)
    return () => dispose?.()
  },
  get: () => undefined,
  on: () => () => {},
  inject: (_names, fn) => { fn(ctx); return () => {} },
  slots: {
    inject: (_key, register) => { register(); return () => {} },
    register: (options, component) => { registrations.push({ options, component }); return () => {} },
  },
  configForms: {
    describe: () => ({
      getSnapshot: () => ({ status: 'ready', view: { namespaces: [], writable: true, hasDocument: false }, error: null }),
      subscribe: () => () => {},
      ensure: async () => {},
    }),
  },
  remote: {
    $on: () => () => {},
    llm: { listConfigurableProviders: async () => ({ ok: true, value: [] }) },
  },
  locale: { register: () => () => {}, bind: () => (key) => key },
  modelDirectories: { directoryFor: () => null },
  sessions: { subagentAddress: () => undefined },
}
const pluginStyle = 'style[data-plugin-css="@lynn123411/dsh-model-submenu/ModelOptions.module.css"]'
assert.equal(document.querySelector(pluginStyle), null, '加载模块时不写入样式')
exported.apply(ctx)
const bridgeEntry = registrations.find((entry) => entry.options.name === 'conversation.input.model.options')
const quickEntry = registrations.find((entry) => entry.options.key === 'lynn-quick-models')
const hostEntry = registrations.find((entry) => entry.options.id === 'model-picker')
const fallbackEntry = registrations.find((entry) => entry.options.name === 'conversation.input.right')
assert.ok(bridgeEntry !== undefined, '菜单桥没有注册')
assert.ok(quickEntry !== undefined, '快捷选择详情页没有注册')
assert.ok(hostEntry !== undefined, '浮层弹窗没有注册')
assert.ok(fallbackEntry !== undefined, '工具栏兜底入口没有注册')

const reasoning = {
  efforts: [{ id: 'low', name: 'Low' }, { id: 'high', name: 'High' }, { id: 'max', name: 'Max' }],
  defaultEffort: 'high',
}

function snapshot(overrides = {}) {
  return {
    current: { provider: 'magpie', model: 'a', reasoningEffort: 'high' },
    routable: true,
    groups: [
      {
        id: 'magpie',
        name: 'Magpie',
        models: [
          { id: 'a', name: 'Model A', reasoning },
          { id: 'b', name: 'Model B', reasoning },
          { id: 'c', name: 'Model C' },
        ],
      },
      { id: 'a6api', name: 'A6api', models: [{ id: 'kimi', name: 'Kimi K3', reasoning }] },
    ],
    failures: [],
    status: 'ready',
    pending: null,
    error: null,
    ...overrides,
  }
}

let state = snapshot()
const listeners = new Set()
const store = {
  getSnapshot: () => state,
  subscribe: (fn) => { listeners.add(fn); return () => { listeners.delete(fn) } },
}
const setState = (next) => {
  state = next
  act(() => { for (const listener of [...listeners]) listener() })
}

const unknownFacts = () => ({ contextWindow: undefined, images: 'unknown' })

const loads = []
const selections = []
const outcomes = []
const dismissals = []
const panes = []
const picker = exported.createPickerStore()
const openPicker = () => { act(() => { picker.open('session-1') }) }
const closePicker = () => { act(() => { picker.close() }) }

const table = {
  'picker.title': '切换模型',
  'picker.browse': '浏览模型',
  'picker.browseAll': '浏览全部模型',
  'picker.quick': '快捷切换模型',
  'picker.all': '全部',
  'picker.search': '搜索模型或提供商…',
  'picker.close': '关闭',
  'status.loading': '正在加载模型…',
  'status.empty': '没有可用的模型。',
  'status.failed': '模型列表加载失败：{message}',
  'status.providerFailed': '{name} 加载失败：{message}',
  'action.reload': '重新加载',
  'error.action': '模型操作失败：{message}',
  'error.sessionInUse': '会话被占用',
  'picker.favorite': '收藏 {model}',
  'picker.unfavorite': '取消收藏 {model}',
  'picker.searchEmpty': '没有匹配的模型。',
  'picker.hintClose': '关闭',
  'picker.hintFavorites': '收藏的模型置顶，并加入快捷菜单',
  'meta.effort': '思考',
  'meta.images': '图片输入',
}
const t = (key, values) => {
  const text = table[key] ?? key
  return values === undefined
    ? text
    : text.replace(/\{(\w+)\}/g, (_all, name) => String(values[name] ?? ''))
}

const face = {
  sessionId: 'session-1',
  picker,
  available: true,
  directory: store,
  load: () => { loads.push('load') },
  select: async (selection) => {
    selections.push(selection)
    const next = outcomes.length === 0 ? { ok: true, value: undefined } : outcomes.shift()
    if (next.ok) {
      setState(snapshot({ current: { provider: selection.provider, model: selection.model, ...selection.reasoningEffort === undefined ? {} : { reasoningEffort: selection.reasoningEffort } } }))
    }
    return next
  },
  factsSource: {
    getSnapshot: () => unknownFacts,
    subscribe: () => () => {},
  },
  resolveText: (text) => (typeof text === 'string' ? text : (text.zh ?? text.en)),
  t,
}

let container
let viewRoot
let surface
const hostCellClicks = []

function mount(element) {
  container = document.createElement('div')
  document.body.append(container)
  viewRoot = createRoot(container)
  act(() => { viewRoot.render(element) })
}

function hostCell(name, label, value) {
  const cell = document.createElement('button')
  cell.type = 'button'
  cell.setAttribute('role', 'menuitem')
  cell.setAttribute('data-cell', name)
  cell.innerHTML = `<span class="_host_cellLabel">${label}</span>`
    + `<span class="_host_cellValue">${value}</span>`
    + '<svg class="_host_cellChevron"></svg>'
  cell.addEventListener('click', () => { hostCellClicks.push(name) })
  return cell
}

function mountBridge(element) {
  surface = document.createElement('div')
  surface.setAttribute('data-model-menu', '')
  surface.setAttribute('role', 'menu')
  surface.append(hostCell('model', '模型', 'Model A'), hostCell('effort', '推理等级', 'High'))
  document.body.append(surface)
  container = document.createElement('div')
  surface.append(container)
  viewRoot = createRoot(container)
  act(() => { viewRoot.render(element) })
}

function mountFreshBridge(props) {
  unmount()
  setState(snapshot())
  mountBridge(createElement(bridgeEntry.component, props ?? bridgeProps))
}

function unmount() {
  if (viewRoot !== undefined) act(() => { viewRoot.unmount() })
  viewRoot = undefined
  container?.remove()
  container = undefined
  surface?.remove()
  surface = undefined
}

const cell = (name) => surface.querySelector(`[data-cell="${name}"]`)
const cellValue = (name) => cell(name).querySelector("span[class*='cellValue']")

const click = (element) => {
  const event = new dom.window.MouseEvent('click', { bubbles: true, cancelable: true })
  act(() => { element.dispatchEvent(event) })
  return event
}
const key = (element, name) => {
  act(() => {
    element.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }))
  })
}
const flush = async () => { await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 0) }) }) }
const dialog = () => document.querySelector('[role="dialog"]')
const rowButtons = () => dialog() === null ? [] : [...dialog().querySelectorAll('button[title]')]
const rowByName = (name) => rowButtons().find((row) => row.getAttribute('title') === name)
const stars = () => dialog() === null ? [] : [...dialog().querySelectorAll('button[aria-pressed]')]
const starOf = (row) => row.parentElement.querySelector('button[aria-pressed]')
const search = () => dialog()?.querySelector('input[role="searchbox"]')
const tabs = () => dialog() === null ? [] : [...dialog().querySelectorAll('[role="tab"]')]
const tab = (label) => tabs().find((button) => button.textContent === label)

let passed = 0
let total = 0
async function test(name, fn) {
  total += 1
  try {
    await fn()
    passed += 1
    console.log(`  ok   ${name}`)
  } catch (error) {
    console.error(`  FAIL ${name}: ${error.message}`)
    throw error
  }
}

globalThis.localStorage.clear()

const bridgeProps = {
  ...face,
  locked: false,
  dismiss: () => { dismissals.push('dismiss') },
  openPane: (pane) => { panes.push(pane) },
  reportFailure: () => {},
}

const browseAll = () => surface.querySelector('button[aria-haspopup="dialog"]')

await test('点击推理等级行交由宿主打开原生面板', () => {
  panes.length = 0
  hostCellClicks.length = 0
  mountFreshBridge()
  const event = click(cellValue('effort'))
  assert.deepEqual(hostCellClicks, ['effort'])
  assert.equal(event.defaultPrevented, false)
  assert.deepEqual(panes, [])
})

await test('原生推理面板聚焦所选档位，返回时焦点回到宿主推理行', () => {
  unmount()
  function HostMenu() {
    const [effortOpen, setEffortOpen] = useState(false)
    const effortRow = useRef(null)
    const selectedLevel = useRef(null)
    useEffect(() => {
      (effortOpen ? selectedLevel : effortRow).current?.focus()
    }, [effortOpen])
    const row = (label, value, props) => createElement('button', { type: 'button', role: 'menuitem', ...props },
      createElement('span', { className: '_host_cellLabel' }, label),
      createElement('span', { className: '_host_cellValue' }, value),
      createElement('svg', { className: '_host_cellChevron' }))
    return createElement('div', {
      role: 'menu',
      'data-model-menu': '',
      onKeyDown: (event) => { if (event.key === 'Escape') setEffortOpen(false) },
    }, effortOpen
      ? createElement('button', { type: 'button', role: 'menuitemradio', 'aria-checked': 'true', ref: selectedLevel }, 'High')
      : [
        row('模型', 'Model A', { key: 'model' }),
        row('推理等级', 'High', { key: 'effort', ref: effortRow, onClick: () => setEffortOpen(true) }),
        createElement(bridgeEntry.component, { ...bridgeProps, key: 'bridge' }),
      ])
  }
  mount(createElement(HostMenu))
  const nativeRow = () => container.querySelectorAll('[role="menu"] > button[role="menuitem"]')[1]
  assert.equal(nativeRow().hasAttribute('data-model-menu-pane'), false)
  click(nativeRow())
  const selectedLevel = container.querySelector('[role="menuitemradio"][aria-checked="true"]')
  assert.ok(selectedLevel)
  assert.equal(document.activeElement, selectedLevel)
  key(selectedLevel, 'Escape')
  assert.equal(document.activeElement, nativeRow())
  assert.equal(nativeRow().hasAttribute('data-model-menu-pane'), false)
})

await test('根菜单模型行主体打开快捷选择，右侧按钮打开完整弹窗', () => {
  closePicker()
  dismissals.length = 0
  panes.length = 0
  hostCellClicks.length = 0
  mountFreshBridge()
  click(cellValue('model'))
  assert.deepEqual(panes, [{ key: quickEntry.options.key, title: '快捷切换模型' }])
  assert.equal(cell('model').dataset.modelMenuPane, quickEntry.options.key)
  assert.equal(picker.getSnapshot().sessionId, null)
  assert.deepEqual(dismissals, [])
  assert.equal(cell('model').nextElementSibling.firstElementChild, browseAll())
  click(browseAll())
  assert.deepEqual(dismissals, ['dismiss'])
  assert.equal(picker.getSnapshot().sessionId, 'session-1')
  assert.deepEqual(hostCellClicks, [], '宿主那格的下钻必须被拦下')
})

await test('宿主锁定时插件暂停模型选择，推理行仍交给宿主处理', () => {
  closePicker()
  dismissals.length = 0
  panes.length = 0
  hostCellClicks.length = 0
  selections.length = 0
  mountFreshBridge({ ...bridgeProps, locked: true })
  click(cell('model'))
  browseAll().click()
  click(cell('effort').querySelector("span[class*='cellLabel']"))
  assert.equal(picker.getSnapshot().sessionId, null)
  assert.deepEqual(dismissals, [])
  assert.deepEqual(panes, [])
  assert.deepEqual(hostCellClicks, ['effort'])
  assert.deepEqual(selections, [])
})

await test('点菜单里的非菜单项：一概不动', () => {
  mountFreshBridge()
  const plain = document.createElement('div')
  plain.textContent = '团队协作'
  surface.append(plain)
  dismissals.length = 0
  hostCellClicks.length = 0
  click(plain)
  assert.deepEqual(hostCellClicks, [])
  assert.deepEqual(dismissals, [])
  plain.remove()
})

await test('桥本身不画任何可见内容', () => {
  assert.equal(container.textContent, '')
  assert.equal(container.querySelector('span[hidden]') !== null, true, '标记必须留在宿主菜单面板里')
})

await test('快捷列表仅显示当前模型与仍可用的收藏，选中项不重复，选收藏时恢复档位', async () => {
  unmount()
  setState(snapshot())
  dismissals.length = 0
  selections.length = 0
  localStorage.setItem('dsh-model-submenu.favorites', JSON.stringify([
    { provider: 'magpie', model: 'a' },
    { provider: 'a6api', model: 'kimi' },
    { provider: 'offline', model: 'missing' },
  ]))
  localStorage.setItem('dsh-model-submenu.efforts', JSON.stringify([
    { provider: 'a6api', model: 'kimi', effort: 'max' },
  ]))
  try {
    mount(createElement(quickEntry.component, bridgeProps))
    const rows = [...container.querySelectorAll('[role="menuitemradio"]')]
    assert.deepEqual(rows.map((row) => [row.title, row.getAttribute('aria-checked')]), [
      ['Model A', 'true'], ['Kimi K3', 'false'],
    ])
    click(rows[0])
    assert.deepEqual(selections, [])
    key(rows[1], 'Tab')
    await flush()
    assert.deepEqual(selections, [{ provider: 'a6api', model: 'kimi', reasoningEffort: 'max' }])
    assert.deepEqual(dismissals, ['dismiss', 'dismiss'])
  } finally {
    unmount()
    localStorage.removeItem('dsh-model-submenu.favorites')
    localStorage.removeItem('dsh-model-submenu.efforts')
    setState(snapshot())
  }
})

await test('快捷菜单底部按 Tab 打开同一个完整弹窗，提交期间不能打开', () => {
  closePicker()
  dismissals.length = 0
  selections.length = 0
  mount([
    createElement(quickEntry.component, { ...bridgeProps, key: 'quick' }),
    createElement(hostEntry.component, { ...face, key: 'picker' }),
  ])
  const menu = container.querySelector('[role="menu"]')
  const browse = menu.lastElementChild.querySelector('button[aria-haspopup="dialog"]')
  assert.equal(browse?.textContent, '浏览全部模型')
  setState(snapshot({ pending: { provider: 'magpie', model: 'b' } }))
  assert.equal(browse.disabled, true)
  click(browse)
  assert.equal(dialog(), null)
  assert.deepEqual(dismissals, [])
  setState(snapshot())
  key(browse, 'Tab')
  assert.notEqual(dialog(), null)
  assert.deepEqual(dismissals, ['dismiss'])
  assert.deepEqual(selections, [])
  closePicker()
  unmount()
})

await test('store 没指向本会话时弹窗不渲染', () => {
  closePicker()
  unmount()
  mount(createElement(hostEntry.component, face))
  assert.equal(dialog(), null)
})

await test('store 指向本会话时弹窗出现，且读了一次目录', async () => {
  loads.length = 0
  openPicker()
  await flush()
  assert.notEqual(dialog(), null)
  assert.ok(loads.includes('load'), '打开弹窗应当重新读一次目录')
})

await test('Modal 正文后有兄弟元素时，搜索、标签、列表和页脚仍由选择器布局', () => {
  const body = dialog().querySelector('[data-modal-body]')
  const layout = body.querySelector('[class*="pickerBody"]')
  assert.ok(body.nextElementSibling.hasAttribute('data-added-sibling'))
  assert.ok(layout?.parentElement.hasAttribute('data-added-wrapper'))
  assert.ok(layout?.contains(search()))
  assert.ok(layout.contains(dialog().querySelector('[role="tablist"]')))
  const list = dialog().querySelector('[class*="pickerList"]')
  assert.ok(layout.contains(list))
  assert.ok(layout.contains(dialog().querySelector('[class*="pickerFooter"]')))
  const rules = Array.from(document.querySelector(pluginStyle).sheet.cssRules)
  const bodyRule = rules.find((rule) => /pickerContent\s*:has\([^)]*pickerBody/.test(rule.selectorText ?? ''))
  const listRule = rules.find((rule) => rule.selectorText?.endsWith('pickerList'))
  assert.equal(bodyRule?.style.getPropertyValue('flex'), '1')
  assert.equal(listRule?.style.getPropertyValue('overflow-y'), 'auto')
})

await test('弹窗列出全部供应商的模型', () => {
  assert.deepEqual(rowButtons().map((row) => row.getAttribute('title')), ['Model A', 'Model B', 'Model C', 'Kimi K3'])
})

await test('供应商标签页各列各的模型', () => {
  assert.deepEqual(tabs().map((button) => button.textContent), ['全部', 'Magpie', 'A6api'])
  click(tab('A6api'))
  assert.deepEqual(rowButtons().map((row) => row.getAttribute('title')), ['Kimi K3'])
  click(tab('全部'))
})

await test('共享搜索索引同时匹配模型名和供应商名', () => {
  const input = search()
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set
    setter.call(input, 'km a6api')
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
  })
  assert.deepEqual(rowButtons().map((row) => row.getAttribute('title')), ['Kimi K3'])
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set
    setter.call(input, '')
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
  })
})

await test('收藏的模型排在前面并带实心星', () => {
  globalThis.localStorage.setItem('dsh-model-submenu.favorites', JSON.stringify([{ provider: 'magpie', model: 'c' }]))
  unmount()
  mount(createElement(hostEntry.component, face))
  assert.deepEqual(rowButtons().map((row) => row.getAttribute('title')), ['Model C', 'Model A', 'Model B', 'Kimi K3'])
  assert.equal(starOf(rowByName('Model C')).getAttribute('aria-pressed'), 'true')
  const footer = dialog().querySelector('[class*="pickerFooter"]')
  assert.deepEqual([...footer.children].map((item) => item.textContent), ['Esc关闭', '收藏的模型置顶，并加入快捷菜单'])
})

await test('星标是独立控件，点它只改收藏不换模型', async () => {
  selections.length = 0
  click(starOf(rowByName('Model A')))
  await flush()
  assert.deepEqual(selections, [])
  assert.equal(starOf(rowByName('Model A')).getAttribute('aria-pressed'), 'true')
  assert.equal(globalThis.localStorage.getItem('dsh-model-submenu.favorites').includes('"a"'), true)
})

await test('点模型立即提交并关闭弹窗', async () => {
  selections.length = 0
  click(rowByName('Model B'))
  await flush()
  assert.deepEqual(selections, [{ provider: 'magpie', model: 'b' }])
  assert.equal(picker.getSnapshot().sessionId, null)
  assert.equal(dialog(), null)
})

await test('点当前这个模型不提交，只关闭', async () => {
  openPicker()
  await flush()
  selections.length = 0
  click(rowByName('Model B'))
  await flush()
  assert.deepEqual(selections, [])
  assert.equal(dialog(), null)
})

await test('提交被拒时留在弹窗并弹提示', async () => {
  outcomes.push({ ok: false, error: { code: 'session/writer-held', message: 'held' } })
  openPicker()
  await flush()
  click(rowByName('Model A'))
  await flush()
  assert.equal(document.querySelector('[role="status"]')?.textContent, '会话被占用')
  assert.notEqual(dialog(), null, '被拒时弹窗必须留着，好让用户换一个')
  closePicker()
})

await test('旧的选择完成后不会关掉重新打开的弹窗', async () => {
  setState(snapshot())
  unmount()
  let resolveSelection
  const selection = new Promise((resolve) => { resolveSelection = resolve })
  mount(createElement(hostEntry.component, { ...face, select: () => selection }))
  openPicker()
  click(rowByName('Model B'))
  closePicker()
  openPicker()
  resolveSelection({ ok: true, value: undefined })
  await flush()
  assert.equal(picker.getSnapshot().sessionId, 'session-1')
  assert.notEqual(dialog(), null)
  closePicker()
})

await test('选模型时恢复该模型上次用的思考等级', async () => {
  globalThis.localStorage.setItem('dsh-model-submenu.efforts', JSON.stringify([{ provider: 'magpie', model: 'b', effort: 'max' }]))
  setState(snapshot())
  unmount()
  mount(createElement(hostEntry.component, face))
  openPicker()
  await flush()
  selections.length = 0
  click(rowByName('Model B'))
  await flush()
  assert.deepEqual(selections, [{ provider: 'magpie', model: 'b', reasoningEffort: 'max' }])
})

await test('记住的档位不在该模型的可选档里时不强塞', async () => {
  globalThis.localStorage.setItem('dsh-model-submenu.efforts', JSON.stringify([{ provider: 'magpie', model: 'c', effort: 'max' }]))
  setState(snapshot())
  unmount()
  mount(createElement(hostEntry.component, face))
  openPicker()
  await flush()
  selections.length = 0
  click(rowByName('Model C'))
  await flush()
  assert.deepEqual(selections, [{ provider: 'magpie', model: 'c' }], 'Model C 不声明思考等级，不该带档位')
})

await test('宿主菜单改的思考等级也记进记忆（写入链，不只是读取）', async () => {
  globalThis.localStorage.removeItem('dsh-model-submenu.efforts')
  setState(snapshot())
  unmount()
  mount(createElement(hostEntry.component, face))
  await flush()
  setState(snapshot({ current: { provider: 'magpie', model: 'a', reasoningEffort: 'max' } }))
  await flush()
  const stored = JSON.parse(globalThis.localStorage.getItem('dsh-model-submenu.efforts'))
  assert.deepEqual(stored, [{ provider: 'magpie', model: 'a', effort: 'max' }])
})

await test('同一个选中态重复到达时不重复写记忆', async () => {
  const before = globalThis.localStorage.getItem('dsh-model-submenu.efforts')
  setState(snapshot({ current: { provider: 'magpie', model: 'a', reasoningEffort: 'max' } }))
  await flush()
  assert.equal(globalThis.localStorage.getItem('dsh-model-submenu.efforts'), before)
})

await test('加载中在弹窗里写一行文字', async () => {
  setState(snapshot({ status: 'loading' }))
  openPicker()
  await flush()
  assert.ok(dialog().textContent.includes('正在加载模型…'), dialog()?.textContent)
  closePicker()
})

await test('供应商加载失败时写一行并带重新加载', async () => {
  setState(snapshot({ status: 'ready', failures: [{ id: 'a6api', name: 'A6api', message: 'timeout' }] }))
  openPicker()
  await flush()
  assert.ok(dialog().textContent.includes('A6api 加载失败：timeout'), dialog()?.textContent)
  const before = loads.length
  click([...dialog().querySelectorAll('button')].find((button) => button.textContent === '重新加载'))
  assert.ok(loads.length > before)
  closePicker()
})

await test('会话不可选时整块不渲染', () => {
  openPicker()
  unmount()
  mount(createElement(hostEntry.component, { ...face, available: false }))
  assert.equal(dialog(), null)
})

await test('关闭按钮把 store 清空', async () => {
  openPicker()
  unmount()
  mount(createElement(hostEntry.component, face))
  await flush()
  click(dialog().querySelector('button[aria-label="关闭"]'))
  await flush()
  assert.equal(picker.getSnapshot().sessionId, null)
  assert.equal(dialog(), null)
})

await test('当前模型缺失时工具栏入口打开同一个弹窗', async () => {
  unmount()
  closePicker()
  setState(snapshot({ current: null }))
  mount([
    createElement(fallbackEntry.component, { ...face, key: 'fallback' }),
    createElement(hostEntry.component, { ...face, key: 'picker' }),
  ])
  const fallback = () => container.querySelector('button[aria-haspopup="dialog"]')
  assert.equal(fallback()?.textContent, '浏览模型')
  click(fallback())
  await flush()
  assert.notEqual(dialog(), null)
  search().focus()
  assert.equal(document.activeElement, search())
  click(dialog().querySelector('button[aria-label="关闭"]'))
  assert.equal(dialog(), null)
  assert.equal(document.activeElement, fallback())
  setState(snapshot({ current: { provider: 'missing-provider', model: 'a' } }))
  assert.ok(fallback())
  setState(snapshot({ current: { provider: 'magpie', model: 'missing-model' } }))
  assert.ok(fallback())
  setState(snapshot({ current: null, pending: { provider: 'magpie', model: 'a' } }))
  assert.equal(fallback()?.disabled, true)
  setState(snapshot())
  assert.equal(fallback(), null)
})

await test('样式随客户端启用和停用，清理仅移除该次启用的样式', () => {
  assert.equal(document.querySelectorAll(pluginStyle).length, 1)
  const first = document.querySelector(pluginStyle)
  assert.ok(first?.textContent.includes('pickerContent'))
  const disposeFirst = disposers.get('dsh-model-submenu: styles')
  exported.apply(ctx)
  const next = document.querySelectorAll(pluginStyle)[1]
  assert.ok(next instanceof dom.window.HTMLStyleElement)
  disposeFirst()
  assert.equal(document.querySelector(pluginStyle), next)
  disposers.get('dsh-model-submenu: styles')()
  assert.equal(document.querySelectorAll(pluginStyle).length, 0)
  exported.apply(ctx)
  assert.equal(document.querySelectorAll(pluginStyle).length, 1)
  disposers.get('dsh-model-submenu: styles')()
})

unmount()
console.log(`\nrender: ${passed}/${total} passed`)
process.exit(passed === total ? 0 : 1)
