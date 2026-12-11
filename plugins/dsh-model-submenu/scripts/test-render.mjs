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
const optionEntry = registrations.find((entry) => entry.options.name === 'conversation.input.model.options')
const quickEntry = registrations.find((entry) => entry.options.key === 'lynn-quick-models')
const hostEntry = registrations.find((entry) => entry.options.id === 'model-picker')
const fallbackEntry = registrations.find((entry) => entry.options.name === 'conversation.input.right')
assert.ok(optionEntry !== undefined, '快捷切换模型菜单项没有注册')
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

const quickOption = () => container.querySelector('button[role="menuitem"][data-model-menu-pane]')

function nativeRow(name, label, onClick) {
  return createElement('button', {
    type: 'button', role: 'menuitem', 'data-native': name, onClick,
  }, createElement('span', { className: '_host_cellLabel' }, label),
  createElement('span', { className: '_host_cellValue' }, name === 'model'
    ? createElement('span', { 'data-provider-id': 'magpie', 'data-model-id': 'a' }, 'Current')
    : 'Current'),
  createElement('svg', { className: '_host_cellChevron' }))
}

await test('原生模型行打开快捷选择，推理行继续使用宿主动作，覆盖可卸载', () => {
  const nativeActions = []
  mount(createElement('div', { role: 'menu', 'data-model-menu': '' },
    nativeRow('effort', '推理等级', () => nativeActions.push('effort')),
    nativeRow('model', '模型', () => nativeActions.push('model')),
    createElement(optionEntry.component, menuProps)))
  const model = container.querySelector('[data-native="model"]')
  assert.ok(quickOption() === model, '快捷入口应复用原生模型行')
  assert.equal(model.dataset.modelMenuPane, quickEntry.options.key)
  click(model)
  click(container.querySelector('[data-native="effort"]'))
  assert.deepEqual(nativeActions, ['effort'])
  assert.deepEqual(panes.splice(0), [{ key: quickEntry.options.key, title: '快捷切换模型' }])
  click(container.querySelector('button[aria-haspopup="dialog"]'))
  assert.equal(picker.getSnapshot().sessionId, 'session-1')
  closePicker()
  dismissals.length = 0
  unmount()
  assert.equal(model.hasAttribute('data-model-menu-pane'), false)
  assert.equal(model.hasAttribute('aria-haspopup'), false)
  assert.equal(click(model).defaultPrevented, false)
})

await test('宿主结构变化时显示独立快捷入口并保留原生动作', () => {
  const nativeActions = []
  mount(createElement('div', { role: 'menu', 'data-model-menu': '' },
    createElement('button', { role: 'menuitem', 'data-native': 'model', onClick: () => nativeActions.push('model') }, '模型'),
    nativeRow('effort', '推理等级', () => nativeActions.push('effort')),
    createElement(optionEntry.component, menuProps)))
  const option = quickOption()
  assert.equal(option?.textContent, '快捷切换模型')
  assert.equal(option.dataset.modelMenuPane, quickEntry.options.key)
  assert.equal(option.getAttribute('aria-haspopup'), 'menu')
  assert.equal(option.closest('[data-native]'), null)
  click(container.querySelector('[data-native="model"]'))
  click(container.querySelector('[data-native="effort"]'))
  assert.deepEqual(nativeActions, ['model', 'effort'])
  assert.deepEqual(panes, [])
  assert.equal(container.querySelector('button[aria-haspopup="dialog"]'), null)
  click(option)
  assert.deepEqual(panes, [{ key: quickEntry.options.key, title: '快捷切换模型' }])
  assert.equal(picker.getSnapshot().sessionId, null)
  unmount()
})

await test('覆盖安装中途报错时撤销已改动的属性并显示独立入口', () => {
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
    assert.equal(container.querySelector('[data-model-menu]').children.length, 3)
    assert.equal(quickOption()?.textContent, '快捷切换模型')
    click(model)
    assert.equal(nativeClicks, 1)
  } finally {
    delete prototype.setAttribute
    unmount()
  }
})

await test('宿主锁定或目录保存中时快捷入口禁用，子代理会话不显示入口', () => {
  panes.length = 0
  mount(createElement(optionEntry.component, { ...menuProps, locked: true }))
  assert.equal(quickOption().disabled, true)
  click(quickOption())
  unmount()
  mount(createElement(optionEntry.component, menuProps))
  setState(snapshot({ pending: { provider: 'magpie', model: 'b' } }))
  assert.equal(quickOption().disabled, true)
  click(quickOption())
  setState(snapshot())
  assert.equal(quickOption().disabled, false)
  assert.deepEqual(panes, [])
  unmount()
  mount(createElement(optionEntry.component, { ...menuProps, available: false }))
  assert.equal(quickOption(), null)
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
  } finally {
    unmount()
    localStorage.removeItem('dsh-model-submenu.favorites')
    localStorage.removeItem('dsh-model-submenu.efforts')
    setState(snapshot())
  }
})

await test('目录更新移除模型后，旧选择与收藏不出现在快捷列表或完整目录中', () => {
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
      createElement(fallbackEntry.component, { ...face, key: 'fallback' }),
      createElement(hostEntry.component, { ...face, key: 'picker' }),
    ])
    const quickRows = () => [...container.querySelectorAll('[role="menuitemradio"]')]
    assert.deepEqual(quickRows().map((row) => row.title), ['Model A', 'Model B', 'Kimi K3'])
    setState(after)
    assert.deepEqual(quickRows().map((row) => [row.title, row.getAttribute('aria-checked')]), [['Kimi K3', 'false']])
    const fallback = [...container.querySelectorAll('button')].find((button) => button.textContent === '浏览模型')
    assert.ok(fallback, '当前选择指向已移除模型时，仍有工具栏入口')
    click(fallback)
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
