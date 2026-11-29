/**
 * 渲染自检：用真 react 把「菜单桥」与「常驻浮层里的弹窗」画进 jsdom。
 *
 * 锁住这几件事：
 *
 *   1. 宿主根菜单的第一格被拦下：先关菜单、再把开合请求交给常驻的 store，
 *      宿主自己那格的下钻不执行；第二格改成滑块，点标签只把焦点交给滑块；
 *   2. 弹窗只在 store 指向本会话时出现，会话不可选时整块不渲染；
 *   3. 弹窗列出全部供应商的模型，收藏的排前面，星标是独立控件、点它不换模型；
 *   4. 点模型立即提交并关闭；点当前这个模型不提交；被拒时留在弹窗并弹提示；
 *   5. 选模型时恢复该模型上次用的思考等级。
 *
 * `@deepseek-ai/dsh-client-ui-primitives` 是替身：真组件是浏览器里的 ESM、带
 * .css 导入，Node 里跑不起来。替身只做「把 children 与 aria 原样渲染出来」，
 * 所以这里验证的是本插件自己的视图结构与事件接线；真组件的外观与浮层定位
 * 要在浏览器里看（`tools/gui-shot.mjs`）。
 *
 * 运行：node scripts/test-render.mjs
 */
import assert from 'node:assert/strict'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { JSDOM } from 'jsdom'
import { installDom, loadClientBundle, primitivesStub } from '../../../tools/lib/dom-harness.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

const dom = installDom(JSDOM, { storage: true, raf: true })
const { createElement, act } = await import('react')
const { createRoot } = await import('react-dom/client')

/** ui-primitives 替身：只还原本测试关心的渲染结果。 */
const primitives = primitivesStub({
  Modal: ({ open, onClose, closeLabel, children }) => open
    ? createElement('div', { role: 'dialog' },
      createElement('button', { type: 'button', 'aria-label': closeLabel, onClick: onClose }, '×'),
      children)
    : null,
  Button: ({ variant, size, ...props }) => createElement('button', { type: 'button', ...props }),
  Input: ({ icon, className, ...rest }) => createElement('input', { ...rest, className }),
  ShortcutKeys: ({ keys }) => createElement('span', null, keys.join('')),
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

/** 注册项：本测试直接拿两个组件来画。 */
const registrations = []
const disposers = new Map()
const ctx = {
  effect: (fn, label) => {
    const dispose = fn()
    disposers.set(label, dispose)
    return () => dispose?.()
  },
  get: () => undefined,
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
const quickEntry = registrations.find((entry) => entry.options.name === 'conversation.input.model.pane')
const hostEntry = registrations.find((entry) => entry.options.id === 'model-picker')
const fallbackEntry = registrations.find((entry) => entry.options.name === 'conversation.input.right')
const tintEntry = registrations.find((entry) => entry.options.id === 'model-effort-tint')
assert.ok(bridgeEntry !== undefined, '菜单桥没有注册')
assert.ok(quickEntry !== undefined, '快捷选择详情页没有注册')
assert.ok(hostEntry !== undefined, '浮层弹窗没有注册')
assert.ok(fallbackEntry !== undefined, '工具栏兜底入口没有注册')
assert.ok(tintEntry !== undefined, '触发器着色没有注册')

// ── 共享目录：两个供应商，magpie 三个模型，a6api 一个 ─────────────────────────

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

/** One stable lookup: a settings document with no answer for any model. */
const unknownFacts = () => ({ contextWindow: undefined, images: 'unknown' })

const loads = []
const selections = []
const outcomes = []
const dismissals = []
const panes = []
const failures = []
const picker = exported.createPickerStore()
/** Open and close through act, so React flushes the store change inside the test. */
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
  'meta.effort': '思考',
  'meta.images': '图片输入',
  'effort.label': '推理等级',
  'effort.providerDefault': 'Default',
  'effort.useDefault': '切换为默认档位',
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
    // The lookup identity must be stable: the host reads it through
    // useSyncExternalStore, which re-renders forever on a fresh reference.
    getSnapshot: () => unknownFacts,
    subscribe: () => () => {},
  },
  resolveText: (text) => (typeof text === 'string' ? text : (text.zh ?? text.en)),
  t,
}

let container
let viewRoot
/** The Host menu surface a bridge test mounts into, when there is one. */
let surface
/** What the Host's own cells did — the bridge must keep these empty. */
const hostCellClicks = []

function mount(element) {
  container = document.createElement('div')
  document.body.append(container)
  viewRoot = createRoot(container)
  act(() => { viewRoot.render(element) })
}

/** One Host cell: label, value, chevron, and the Host's own click handler. */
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

/**
 * Mount the bridge inside a stand-in for the Host's root menu: one surface
 * holding the two cells the Host draws itself, with the effort cell carrying
 * the same three children the Host renders.
 */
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

/**
 * Mount the tint inside a stand-in composer card holding the Host's collapsed
 * trigger: the caption it colors lives outside the menu.
 */
function mountTint(element) {
  unmount()
  surface = document.createElement('div')
  surface.setAttribute('data-composer-card', '')
  const seat = document.createElement('div')
  seat.setAttribute('data-slot', 'conversation.input.model')
  const trigger = document.createElement('button')
  trigger.type = 'button'
  trigger.setAttribute('aria-haspopup', 'menu')
  trigger.innerHTML = '<span class="_host_triggerLabel">Model A</span>'
    + '<span class="_host_triggerEffort">High</span>'
  seat.append(trigger)
  surface.append(seat)
  document.body.append(surface)
  container = document.createElement('div')
  surface.append(container)
  viewRoot = createRoot(container)
  act(() => { viewRoot.render(element) })
}

/** Fresh bridge on a fresh stand-in menu, with the catalog reset to the default. */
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

/** One cell of the stand-in menu surface. */
const cell = (name) => surface.querySelector(`[data-cell="${name}"]`)
const cellValue = (name) => cell(name).querySelector("span[class*='cellValue']")
const cellChevron = (name) => cell(name).querySelector("svg[class*='cellChevron']")
const slider = () => cell('effort').querySelector('[role="slider"]')
const ticks = () => slider() === null ? [] : [...slider().querySelectorAll('[class*="sliderTick"]')]

const click = (element) => {
  act(() => { element.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true })) })
}
// jsdom has no PointerEvent; React dispatches by native event type, so a
// MouseEvent carrying the pointer type drives the same handler.
const pointerEvent = (type, clientX, pointerId = 1, button = 0) => {
  const event = new dom.window.MouseEvent(type, { bubbles: true, cancelable: true, clientX, button })
  return Object.assign(event, { pointerId })
}
const pointer = (type, element, clientX, pointerId, button) => {
  act(() => { element.dispatchEvent(pointerEvent(type, clientX, pointerId, button)) })
}
const key = (element, name) => {
  act(() => {
    element.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }))
  })
}
/** jsdom does no layout: give the slider the 100px track it would have on screen. */
const withTrack = () => {
  slider().getBoundingClientRect = () => ({
    left: 0, width: 100, top: 0, height: 20, right: 100, bottom: 20, x: 0, y: 0, toJSON: () => ({}),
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
  reportFailure: (message) => { failures.push(message) },
}

const browseAll = () => surface.querySelector('button[aria-haspopup="dialog"]')

await test('模型行主体打开快捷选择，仅右侧按钮关闭菜单并打开完整弹窗', () => {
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

await test('宿主锁定时模型行和推理等级都不能提交', () => {
  closePicker()
  dismissals.length = 0
  panes.length = 0
  hostCellClicks.length = 0
  selections.length = 0
  mountFreshBridge({ ...bridgeProps, locked: true })
  click(cell('model'))
  browseAll().click()
  click(cell('effort').querySelector("span[class*='cellLabel']"))
  key(slider(), 'ArrowRight')
  assert.equal(slider().getAttribute('aria-disabled'), 'true')
  assert.equal(picker.getSnapshot().sessionId, null)
  assert.deepEqual(dismissals, [])
  assert.deepEqual(panes, [])
  assert.deepEqual(hostCellClicks, [])
  assert.deepEqual(selections, [])
})

await test('点「推理等级」四个字切回 provider default', async () => {
  mountFreshBridge()
  hostCellClicks.length = 0
  selections.length = 0
  click(cell('effort').querySelector("span[class*='cellLabel']"))
  await flush()
  assert.deepEqual(hostCellClicks, [], '推理等级那一行不该再弹档位列表')
  assert.deepEqual(selections, [{ provider: 'magpie', model: 'a' }], '默认档位不带 reasoningEffort')
})

await test('点第二行滑块以外的位置：不下钻，焦点交给滑块', () => {
  mountFreshBridge()
  hostCellClicks.length = 0
  click(cell('effort'))
  assert.deepEqual(hostCellClicks, [], '推理等级那一行不该再弹档位列表')
  assert.equal(document.activeElement, slider(), '焦点必须落在滑块上，否则键盘够不到')
})

await test('滑块按档位画刻度，旋钮停在当前档', () => {
  assert.notEqual(slider(), null)
  assert.equal(ticks().length, 3)
  assert.equal(slider().getAttribute('aria-valuenow'), '1')
  assert.equal(slider().getAttribute('aria-valuetext'), 'High')
  assert.equal(slider().getAttribute('aria-label'), '推理等级')
})

await test('数值与箭头都隐藏，滑块占住整条空档', () => {
  assert.equal(cellValue('effort').style.display, 'none')
  assert.equal(cellChevron('effort').style.display, 'none')
})

await test('标签在可切回默认时是可点的', () => {
  const label = cell('effort').querySelector("span[class*='cellLabel']")
  assert.equal(label.style.cursor, 'pointer')
  assert.equal(label.getAttribute('title'), '切换为默认档位')
})

await test('Off 档灰色、中间档纯色、Max 档渐变', () => {
  mountFreshBridge()
  const fill = () => slider().querySelector('[class*="sliderFill"]').getAttribute('style') ?? ''
  assert.match(fill(), /background: rgb\(77, 147, 248\)/, '第一档是纯蓝')
  setState(snapshot({ current: { provider: 'magpie', model: 'a', reasoningEffort: 'max' } }))
  assert.match(fill(), /linear-gradient/, '最高档才是渐变')
  setState(snapshot({ current: { provider: 'magpie', model: 'a', reasoningEffort: 'low' } }))
  assert.match(fill(), /var\(--dsw-alias-label-dimmed\)/, 'Off 不着色')
})

await test('provider default 不是档位：轨道空、旋钮空心、读作默认', () => {
  mountFreshBridge()
  setState(snapshot({ current: { provider: 'magpie', model: 'a' } }))
  assert.equal(slider().hasAttribute('data-default'), true)
  assert.equal(slider().getAttribute('aria-valuetext'), 'Default', '与宿主自己写的档位文字一致')
  assert.equal(ticks().length, 3, '默认不该多出一个档位')
  assert.equal(cellValue('effort').style.display, 'none', '默认态数值同样隐藏')
  const label = cell('effort').querySelector("span[class*='cellLabel']")
  assert.equal(label.style.cursor, '', '已经在默认态时标签不再是可点的')
})

await test('从默认态拖到同一个刻度也算离开默认', async () => {
  mountFreshBridge()
  setState(snapshot({ current: { provider: 'magpie', model: 'a' } }))
  selections.length = 0
  withTrack()
  // 默认停在 'high'（第 2 档），圆心 50px；拖到同一处也必须提交，否则用户
  // 会卡在默认态里出不来。
  pointer('pointerdown', slider(), 50)
  pointer('pointerup', slider(), 50)
  await flush()
  assert.deepEqual(selections, [{ provider: 'magpie', model: 'a', reasoningEffort: 'high' }])
})

await test('拖到另一档松手才提交一次', async () => {
  selections.length = 0
  withTrack()
  pointer('pointerdown', slider(), 75)
  pointer('pointerup', slider(), 75)
  await flush()
  assert.deepEqual(selections, [{ provider: 'magpie', model: 'a', reasoningEffort: 'max' }])
})

await test('按下与松手落在同一个任务里也不丢提交', async () => {
  mountFreshBridge()
  selections.length = 0
  withTrack()
  // No flush between the two: the release must read the drag it just started
  // rather than a render that has not run yet.
  act(() => {
    slider().dispatchEvent(pointerEvent('pointerdown', 75))
    slider().dispatchEvent(pointerEvent('pointerup', 75))
  })
  await flush()
  assert.deepEqual(selections, [{ provider: 'magpie', model: 'a', reasoningEffort: 'max' }])
})

await test('副键、其他指针和取消捕获都不会提交档位', () => {
  mountFreshBridge()
  selections.length = 0
  withTrack()
  pointer('pointerdown', slider(), 75, 1, 2)
  assert.equal(slider().hasAttribute('data-dragging'), false)
  pointer('pointerdown', slider(), 75, 1)
  pointer('pointerup', slider(), 75, 2)
  assert.equal(slider().hasAttribute('data-dragging'), true)
  pointer('lostpointercapture', slider(), 75, 1)
  pointer('pointerup', slider(), 75, 1)
  assert.equal(slider().hasAttribute('data-dragging'), false)
  assert.deepEqual(selections, [])
})

await test('拖动时旋钮跟着指针走，不停在刻度上', () => {
  mountFreshBridge()
  withTrack()
  // 100px 轨道、20px 旋钮：行程 80px，指针 42px → 40% 行程，落在第 1、2 档之间。
  pointer('pointerdown', slider(), 42)
  const knob = slider().querySelector('[class*="sliderKnob"]')
  assert.equal(knob.style.left, 'calc(10px + 0.4 * (100% - 20px))', '旋钮必须停在指针处，而不是吸到刻度')
  assert.equal(slider().getAttribute('aria-valuenow'), '1', '档位报最近的那个')
})

await test('拖动中旋钮连续跟手，不被档位吸住', () => {
  withTrack()
  const knob = slider().querySelector('[class*="sliderKnob"]')
  const seen = new Set()
  for (const x of [20, 26, 32, 38, 44]) {
    pointer('pointermove', slider(), x)
    seen.add(knob.style.left)
  }
  assert.equal(seen.size, 5, '每 6px 的移动都必须让旋钮动一次')
  pointer('pointerup', slider(), 44)
})

await test('松手停在原档不提交', async () => {
  mountFreshBridge()
  selections.length = 0
  withTrack()
  // 第 2 档的圆心在 7 + 43 = 50px。
  pointer('pointerdown', slider(), 50)
  pointer('pointerup', slider(), 50)
  await flush()
  assert.deepEqual(selections, [])
})

await test('键盘右移一档立即提交', async () => {
  mountFreshBridge()
  selections.length = 0
  key(slider(), 'ArrowRight')
  await flush()
  assert.deepEqual(selections, [{ provider: 'magpie', model: 'a', reasoningEffort: 'max' }])
})

await test('末档再按右键不提交', async () => {
  setState(snapshot({ current: { provider: 'magpie', model: 'a', reasoningEffort: 'max' } }))
  selections.length = 0
  key(slider(), 'ArrowRight')
  await flush()
  assert.deepEqual(selections, [])
})

await test('提交进行中时拖动与按键都不提交', async () => {
  mountFreshBridge()
  setState(snapshot({ pending: { provider: 'magpie', model: 'a', reasoningEffort: 'max' } }))
  selections.length = 0
  withTrack()
  pointer('pointerdown', slider(), 75)
  pointer('pointerup', slider(), 75)
  key(slider(), 'ArrowRight')
  await flush()
  assert.deepEqual(selections, [])
})

await test('提交被拒时走宿主的提示气泡', async () => {
  mountFreshBridge()
  outcomes.push({ ok: false, error: { code: 'session/writer-held', message: 'held' } })
  failures.length = 0
  withTrack()
  pointer('pointerdown', slider(), 75)
  pointer('pointerup', slider(), 75)
  await flush()
  assert.deepEqual(failures, ['会话被占用'])
})

await test('模型只声明一档时不挂滑块，宿主那一行原样保留', () => {
  unmount()
  // The snapshot identity must be stable: useSyncExternalStore re-renders forever
  // on a fresh object per read.
  const singleState = snapshot({
    groups: [{
      id: 'magpie',
      name: 'Magpie',
      models: [{ id: 'a', name: 'Model A', reasoning: { efforts: [{ id: 'only', name: 'Only' }], defaultEffort: 'only' } }],
    }],
  })
  const single = { getSnapshot: () => singleState, subscribe: () => () => {} }
  mountBridge(createElement(bridgeEntry.component, { ...bridgeProps, directory: single }))
  assert.equal(slider(), null)
  assert.equal(cellChevron('effort').style.display, '')
  assert.equal(cellValue('effort').style.flex, '')
})

await test('模型不声明推理等级时同样不挂滑块', () => {
  mountFreshBridge()
  setState(snapshot({ current: { provider: 'magpie', model: 'c' } }))
  assert.equal(slider(), null)
  assert.equal(cellChevron('effort').style.display, '')
})

await test('卸载后把宿主那一行的样式写回去', () => {
  mountFreshBridge()
  const chevron = cellChevron('effort')
  const value = cellValue('effort')
  assert.equal(chevron.style.display, 'none')
  unmount()
  assert.equal(chevron.style.display, '')
  assert.equal(value.style.display, '')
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

await test('触发器上的档位文字染成档位色，默认态交还宿主的颜色', () => {
  mountTint(createElement(tintEntry.component, { available: true, directory: store }))
  const caption = surface.querySelector("span[class*='triggerEffort']")
  // 三档模型的第一档（Off 之上）：蓝端。
  assert.equal(caption.style.color, 'rgb(77, 147, 248)')
  setState(snapshot({ current: { provider: 'magpie', model: 'a', reasoningEffort: 'max' } }))
  assert.equal(caption.style.color, 'rgb(147, 51, 234)')
  setState(snapshot({ current: { provider: 'magpie', model: 'a' } }))
  assert.equal(caption.style.color, '', '默认态不着色')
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
  // 宿主自己的菜单把 A 调到 Max：这次点击本插件没有参与。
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
  assert.ok(first?.textContent.includes('sliderCell'))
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
