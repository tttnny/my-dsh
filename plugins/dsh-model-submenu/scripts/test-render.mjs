import assert from 'node:assert/strict'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { JSDOM } from 'jsdom'
import { installDom, loadClientBundle, primitivesStub } from '../../../tools/lib/dom-harness.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

const dom = installDom(JSDOM, { storage: true, raf: true })
const { createElement, act } = await import('react')
const { createRoot } = await import('react-dom/client')

const primitives = primitivesStub({
  Modal: ({ open, onClose, closeLabel, contentClassName, children }) => open
    ? createElement('div', { role: 'dialog' },
      createElement('div', { className: contentClassName },
        createElement('div', { 'data-modal-header': '' },
          createElement('button', { type: 'button', 'aria-label': closeLabel, onClick: onClose }, '×')),
        createElement('div', { 'data-modal-body': '' }, children),
        createElement('div', { 'data-added-sibling': '' })))
    : null,
  Button: ({ variant, size, ...props }) => createElement('button', { type: 'button', ...props }),
  Input: ({ icon, className, ...rest }) => createElement('input', { ...rest, className }),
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
const optionEntry = registrations.find((entry) => entry.options.name === 'conversation.input.model.options')
const quickEntry = registrations.find((entry) => entry.options.key === 'lynn-quick-models')
const hostEntry = registrations.find((entry) => entry.options.id === 'model-picker')
const fallbackEntry = registrations.find((entry) => entry.options.name === 'conversation.input.right')
assert.ok(optionEntry !== undefined, '快捷切换模型菜单项没有注册')
assert.ok(quickEntry !== undefined, '快捷选择详情页没有注册')
assert.ok(hostEntry !== undefined, '浮层弹窗没有注册')
assert.equal(fallbackEntry, undefined, '工具栏兜底入口不再注册')
assert.equal(registrations.some((entry) => entry.options.id === 'model-picker-fallback'), false)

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
let currentFacts = unknownFacts
const factListeners = new Set()
const factsSource = {
  getSnapshot: () => currentFacts,
  subscribe: (fn) => { factListeners.add(fn); return () => { factListeners.delete(fn) } },
  refresh: () => { factsRefreshes += 1 },
}
let factsRefreshes = 0
const setFacts = (next) => {
  currentFacts = next
  act(() => { for (const listener of [...factListeners]) listener() })
}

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
  'picker.showMore': '显示更多',
  'picker.hintFavorites': '收藏的模型置顶，并加入快捷菜单',
  'picker.recent': '最近使用',
  'picker.favorites': '收藏',
  'picker.cleanupStale': '清理失效记录（{count}）',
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
  factsSource,
  resolveText: (text) => (typeof text === 'string' ? text : (text.zh ?? text.en)),
  t,
}

let container
let viewRoot

function mount(element) {
  container = document.createElement('div')
  document.body.append(container)
  viewRoot = createRoot(container)
  act(() => { viewRoot.render(element) })
}

function unmount() {
  if (viewRoot !== undefined) act(() => { viewRoot.unmount() })
  viewRoot = undefined
  container?.remove()
  container = undefined
}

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
const settle = (ms) => act(async () => { await new Promise((resolve) => { setTimeout(resolve, ms) }) })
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

const menuProps = {
  ...face,
  locked: false,
  dismiss: () => { dismissals.push('dismiss') },
  openPane: (pane) => { panes.push(pane) },
  reportFailure: () => {},
}

const fallbackOption = () => [...container.querySelectorAll('button[role="menuitem"]')]
  .find((button) => button.textContent === '快捷切换模型')
const browseAll = () => container.querySelector('button[aria-label="浏览全部模型"]')

function nativeRow(name, label, onClick) {
  return createElement('button', {
    type: 'button', role: 'menuitem', 'data-native': name, onClick,
  }, createElement('span', { className: '_host_cellLabel' }, label),
  createElement('span', { className: '_host_cellValue' }, name.startsWith('model')
    ? createElement('span', { 'data-provider-id': 'magpie', 'data-model-id': 'a' }, 'Current')
    : 'Current'),
  createElement('svg', { className: '_host_cellChevron' }))
}

await test('默认接管原生模型行：点击进入快捷选择，不渲染 modelBrowse 按钮，推理行保留原生动作', () => {
  panes.length = 0
  dismissals.length = 0
  closePicker()
  const nativeActions = []
  mount(createElement('div', { role: 'menu', 'data-model-menu': '' },
    nativeRow('effort', '推理等级', () => nativeActions.push('effort')),
    nativeRow('model', '模型', () => nativeActions.push('model')),
    createElement(optionEntry.component, menuProps)))
  const model = container.querySelector('[data-native="model"]')
  assert.equal(model.dataset.modelMenuPane, quickEntry.options.key)
  assert.equal(model.getAttribute('aria-haspopup'), 'menu')
  assert.equal(fallbackOption(), undefined)
  assert.equal(browseAll(), null, '不再往官方模型行右端渲染 modelBrowse 小箭头按钮')
  assert.equal(container.querySelector('[class*="modelBrowse"]'), null)
  assert.equal(container.querySelectorAll('button[role="menuitem"]').length, 2, '菜单内只有模型和推理两行按钮')
  const rules = Array.from(document.querySelector(pluginStyle).sheet.cssRules)
  assert.equal(rules.some((rule) => /modelBrowse|--dsh-quick-model-row/.test(rule.cssText)), false, 'modelBrowse 与 anchor 覆盖样式已清理')
  const modelClick = click(model)
  assert.equal(modelClick.defaultPrevented, true)
  assert.deepEqual(nativeActions, [])
  assert.deepEqual(panes, [{ key: quickEntry.options.key, title: '快捷切换模型' }])
  assert.deepEqual(dismissals, [])
  assert.equal(picker.getSnapshot().sessionId, null, '点击模型行只进入快捷面板，不打开大弹窗')
  click(container.querySelector('[data-native="effort"]'))
  assert.deepEqual(nativeActions, ['effort'])
  unmount()
  assert.equal(model.hasAttribute('data-model-menu-pane'), false)
  assert.equal(model.hasAttribute('aria-haspopup'), false)
  assert.equal(click(model).defaultPrevented, false)
})

await test('挂载时序里原生模型行稍后才出现时重试接管，不闪现独立入口', async () => {
  panes.length = 0
  const nativeActions = []
  mount(createElement('div', { role: 'menu', 'data-model-menu': '' },
    nativeRow('effort', '推理等级', () => nativeActions.push('effort')),
    createElement(optionEntry.component, menuProps)))
  const menu = container.querySelector('[data-model-menu]')
  assert.equal(fallbackOption(), undefined, '等待窗口内不应退化')
  const model = document.createElement('button')
  model.type = 'button'
  model.setAttribute('role', 'menuitem')
  model.dataset.native = 'model'
  model.innerHTML = '<span class="_host_cellLabel">模型</span><span class="_host_cellValue">'
    + '<span data-provider-id="magpie" data-model-id="a">Current</span></span>'
    + '<svg class="_host_cellChevron"></svg>'
  act(() => { menu.insertBefore(model, menu.querySelector('[data-native="effort"]')) })
  await flush()
  assert.equal(model.dataset.modelMenuPane, quickEntry.options.key)
  assert.equal(model.getAttribute('aria-haspopup'), 'menu')
  assert.equal(fallbackOption(), undefined)
  assert.equal(browseAll(), null)
  click(model)
  assert.deepEqual(panes, [{ key: quickEntry.options.key, title: '快捷切换模型' }])
  click(container.querySelector('[data-native="effort"]'))
  assert.deepEqual(nativeActions, ['effort'])
  await settle(160)
  assert.equal(fallbackOption(), undefined, '接管成功后等待窗口结束也不回退')
  assert.equal(model.dataset.modelMenuPane, quickEntry.options.key)
  unmount()
  assert.equal(model.hasAttribute('data-model-menu-pane'), false)
  assert.equal(model.hasAttribute('aria-haspopup'), false)
})

await test('宿主结构不符合预期时短暂重试后才回退独立快捷入口', async () => {
  panes.length = 0
  const nativeActions = []
  mount(createElement('div', { role: 'menu', 'data-model-menu': '' },
    createElement('button', { role: 'menuitem', 'data-native': 'model', onClick: () => nativeActions.push('model') }, '模型'),
    createElement(optionEntry.component, menuProps)))
  assert.equal(fallbackOption(), undefined, '重试窗口内先不退化')
  assert.equal(container.querySelector('[data-native="model"]').hasAttribute('data-model-menu-pane'), false)
  await settle(160)
  const option = fallbackOption()
  assert.ok(option, '重试窗口结束后应显示独立入口')
  assert.equal(option.dataset.modelMenuPane, quickEntry.options.key)
  assert.equal(option.getAttribute('aria-haspopup'), 'menu')
  assert.equal(option.closest('[data-native]'), null)
  assert.equal(browseAll(), null)
  click(container.querySelector('[data-native="model"]'))
  assert.deepEqual(nativeActions, ['model'])
  assert.deepEqual(panes, [])
  click(option)
  assert.deepEqual(panes, [{ key: quickEntry.options.key, title: '快捷切换模型' }])
  unmount()
})

await test('存在多个候选模型行时不接管，回退独立入口', async () => {
  panes.length = 0
  const nativeActions = []
  mount(createElement('div', { role: 'menu', 'data-model-menu': '' },
    nativeRow('model-a', '模型', () => nativeActions.push('a')),
    nativeRow('model-b', '模型', () => nativeActions.push('b')),
    createElement(optionEntry.component, menuProps)))
  await settle(160)
  assert.ok(fallbackOption())
  const rows = [...container.querySelectorAll('button[data-native^="model-"]')]
  assert.equal(rows.length, 2)
  assert.ok(rows.every((row) => !row.hasAttribute('data-model-menu-pane')))
  click(rows[0])
  assert.deepEqual(nativeActions, ['a'])
  unmount()
})

await test('接管安装抛异常时撤销已改属性并立即回退独立入口', () => {
  const prototype = dom.window.HTMLButtonElement.prototype
  const original = prototype.setAttribute
  prototype.setAttribute = function (name, value) {
    if (this.dataset.native === 'model' && name === 'aria-haspopup') throw new Error('host rejects override')
    return original.call(this, name, value)
  }
  let nativeClicks = 0
  try {
    mount(createElement('div', { role: 'menu', 'data-model-menu': '' },
      nativeRow('model', '模型', () => { nativeClicks += 1 }),
      createElement(optionEntry.component, menuProps)))
    const model = container.querySelector('[data-native="model"]')
    assert.equal(model.hasAttribute('data-model-menu-pane'), false)
    assert.equal(model.hasAttribute('aria-haspopup'), false)
    assert.equal(container.querySelector('[data-model-menu]').children.length, 3)
    assert.equal(fallbackOption()?.textContent, '快捷切换模型')
    assert.equal(browseAll(), null)
    click(model)
    assert.equal(nativeClicks, 1)
  } finally {
    delete prototype.setAttribute
    unmount()
  }
})

await test('宿主锁定或目录保存中时接管入口不打开且不出现 modelBrowse 按钮，子代理会话不渲染', () => {
  panes.length = 0
  closePicker()
  const nativeActions = []
  const menu = (extra) => createElement('div', { role: 'menu', 'data-model-menu': '' },
    nativeRow('effort', '推理等级', () => nativeActions.push('effort')),
    nativeRow('model', '模型', () => nativeActions.push('model')),
    createElement(optionEntry.component, extra))
  mount(menu({ ...menuProps, locked: true }))
  click(container.querySelector('[data-native="model"]'))
  assert.deepEqual(panes, [])
  assert.deepEqual(nativeActions, [])
  assert.equal(browseAll(), null)
  unmount()
  mount(menu(menuProps))
  setState(snapshot({ pending: { provider: 'magpie', model: 'b' } }))
  click(container.querySelector('[data-native="model"]'))
  assert.deepEqual(panes, [])
  assert.equal(browseAll(), null)
  setState(snapshot())
  assert.equal(browseAll(), null)
  click(container.querySelector('[data-native="model"]'))
  assert.deepEqual(panes, [{ key: quickEntry.options.key, title: '快捷切换模型' }])
  unmount()
  mount(createElement(optionEntry.component, { ...menuProps, available: false }))
  assert.equal(container.querySelector('button[role="menuitem"]'), null)
  unmount()
})

await test('升级前的收藏仍可读取，当前模型不重复且选收藏时恢复档位', async () => {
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
  localStorage.removeItem('dsh-model-submenu.recent')
  try {
    mount(createElement(quickEntry.component, menuProps))
    const rows = [...container.querySelectorAll('[role="menuitemradio"]')]
    assert.deepEqual(rows.map((row) => [row.title, row.getAttribute('aria-checked')]), [
      ['Model A', 'true'], ['Kimi K3', 'false'],
    ])
    assert.equal(document.activeElement, rows[0])
    click(rows[0])
    assert.deepEqual(selections, [])
    key(rows[1], 'Tab')
    await flush()
    assert.deepEqual(selections, [{ provider: 'a6api', model: 'kimi', reasoningEffort: 'max' }])
    assert.deepEqual(dismissals, ['dismiss', 'dismiss'])
    assert.deepEqual(JSON.parse(localStorage.getItem('dsh-model-submenu.recent')), [
      { provider: 'a6api', model: 'kimi' },
    ])
    assert.deepEqual(JSON.parse(localStorage.getItem('dsh-model-submenu.efforts')), [
      { provider: 'a6api', model: 'kimi', effort: 'max' },
    ])
  } finally {
    unmount()
    localStorage.removeItem('dsh-model-submenu.favorites')
    localStorage.removeItem('dsh-model-submenu.efforts')
    localStorage.removeItem('dsh-model-submenu.recent')
    setState(snapshot())
  }
})

await test('目录更新移除模型后，旧选择与收藏不出现在快捷列表或完整目录中', async () => {
  const favorites = '[{"provider":"magpie","model":"a"},{"provider":"magpie","model":"b"},{"provider":"a6api","model":"kimi"}]'
  localStorage.setItem('dsh-model-submenu.favorites', favorites)
  try {
    const before = snapshot()
    const after = { ...before, groups: [
      { ...before.groups[0], models: before.groups[0].models.filter((model) => model.id === 'c') },
      before.groups[1],
    ] }
    setState(before)
    mount([
      createElement(quickEntry.component, { ...menuProps, key: 'quick' }),
      createElement(hostEntry.component, { ...face, key: 'picker' }),
    ])
    const quickRows = () => [...container.querySelectorAll('[role="menuitemradio"]')]
    assert.deepEqual(quickRows().map((row) => row.title), ['Model A', 'Model B', 'Kimi K3'])
    setState(after)
    assert.deepEqual(quickRows().map((row) => [row.title, row.getAttribute('aria-checked')]), [['Kimi K3', 'false']])
    assert.equal([...container.querySelectorAll('button')].some((button) => button.textContent === '浏览模型'), false)
    openPicker()
    await flush()
    assert.deepEqual(rowButtons().map((row) => row.title), ['Kimi K3', 'Model C'])
    assert.equal(starOf(rowByName('Kimi K3')).getAttribute('aria-pressed'), 'true')
    assert.equal(localStorage.getItem('dsh-model-submenu.favorites'), favorites)
  } finally {
    closePicker()
    unmount()
    localStorage.removeItem('dsh-model-submenu.favorites')
    setState(snapshot())
  }
})

await test('快捷切换失败交给宿主提示，二级菜单保持打开', async () => {
  const failures = []
  dismissals.length = 0
  localStorage.setItem('dsh-model-submenu.favorites', '[{"provider":"magpie","model":"b"}]')
  outcomes.push({ ok: false, error: { code: 'session/writer-held', message: 'held' } })
  try {
    mount(createElement(quickEntry.component, { ...menuProps, reportFailure: (text) => failures.push(text) }))
    const favorite = container.querySelector('button[title="Model B"]')
    click(favorite)
    await flush()
    assert.deepEqual(failures, ['会话被占用'])
    assert.deepEqual(dismissals, [])
    assert.equal(favorite.isConnected, true)
    assert.equal(favorite.getAttribute('aria-checked'), 'false')
  } finally {
    unmount()
    localStorage.removeItem('dsh-model-submenu.favorites')
  }
})

await test('快捷选择器区分加载中、加载失败、供应商失败与空目录，并可重试', async () => {
  unmount()
  closePicker()
  localStorage.removeItem('dsh-model-submenu.favorites')
  localStorage.removeItem('dsh-model-submenu.recent')
  localStorage.removeItem('dsh-model-submenu.efforts')
  loads.length = 0
  try {
    mount(createElement(quickEntry.component, menuProps))
    setState(snapshot({ groups: [], current: null, status: 'loading' }))
    assert.ok(container.textContent.includes('正在加载模型…'))
    assert.equal(container.textContent.includes('没有可用的模型'), false)
    setState(snapshot({ groups: [], current: null, status: 'error', error: 'offline' }))
    assert.ok(container.textContent.includes('模型列表加载失败：offline'))
    assert.equal(container.textContent.includes('没有可用的模型'), false)
    const retry = [...container.querySelectorAll('button')].find((button) => button.textContent === '重新加载')
    assert.ok(retry, '失败态必须有重新加载按钮')
    const before = loads.length
    click(retry)
    assert.ok(loads.length > before, '重试应重新加载目录')
    setState(snapshot({
      groups: [], current: null, status: 'ready',
      failures: [{ id: 'a6api', name: 'A6api', message: 'timeout' }],
    }))
    assert.ok(container.textContent.includes('A6api 加载失败：timeout'))
    assert.equal(container.textContent.includes('没有可用的模型'), false)
    setState(snapshot({ groups: [], current: null, status: 'ready', failures: [] }))
    assert.ok(container.textContent.includes('没有可用的模型'))
  } finally {
    unmount()
    setState(snapshot())
  }
})

await test('快捷菜单底部按 Tab 打开同一个完整弹窗，提交期间不能打开', () => {
  closePicker()
  dismissals.length = 0
  selections.length = 0
  mount([
    createElement(quickEntry.component, { ...menuProps, key: 'quick' }),
    createElement(hostEntry.component, { ...face, key: 'picker' }),
  ])
  const menu = container.querySelector('[role="menu"]')
  const browse = menu.lastElementChild.querySelector('button[aria-haspopup="dialog"]')
  assert.equal(browse?.textContent, '浏览全部模型')
  setState(snapshot({ pending: { provider: 'magpie', model: 'b' } }))
  assert.equal(browse.disabled, true)
  click(browse)
  const current = menu.querySelector('button[aria-checked="true"]')
  assert.equal(current.getAttribute('aria-disabled'), 'true')
  click(current)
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
  assert.ok(body.previousElementSibling.hasAttribute('data-modal-header'))
  assert.equal(layout?.parentElement, body)
  assert.ok(layout?.contains(search()))
  assert.ok(layout.contains(dialog().querySelector('[role="tablist"]')))
  const list = dialog().querySelector('[class*="pickerList"]')
  assert.ok(layout.contains(list))
  assert.ok(layout.contains(dialog().querySelector('[class*="pickerFooter"]')))
  const rules = Array.from(document.querySelector(pluginStyle).sheet.cssRules)
  const bodyHasRules = rules.filter((rule) => /pickerContent>div:has\(>[^)]*pickerBody\)/.test(rule.selectorText ?? ''))
  const bodyReset = bodyHasRules.find((rule) => rule.style.getPropertyValue('padding') !== '')
  const bodyFlex = bodyHasRules.find((rule) => rule.style.getPropertyValue('flex') !== '')
  assert.equal(bodyReset?.style.getPropertyValue('padding'), '0')
  assert.equal(bodyReset?.style.getPropertyValue('margin-top'), '0')
  assert.equal(bodyFlex?.style.getPropertyValue('flex'), '1')
  assert.ok(['0', '0px'].includes(bodyFlex?.style.getPropertyValue('min-height')))
  const styleOf = (suffix, prop) => rules.find((rule) => rule.selectorText?.endsWith(suffix) && rule.style.getPropertyValue(prop) !== '')?.style
  assert.equal(styleOf('pickerSearch', 'padding')?.getPropertyValue('padding'), '0 24px 12px')
  assert.equal(styleOf('pickerSearchInput', 'width')?.getPropertyValue('width'), '100%')
  assert.equal(styleOf('pickerTabs', 'padding')?.getPropertyValue('padding'), '0 14px')
  assert.ok(styleOf('pickerTabs', 'border-bottom')?.getPropertyValue('border-bottom'))
  assert.equal(styleOf('pickerTab', 'padding')?.getPropertyValue('padding'), '6px 10px')
  assert.equal(styleOf('pickerFooter', 'padding')?.getPropertyValue('padding'), '10px 24px')
  assert.ok(styleOf('pickerFooter', 'border-top')?.getPropertyValue('border-top'))
  assert.equal(styleOf('rowPick', 'min-height')?.getPropertyValue('min-height'), '38px')
  assert.equal(styleOf('rowPick', 'padding')?.getPropertyValue('padding'), '4px 8px')
  assert.equal(styleOf('rowName', 'font-size')?.getPropertyValue('font-size'), '13px')
  assert.equal(styleOf('rowName', 'line-height')?.getPropertyValue('line-height'), '18px')
  assert.equal(styleOf('rowMeta', 'font-size')?.getPropertyValue('font-size'), '12px')
  assert.equal(styleOf('rowMeta', 'line-height')?.getPropertyValue('line-height'), '16px')
  assert.equal(Number(styleOf('starButton', 'opacity')?.getPropertyValue('opacity')), 0.45)
  const listRule = rules.find((rule) => rule.selectorText?.endsWith('pickerList'))
  assert.equal(listRule?.style.getPropertyValue('overflow-y'), 'auto')
  assert.equal(listRule?.style.getPropertyValue('padding'), '8px 24px')
})

await test('弹窗列出全部供应商的模型', () => {
  assert.deepEqual(rowButtons().map((row) => row.getAttribute('title')), ['Model A', 'Model B', 'Model C', 'Kimi K3'])
})

await test('模型名与 badge 位于同一横向首行，meta 在其下方', () => {
  const base = snapshot()
  setState({
    ...base,
    groups: [
      {
        ...base.groups[0],
        models: base.groups[0].models.map((model) => model.id === 'a'
          ? { ...model, badge: { tone: 'info', text: '1214' } }
          : model),
      },
      base.groups[1],
    ],
  })
  try {
    const row = rowByName('Model A')
    const badge = [...row.querySelectorAll('span')].find((span) => span.textContent === '1214')
    assert.ok(badge, 'badge 应渲染在模型行中')
    const name = [...row.querySelectorAll('span')].find((span) => span.textContent === 'Model A')
    assert.ok(name)
    assert.equal(name.parentElement, badge.parentElement, '模型名与 badge 应共用首行容器')
    const meta = row.querySelector('[class*="rowMeta"]')
    assert.ok(meta)
    assert.equal(meta.parentElement, name.parentElement.parentElement, 'meta 应在首行容器下方的第二行')
    assert.equal(row.getAttribute('title'), 'Model A')
    const rules = Array.from(document.querySelector(pluginStyle).sheet.cssRules)
    const headRule = rules.find((rule) => rule.selectorText?.endsWith('rowHead'))
    const badgeRule = rules.find((rule) => rule.selectorText?.endsWith('rowBadge'))
    assert.equal(headRule?.style.getPropertyValue('display'), 'flex')
    assert.equal(headRule?.style.getPropertyValue('align-items'), 'center')
    assert.equal(badgeRule?.style.getPropertyValue('flex'), 'none')
    assert.equal(rules.some((rule) => /hoverContent|data-model-hovercard/.test(rule.cssText)), false,
      '模型行不应再有任何完整信息悬停层样式')
    assert.equal(dialog().querySelectorAll('[data-hovercard], [data-model-hovercard]').length, 0)
  } finally {
    setState(snapshot())
  }
})

await test('供应商标签页各列各的模型', () => {
  assert.deepEqual(tabs().map((button) => button.textContent), ['全部', 'Magpie', 'A6api'])
  click(tab('A6api'))
  assert.deepEqual(rowButtons().map((row) => row.getAttribute('title')), ['Kimi K3'])
  click(tab('全部'))
})

await test('供应商标签页用 roving tabindex，方向键/Home/End 切页并关联 tabpanel', () => {
  const all = tab('全部')
  const magpie = tab('Magpie')
  const a6api = tab('A6api')
  assert.deepEqual(tabs().map((button) => button.tabIndex), [0, -1, -1])
  assert.equal(all.getAttribute('aria-selected'), 'true')
  const panel = () => dialog().querySelector('[role="tabpanel"]')
  assert.ok(panel(), '列表必须是带角色与标签关联的 tabpanel')
  assert.equal(panel().getAttribute('aria-labelledby'), all.id)
  assert.equal(panel().id, all.getAttribute('aria-controls'))
  all.focus()
  key(all, 'ArrowRight')
  assert.equal(document.activeElement, magpie)
  assert.equal(magpie.getAttribute('aria-selected'), 'true')
  assert.deepEqual(tabs().map((button) => button.tabIndex), [-1, 0, -1])
  assert.equal(panel().getAttribute('aria-labelledby'), magpie.id)
  assert.deepEqual(rowButtons().map((row) => row.getAttribute('title')), ['Model A', 'Model B', 'Model C'])
  key(magpie, 'End')
  assert.equal(document.activeElement, a6api)
  assert.equal(a6api.getAttribute('aria-selected'), 'true')
  key(a6api, 'Home')
  assert.equal(document.activeElement, all)
  assert.equal(all.getAttribute('aria-selected'), 'true')
  key(all, 'ArrowLeft')
  assert.equal(document.activeElement, a6api)
  key(a6api, 'ArrowRight')
  assert.equal(document.activeElement, all)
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
  assert.deepEqual([...footer.children].map((item) => item.textContent), ['收藏的模型置顶，并加入快捷菜单'])
  assert.equal(dialog().querySelector('[class*="footerHint"]'), null)
  assert.equal(dialog().textContent.includes('Esc'), false)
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
  assert.deepEqual(JSON.parse(localStorage.getItem('dsh-model-submenu.recent'))?.[0], {
    provider: 'magpie', model: 'b',
  })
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

await test('工具栏不再渲染兜底浏览模型按钮，弹窗打开时才刷新 facts 而快捷面板不触发', async () => {
  unmount()
  closePicker()
  factsRefreshes = 0
  setState(snapshot({ current: null }))
  mount([
    createElement(quickEntry.component, { ...menuProps, key: 'quick' }),
    createElement(hostEntry.component, { ...face, key: 'picker' }),
  ])
  await flush()
  assert.equal(container.querySelector('button[aria-haspopup="dialog"][class*="toolbar"]'), null)
  assert.equal([...container.querySelectorAll('button')].some((button) => button.textContent === '浏览模型'), false)
  assert.equal(factsRefreshes, 0, '仅挂载快捷面板与宿主弹窗组件但未打开大弹窗时不拉 facts')
  click(container.querySelector('.quickFooter button, [class*="quickFooter"] button'))
  await flush()
  assert.notEqual(dialog(), null)
  assert.ok(factsRefreshes >= 1, '打开大弹窗时触发 facts.refresh()')
  click(dialog().querySelector('button[aria-label="关闭"]'))
  assert.equal(dialog(), null)
  setState(snapshot({ current: { provider: 'missing-provider', model: 'a' } }))
  setState(snapshot())
})

await test('仅在目录 ready、无整体错误且无供应商失败时显示清理失效记录（N）', async () => {
  localStorage.setItem('dsh-model-submenu.favorites', JSON.stringify([
    { provider: 'magpie', model: 'a' },
    { provider: 'offline', model: 'missing' },
  ]))
  localStorage.setItem('dsh-model-submenu.efforts', JSON.stringify([
    { provider: 'magpie', model: 'b', effort: 'high' },
    { provider: 'ghost', model: 'x', effort: 'max' },
  ]))
  localStorage.setItem('dsh-model-submenu.recent', JSON.stringify([
    { provider: 'magpie', model: 'a' },
    { provider: 'offline', model: 'gone' },
  ]))
  unmount()
  closePicker()
  try {
    setState(snapshot({ status: 'loading' }))
    mount(createElement(hostEntry.component, face))
    openPicker()
    await flush()
    const cleanup = () => [...(dialog()?.querySelector('[class*="pickerFooter"]')?.querySelectorAll('button') ?? [])]
      .find((button) => button.textContent.includes('清理失效记录'))
    assert.equal(cleanup(), undefined)
    setState(snapshot({ status: 'error', error: 'offline' }))
    assert.equal(cleanup(), undefined)
    setState(snapshot({ status: 'ready', error: null, failures: [{ id: 'offline', name: 'Offline', message: 'timeout' }] }))
    assert.equal(cleanup(), undefined, '有供应商局部失败时即使有失效项也不渲染清理按钮')
    assert.equal(JSON.parse(localStorage.getItem('dsh-model-submenu.favorites')).length, 2, '未点击时记录保持不变')
    setState(snapshot({ failures: [] }))
    assert.equal(cleanup()?.textContent, '清理失效记录（3）', 'offline 恢复（不在 failures）后可安全清理全部 3 条失效项')
    setState(snapshot({ failures: [{ id: 'offline', name: 'Offline', message: 'timeout' }] }))
    assert.equal(cleanup(), undefined, '供应商再次失败时不显示清理按钮')
    setState(snapshot())
    assert.equal(cleanup()?.textContent, '清理失效记录（3）')
    assert.equal(JSON.parse(localStorage.getItem('dsh-model-submenu.favorites')).length, 2)
    assert.equal(JSON.parse(localStorage.getItem('dsh-model-submenu.efforts')).length, 2)
    assert.equal(JSON.parse(localStorage.getItem('dsh-model-submenu.recent')).length, 2)
    click(cleanup())
    await flush()
    assert.deepEqual(JSON.parse(localStorage.getItem('dsh-model-submenu.favorites')), [
      { provider: 'magpie', model: 'a' },
    ])
    assert.deepEqual(JSON.parse(localStorage.getItem('dsh-model-submenu.efforts')), [
      { provider: 'magpie', model: 'b', effort: 'high' },
    ])
    assert.deepEqual(JSON.parse(localStorage.getItem('dsh-model-submenu.recent')), [
      { provider: 'magpie', model: 'a' },
    ])
    assert.equal(cleanup(), undefined)
  } finally {
    closePicker()
    unmount()
    localStorage.removeItem('dsh-model-submenu.favorites')
    localStorage.removeItem('dsh-model-submenu.efforts')
    localStorage.removeItem('dsh-model-submenu.recent')
    setState(snapshot())
  }
})

await test('最近使用分组过滤当前、收藏和目录外记录，且不重复', () => {
  localStorage.setItem('dsh-model-submenu.favorites', JSON.stringify([{ provider: 'magpie', model: 'b' }]))
  localStorage.setItem('dsh-model-submenu.recent', JSON.stringify([
    { provider: 'a6api', model: 'kimi' },
    { provider: 'magpie', model: 'b' },
    { provider: 'magpie', model: 'a' },
    { provider: 'offline', model: 'missing' },
  ]))
  localStorage.removeItem('dsh-model-submenu.efforts')
  unmount()
  closePicker()
  setState(snapshot())
  try {
    mount(createElement(quickEntry.component, menuProps))
    const groups = [...container.querySelectorAll('[role="group"]')]
    assert.deepEqual(groups.map((group) => group.getAttribute('aria-label')), ['收藏', '最近使用', 'Magpie'])
    const recentButtons = [...groups[0].querySelectorAll('[role="menuitemradio"]')]
    assert.deepEqual(recentButtons.map((button) => button.title), ['Model B'])
    assert.deepEqual([...container.querySelectorAll('[role="menuitemradio"]')].map((button) => button.title), [
      'Model B', 'Kimi K3', 'Model A',
    ])
    assert.equal(recentButtons[0].getAttribute('aria-checked'), 'false')
    assert.equal(groups[0].querySelector('[class*="quickProvider"]')?.textContent, 'Magpie')
    assert.equal(groups[1].querySelector('[class*="quickProvider"]')?.textContent, 'A6api')
    assert.equal(groups[2].querySelector('[class*="quickProvider"]'), null, '供应商分组内不重复显示供应商名')
  } finally {
    unmount()
    localStorage.removeItem('dsh-model-submenu.favorites')
    localStorage.removeItem('dsh-model-submenu.recent')
    localStorage.removeItem('dsh-model-submenu.efforts')
    setState(snapshot())
  }
})

await test('快捷面板顶部集中收藏组，收藏/最近/当前模型互不重复，收藏为空不渲染该组', () => {
  localStorage.setItem('dsh-model-submenu.favorites', JSON.stringify([
    { provider: 'magpie', model: 'a' },
    { provider: 'a6api', model: 'kimi' },
    { provider: 'offline', model: 'missing' },
  ]))
  localStorage.setItem('dsh-model-submenu.recent', JSON.stringify([
    { provider: 'magpie', model: 'b' },
    { provider: 'a6api', model: 'kimi' },
  ]))
  setState(snapshot())
  try {
    mount(createElement(quickEntry.component, menuProps))
    let groups = [...container.querySelectorAll('[role="group"]')]
    assert.deepEqual(groups.map((group) => group.getAttribute('aria-label')), ['收藏', '最近使用'])
    assert.deepEqual([...groups[0].querySelectorAll('[role="menuitemradio"]')].map((row) => [row.title, row.getAttribute('aria-checked')]), [
      ['Model A', 'true'], ['Kimi K3', 'false'],
    ])
    assert.deepEqual([...groups[1].querySelectorAll('[role="menuitemradio"]')].map((row) => row.title), ['Model B'])
    const allRadio = [...container.querySelectorAll('[role="menuitemradio"]')]
    assert.deepEqual(allRadio.map((row) => row.title), ['Model A', 'Kimi K3', 'Model B'])
    assert.ok(allRadio.every((row) => row.className.includes('quickOption') && row.querySelector('button') === null),
      '复用 quickOption 行模板且 menuitemradio 内不嵌套 button')
    const footerBrowse = container.querySelector('[class*="quickFooter"] button')
    assert.equal(footerBrowse?.textContent, '浏览全部模型')

    localStorage.removeItem('dsh-model-submenu.favorites')
    act(() => { window.dispatchEvent(new dom.window.StorageEvent('storage', { key: 'dsh-model-submenu.favorites' })) })
    groups = [...container.querySelectorAll('[role="group"]')]
    assert.deepEqual(groups.map((group) => group.getAttribute('aria-label')), ['最近使用', 'Magpie'])
    assert.deepEqual([...container.querySelectorAll('[role="menuitemradio"]')].map((row) => [row.title, row.getAttribute('aria-checked')]), [
      ['Model B', 'false'], ['Kimi K3', 'false'], ['Model A', 'true'],
    ])
  } finally {
    unmount()
    localStorage.removeItem('dsh-model-submenu.favorites')
    localStorage.removeItem('dsh-model-submenu.recent')
    localStorage.removeItem('dsh-model-submenu.efforts')
    setState(snapshot())
  }
})

await test('切换供应商标签或搜索后，模型列表滚动位置回到顶部', async () => {
  unmount()
  closePicker()
  setState(snapshot())
  mount(createElement(hostEntry.component, face))
  openPicker()
  await flush()
  const list = dialog().querySelector('[class*="pickerList"]')
  list.scrollTop = 180
  click(tab('A6api'))
  assert.equal(list.scrollTop, 0)
  list.scrollTop = 90
  const input = search()
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set
    setter.call(input, 'kimi')
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
  })
  assert.equal(list.scrollTop, 0)
  closePicker()
  unmount()
  setState(snapshot())
})

await test('浏览的供应商标签从目录中消失后回退到「全部」标签', async () => {
  unmount()
  closePicker()
  setState(snapshot())
  mount(createElement(hostEntry.component, face))
  openPicker()
  await flush()
  click(tab('A6api'))
  assert.deepEqual(rowButtons().map((row) => row.getAttribute('title')), ['Kimi K3'])
  setState(snapshot({ groups: [snapshot().groups[0]] }))
  assert.deepEqual(tabs().map((button) => button.textContent), ['全部', 'Magpie'])
  assert.equal(tab('全部').getAttribute('aria-selected'), 'true')
  assert.deepEqual(tabs().map((button) => button.tabIndex), [0, -1])
  assert.deepEqual(rowButtons().map((row) => row.getAttribute('title')), ['Model A', 'Model B', 'Model C'])
  const panel = dialog().querySelector('[role="tabpanel"]')
  assert.equal(panel.getAttribute('aria-labelledby'), tab('全部').id)
  assert.ok(document.getElementById(panel.getAttribute('aria-labelledby')))
  setState(snapshot({ status: 'loading', groups: [] }))
  assert.deepEqual(tabs().map((button) => button.textContent), ['全部'])
  assert.equal(tab('全部').getAttribute('aria-selected'), 'true')
  closePicker()
  unmount()
  setState(snapshot())
})

await test('宿主原生入口切回已记忆 max 的模型后，记忆仍是 max', async () => {
  localStorage.setItem('dsh-model-submenu.efforts', JSON.stringify([{ provider: 'magpie', model: 'b', effort: 'max' }]))
  unmount()
  closePicker()
  setState(snapshot())
  mount(createElement(hostEntry.component, face))
  await flush()
  setState(snapshot({ current: { provider: 'magpie', model: 'b', reasoningEffort: 'high' } }))
  await flush()
  assert.deepEqual(JSON.parse(localStorage.getItem('dsh-model-submenu.efforts')), [
    { provider: 'magpie', model: 'b', effort: 'max' },
  ])
  setState(snapshot({ current: { provider: 'magpie', model: 'b', reasoningEffort: 'max' } }))
  await flush()
  assert.deepEqual(JSON.parse(localStorage.getItem('dsh-model-submenu.efforts')), [
    { provider: 'magpie', model: 'b', effort: 'max' },
  ])
  unmount()
  localStorage.removeItem('dsh-model-submenu.efforts')
  localStorage.removeItem('dsh-model-submenu.recent')
  setState(snapshot())
})

await test('官方入口切换模型后也记入最近使用', async () => {
  localStorage.removeItem('dsh-model-submenu.recent')
  unmount()
  closePicker()
  setState(snapshot())
  mount(createElement(hostEntry.component, face))
  await flush()
  assert.equal(localStorage.getItem('dsh-model-submenu.recent'), null, '初次读取不写最近使用')
  setState(snapshot({ current: { provider: 'a6api', model: 'kimi', reasoningEffort: 'high' } }))
  await flush()
  assert.deepEqual(JSON.parse(localStorage.getItem('dsh-model-submenu.recent')), [
    { provider: 'a6api', model: 'kimi' },
  ])
  setState(snapshot({ current: { provider: 'magpie', model: 'b', reasoningEffort: 'high' } }))
  await flush()
  assert.deepEqual(JSON.parse(localStorage.getItem('dsh-model-submenu.recent')), [
    { provider: 'magpie', model: 'b' },
    { provider: 'a6api', model: 'kimi' },
  ])
  setState(snapshot({ current: { provider: 'magpie', model: 'b', reasoningEffort: 'max' } }))
  await flush()
  assert.deepEqual(JSON.parse(localStorage.getItem('dsh-model-submenu.recent')), [
    { provider: 'magpie', model: 'b' },
    { provider: 'a6api', model: 'kimi' },
  ], '只改推理档位不重复写最近使用')
  unmount()
  localStorage.removeItem('dsh-model-submenu.recent')
  setState(snapshot())
})

await test('新会话首次从官方入口选择模型也记入最近使用', async () => {
  localStorage.removeItem('dsh-model-submenu.recent')
  unmount()
  closePicker()
  setState(snapshot({ current: null, status: 'ready', pending: null }))
  mount(createElement(hostEntry.component, face))
  await flush()
  assert.equal(localStorage.getItem('dsh-model-submenu.recent'), null, '没有选择时不写最近使用')
  setState(snapshot({
    current: null,
    status: 'selecting',
    pending: { provider: 'a6api', model: 'kimi', reasoningEffort: 'high' },
  }))
  await flush()
  assert.equal(localStorage.getItem('dsh-model-submenu.recent'), null, '选择尚未成功时不写最近使用')
  setState(snapshot({
    current: { provider: 'a6api', model: 'kimi', reasoningEffort: 'high' },
    status: 'ready',
    pending: null,
  }))
  await flush()
  assert.deepEqual(JSON.parse(localStorage.getItem('dsh-model-submenu.recent')), [
    { provider: 'a6api', model: 'kimi' },
  ])
  unmount()
  localStorage.removeItem('dsh-model-submenu.recent')
  setState(snapshot())
})

await test('会话 A 收藏后，早已挂载的会话 B 打开弹窗能重新读到收藏', async () => {
  localStorage.removeItem('dsh-model-submenu.favorites')
  unmount()
  closePicker()
  setState(snapshot())
  const faceB = { ...face, sessionId: 'session-2' }
  mount([
    createElement(hostEntry.component, { ...face, key: 'host-a' }),
    createElement(hostEntry.component, { ...faceB, key: 'host-b' }),
  ])
  openPicker()
  await flush()
  click(starOf(rowByName('Model A')))
  await flush()
  assert.equal(JSON.parse(localStorage.getItem('dsh-model-submenu.favorites')).length, 1)
  closePicker()
  act(() => { picker.open('session-2') })
  await flush()
  assert.equal(starOf(rowByName('Model A')).getAttribute('aria-pressed'), 'true')
  closePicker()
  unmount()
  localStorage.removeItem('dsh-model-submenu.favorites')
  setState(snapshot())
})

await test('window storage 事件把另一个标签页的收藏变化同步进当前弹窗', async () => {
  localStorage.removeItem('dsh-model-submenu.favorites')
  unmount()
  closePicker()
  setState(snapshot())
  mount(createElement(hostEntry.component, face))
  openPicker()
  await flush()
  assert.equal(starOf(rowByName('Model A')).getAttribute('aria-pressed'), 'false')
  localStorage.setItem('dsh-model-submenu.favorites', JSON.stringify([{ provider: 'magpie', model: 'a' }]))
  act(() => { dom.window.dispatchEvent(new dom.window.StorageEvent('storage', { key: 'dsh-model-submenu.favorites' })) })
  assert.equal(starOf(rowByName('Model A')).getAttribute('aria-pressed'), 'true')
  localStorage.setItem('dsh-model-submenu.favorites', '[]')
  act(() => { dom.window.dispatchEvent(new dom.window.StorageEvent('storage', { key: 'unrelated-key' })) })
  assert.equal(starOf(rowByName('Model A')).getAttribute('aria-pressed'), 'true')
  act(() => { dom.window.dispatchEvent(new dom.window.StorageEvent('storage', { key: 'dsh-model-submenu.favorites' })) })
  assert.equal(starOf(rowByName('Model A')).getAttribute('aria-pressed'), 'false')
  closePicker()
  unmount()
  localStorage.removeItem('dsh-model-submenu.favorites')
  setState(snapshot())
})

await test('「全部」标签首屏渲染 80 行，显示更多/滚到底加载更多，搜索直接给出完整匹配', async () => {
  unmount()
  closePicker()
  localStorage.removeItem('dsh-model-submenu.favorites')
  localStorage.removeItem('dsh-model-submenu.recent')
  localStorage.removeItem('dsh-model-submenu.efforts')
  const bulkModels = Array.from({ length: 150 }, (_, i) => ({
    id: `m${i}`, name: `Bulk ${String(i).padStart(3, '0')}`,
  }))
  setState(snapshot({ groups: [{ id: 'bulk', name: 'Bulk', models: bulkModels }] }))
  const moreButton = () => [...(dialog()?.querySelectorAll('button') ?? [])]
    .find((button) => button.textContent === '显示更多')
  try {
    mount(createElement(hostEntry.component, face))
    openPicker()
    await flush()
    assert.equal(rowButtons().length, 80)
    assert.ok(moreButton(), '还有剩余行时渲染显示更多按钮')
    click(moreButton())
    assert.equal(rowButtons().length, 150, '点显示更多后展开全部 150 行')
    assert.equal(moreButton(), undefined)

    closePicker()
    openPicker()
    await flush()
    assert.equal(rowButtons().length, 80, '重开弹窗重置回首屏 80 行')
    const list = dialog().querySelector('[class*="pickerList"]')
    Object.defineProperty(list, 'scrollHeight', { value: 4000, configurable: true })
    Object.defineProperty(list, 'clientHeight', { value: 400, configurable: true })
    list.scrollTop = 3600
    act(() => { list.dispatchEvent(new dom.window.Event('scroll', { bubbles: true })) })
    assert.ok(rowButtons().length > 80, '滚动接近底部时自动增加渲染行数')

    closePicker()
    openPicker()
    await flush()
    assert.equal(rowButtons().length, 80)
    const input = search()
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set
      setter.call(input, 'Bulk 149')
      input.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
    })
    assert.deepEqual(rowButtons().map((row) => row.title), ['Bulk 149'], '搜索跨过分页直接命中末行模型')
    assert.equal(moreButton(), undefined)
    closePicker()
  } finally {
    closePicker()
    unmount()
    setState(snapshot())
  }
})

await test('快捷列表行显示将恢复的非默认推理档位，并随 storage 事件同步', () => {
  localStorage.setItem('dsh-model-submenu.favorites', JSON.stringify([{ provider: 'magpie', model: 'b' }]))
  localStorage.setItem('dsh-model-submenu.efforts', JSON.stringify([
    { provider: 'magpie', model: 'b', effort: 'max' },
    { provider: 'magpie', model: 'a', effort: 'high' },
  ]))
  localStorage.removeItem('dsh-model-submenu.recent')
  setState(snapshot())
  const rowOf = (title) => [...container.querySelectorAll('[role="menuitemradio"]')].find((row) => row.title === title)
  const effortOf = (title) => rowOf(title)?.querySelector('[class*="quickEffort"]')?.textContent
  try {
    mount(createElement(quickEntry.component, menuProps))
    assert.equal(effortOf('Model B'), 'Max')
    assert.equal(effortOf('Model A'), undefined, '默认档记忆不显示标签')
    assert.equal(effortOf('Model C'), undefined, '无推理档位的模型不显示标签')
    const label = rowOf('Model B').querySelector('[class*="quickEffort"]')
    assert.ok(label.previousElementSibling.className.includes('quickCopy'))
    assert.ok(label.nextElementSibling.className.includes('quickCheck'))
    const rules = Array.from(document.querySelector(pluginStyle).sheet.cssRules)
    const effStyle = rules.find((rule) => rule.selectorText?.endsWith('quickEffort'))?.style
    assert.equal(effStyle?.getPropertyValue('flex'), 'none')
    assert.equal(effStyle?.getPropertyValue('max-width'), '64px')
    assert.equal(effStyle?.getPropertyValue('font-size'), '11px')
    assert.equal(effStyle?.getPropertyValue('margin-inline-start'), 'auto')
    assert.equal(rules.find((rule) => rule.selectorText?.endsWith('quickOption'))?.style.getPropertyValue('min-height'), '34px')

    localStorage.setItem('dsh-model-submenu.efforts', JSON.stringify([{ provider: 'magpie', model: 'b', effort: 'low' }]))
    act(() => { window.dispatchEvent(new dom.window.StorageEvent('storage', { key: 'dsh-model-submenu.efforts' })) })
    assert.equal(effortOf('Model B'), 'Low')

    localStorage.setItem('dsh-model-submenu.efforts', JSON.stringify([{ provider: 'magpie', model: 'b', effort: 'bogus' }]))
    act(() => { window.dispatchEvent(new dom.window.StorageEvent('storage', { key: 'dsh-model-submenu.efforts' })) })
    assert.equal(effortOf('Model B'), undefined, '不可恢复的档位不显示标签')
  } finally {
    unmount()
    localStorage.removeItem('dsh-model-submenu.favorites')
    localStorage.removeItem('dsh-model-submenu.recent')
    localStorage.removeItem('dsh-model-submenu.efforts')
    setState(snapshot())
  }
})

await test('picker store 只记录 sessionId，不再保留 returnFocus', () => {
  const store = exported.createPickerStore()
  store.open('session-x', document.createElement('button'))
  assert.deepEqual({ ...store.getSnapshot() }, { sessionId: 'session-x' })
  store.close()
  assert.deepEqual({ ...store.getSnapshot() }, { sessionId: null })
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
