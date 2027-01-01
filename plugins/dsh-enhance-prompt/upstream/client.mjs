window.__ModuleLoader__.load({
  id: '@lynn123411/dsh-enhance-prompt',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    let primitives
    try {
      primitives = require('@deepseek-ai/dsh-client-ui-primitives')
    } catch {}
    const HoverCard = primitives?.HoverCard
    const Button = primitives?.Button ?? 'button'
    const Menu = primitives?.Menu
    const Switch = primitives?.Switch

    const CONFIG_CSS = [
      '.dep-config{--dep-delta:var(--dsh-content-font-delta,0px);container-type:inline-size;display:grid;grid-template-columns:minmax(0,1fr);gap:20px;max-width:680px;padding:8px 0;min-width:0;color:var(--dsw-alias-label-primary);font-size:calc(14px + var(--dep-delta));line-height:calc(20px + var(--dep-delta));overflow-wrap:anywhere}',
      '.dep-config-status,.dep-config-actions,.dep-config-footer{display:flex;align-items:center;flex-wrap:wrap;gap:8px}',
      '.dep-config-status{font-size:calc(12px + var(--dep-delta));line-height:calc(18px + var(--dep-delta));color:var(--dsw-alias-label-secondary)}',
      '.dep-config-actions{margin-inline-start:auto}',
      '.dep-config-footer[data-sticky]{position:sticky;bottom:0;z-index:1;padding-block:10px;border-top:.5px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-2)}',
      '.dep-config section{min-width:0}',
      '.dep-config-card{border:.5px solid var(--dsw-alias-settings-card-stroke);border-radius:var(--dsw-radius-xl);background:var(--dsw-alias-settings-card-fill)}',
      '.dep-field{display:flex;align-items:center;justify-content:space-between;gap:16px;min-width:0;scroll-margin-block:80px;min-height:32px;padding:12px 16px}',
      '.dep-field+.dep-field{border-top:.5px solid var(--dsw-alias-border-l2)}',
      '.dep-config-section-title{margin:0 0 8px;font-size:calc(13px + var(--dep-delta));line-height:22px;font-weight:500}',
      '.dep-field-label{flex:1}',
      '.dep-cache-warning:not(:empty){margin:0 16px 12px;padding-inline-start:10px;border-inline-start:2px solid var(--dsw-alias-state-warn-primary,rgb(245,158,11));color:var(--dsw-alias-label-secondary);font-size:calc(12px + var(--dep-delta))}',
      '.dep-field .my-dsh-choice{width:min(64%,300px)}',
      '@container (max-width:360px){.dep-field{align-items:stretch;flex-direction:column;gap:4px}.dep-field .my-dsh-choice{width:100%}}',
      '.dep-sr-only{position:absolute;width:1px;height:1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap}',
      '.dep-number{box-sizing:border-box;width:84px;height:32px;padding:0 8px;border:0;border-radius:var(--dsw-radius-md,8px);box-shadow:inset 0 0 0 var(--dsh-hairline-width,.5px) var(--dsw-alias-border-l3);background:transparent;color:var(--dsw-alias-label-primary);font:var(--dsw-font-xs-13);text-align:center}',
      '.dep-number:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--dsw-alias-brand-primary));outline-offset:2px}',
      '.dep-number[aria-invalid="true"]{box-shadow:inset 0 0 0 1px var(--dsw-alias-state-error-primary)}',
    ].join('')

    const NS = 'enhance-prompt'
    const ENHANCE_ENDPOINT = '/enhance-prompt/v1'
    const PREDICTION_STATE_ENDPOINT = '/enhance-prompt/prediction'
    const SETTINGS_ENDPOINT = '/enhance-prompt/settings'
    const MODELS_ENDPOINT = '/enhance-prompt/models'
    const SETTINGS_CHANGED_KEY = 'dsh-enhance-prompt.settings-changed'
    const OVERLAY_SLOT = 'conversation.input.overlay'
    const BUTTON_SLOT = 'conversation.input.right'
    const CONFIG_SLOT = 'plugins.bundle.config'
    const PACKAGE_NAME = '@lynn123411/dsh-enhance-prompt'

    const PREDICTION_POLL_INITIAL_MS = 500
    const PREDICTION_POLL_MAX_MS = 8_000
    const PREDICTION_POLL_BUDGET_MS = 150_000
    const PREDICTION_POLL_LIMIT = 300
    const MAX_ENHANCE_CHARS = 20_000
    const ERROR_VISIBLE_MS = 6_000

    const DICTIONARIES = {
      en: {
        label: 'Enhance prompt',
        predictLabel: 'Composer prediction',
        enhancing: 'Enhancing...',
        result: 'Enhanced prompt',
        closeResult: 'Close',
        copyResult: 'Copy enhanced prompt',
        stopResult: 'Stop',
        replaceResult: 'Replace draft',
        replaceReferenceNote: 'Replacing the draft turns its @ references into plain text.',
        hoverIdle: 'Rewrite the current draft with a clearer, more complete prompt.',
        hoverSettings: 'Change the model and reasoning effort in Plugins → Composer enhancements.',
        copiedResult: 'Enhanced prompt copied',
        copyError: 'Could not copy. Select the text to copy it manually.',
        blocked: 'Wait for the current message to finish',
        tooShort: 'Please enter more text for enhancement',
        tooLong: 'The draft is too long to enhance',
        accept: 'Press Tab to accept this suggestion',
        more: 'Alt+Down for the next suggestion',
        ready: 'Suggestion: {text}. Press Tab to accept. Alt+Down or Alt+Up changes candidates.',
        readyOne: 'Suggestion: {text}. Press Tab to accept.',
        predicting: 'Predicting…',
        predictError: 'Prediction request failed',
        followSession: 'Follow current session',
        unavailableModel: 'Saved model (not listed)',
        modelSearch: 'Search models or providers', clearSearch: 'Clear search', noMatches: 'No matching models',
        modelsFailed: 'Model list could not be loaded.',
        retry: 'Retry',
        configureModel: 'Configure model',
        'error.default': 'Failed to enhance prompt. Please try again later.',
        'error.network': 'Network error. Please check your connection and try again.',
        'error.timeout': 'Request timed out. Please try again later.',
        'error.unauthorized': 'Your session has expired. Please sign in again and retry.',
        'error.rateLimit': 'Too many requests. Please try again later.',
        'error.server': 'Service is temporarily unavailable. Please try again later.',
        'error.cancelled': 'Prompt enhancement was cancelled.',
        'error.truncated': 'The model output was truncated, so the original draft was kept.',
        'error.empty': 'The model returned nothing, so the original draft was kept.',
        'error.noModel': 'No model is available. Choose a model in the composer first.',
        'error.modelUnavailable': 'The selected model is not in the model catalog. Choose another model.',
        'error.historyUnavailable': 'Could not read the session history. Retry or open the session first.',
        'error.draftChanged': 'The draft changed during enhancement. Run it again for the current draft.',
        'config.label': 'Composer enhancements',
        'config.predict.title': 'Composer prediction',
        'config.predict.enabled': 'Enable composer prediction',
        'config.predict.model': 'Prediction model',
        'config.predict.maxSuggestions': 'Suggestion count',
        'config.enhance.title': 'Prompt enhancement',
        'config.enhance.model': 'Enhancement model',
        'config.enhance.reasoning': 'Reasoning effort',
        'config.predict.reasoning': 'Reasoning effort',
        'config.save': 'Save',
        'config.on': 'On',
        'config.off': 'Off',
        'config.saving': 'Saving...',
        'config.saved': 'Saved',
        'config.saveFailed': 'Could not save the settings. Please try again.',
        'config.error.invalidModel': 'The selected model is not in the catalog. Choose another model.',
        'config.error.modelsUnavailable': 'The model catalog is unavailable right now. Try again later.',
        'config.error.settingsUnavailable': 'The Host did not provide writable settings for this plugin.',
        'config.dirty': 'Unsaved changes',
        'config.reset': 'Reset to defaults',
        'config.loading': 'Loading settings...',
        'config.loadFailed': 'Settings could not be loaded.',
        'config.retry': 'Retry',
        'config.modelsLoading': 'Loading models...',
        'config.modelsFailed': 'The model list could not be loaded.',
        'config.invalid': 'Check the highlighted fields.',
        'config.effort.follow': 'Follow current session',
        'config.cacheWarning': 'Changing the model or reasoning effort may prevent reuse of the session’s prefix cache and increase the cost per call.',
        'config.effort.off': 'Off',
        'config.effort.minimal': 'Minimal',
        'config.effort.low': 'Low',
        'config.effort.medium': 'Medium',
        'config.effort.high': 'High',
        'config.effort.xhigh': 'Extra high',
        'config.effort.max': 'Max',
      },
      zh: {
        label: '增强提示词',
        predictLabel: '输入预测',
        enhancing: '增强中...',
        result: '增强结果',
        closeResult: '关闭',
        copyResult: '复制增强结果',
        stopResult: '停止',
        replaceResult: '替换草稿',
        replaceReferenceNote: '替换草稿会把其中的 @ 引用转为纯文本。',
        hoverIdle: '把当前草稿改写成更清晰、更完整的提示词。',
        hoverSettings: '模型和思考档位可在 插件 → 输入区增强 中修改。',
        copiedResult: '已复制增强结果',
        copyError: '无法复制，请选择文字后手动复制。',
        blocked: '请等待当前消息发送完成',
        tooShort: '请输入更多文本，进行增强',
        tooLong: '草稿过长，请缩短后再试',
        accept: '按 Tab 采纳该建议',
        more: '按 Alt+↓ 查看下一条建议',
        ready: '建议：{text}。按 Tab 采纳，Alt+↓ 或 Alt+↑ 切换。',
        readyOne: '建议：{text}。按 Tab 采纳。',
        predicting: '正在预测中……',
        predictError: '预测请求错误',
        followSession: '跟随当前会话',
        unavailableModel: '已保存的模型（不在目录）',
        modelSearch: '搜索模型或服务商', clearSearch: '清除搜索', noMatches: '没有匹配的模型',
        modelsFailed: '模型列表加载失败',
        retry: '重试',
        configureModel: '配置模型',
        'error.default': '增强提示词失败，请稍后重试',
        'error.network': '网络连接异常，请检查网络后重试',
        'error.timeout': '请求超时，请稍后重试',
        'error.unauthorized': '登录状态已失效，请重新登录后重试',
        'error.rateLimit': '请求过于频繁，请稍后再试',
        'error.server': '服务暂时不可用，请稍后重试',
        'error.cancelled': '增强提示词已取消',
        'error.truncated': '模型输出被截断，已保留原文',
        'error.empty': '模型没有返回内容，已保留原文',
        'error.noModel': '没有可用的模型，请先在输入框选择模型',
        'error.modelUnavailable': '所选模型不在当前模型目录中，请重新选择',
        'error.historyUnavailable': '读取会话历史失败，请重试或先打开该会话',
        'error.draftChanged': '增强期间草稿已改动，请重新增强',
        'config.label': '输入区增强',
        'config.predict.title': '输入预测',
        'config.predict.enabled': '启用输入预测',
        'config.predict.model': '预测模型',
        'config.predict.maxSuggestions': '候选数量',
        'config.enhance.title': '增强提示词',
        'config.enhance.model': '增强模型',
        'config.enhance.reasoning': '思考强度',
        'config.predict.reasoning': '思考强度',
        'config.save': '保存',
        'config.on': '开启',
        'config.off': '关闭',
        'config.saving': '正在保存...',
        'config.saved': '已保存',
        'config.saveFailed': '配置保存失败，请稍后重试',
        'config.error.invalidModel': '所选模型不在当前目录里，请重新选择',
        'config.error.modelsUnavailable': '模型目录暂时不可用，请稍后重试',
        'config.error.settingsUnavailable': '宿主没有提供可写的配置',
        'config.dirty': '有未保存的修改',
        'config.reset': '恢复默认值',
        'config.loading': '正在读取配置…',
        'config.loadFailed': '配置读取失败',
        'config.retry': '重试',
        'config.modelsLoading': '正在加载模型…',
        'config.modelsFailed': '模型列表加载失败',
        'config.invalid': '请检查标红的字段',
        'config.effort.follow': '跟随当前会话',
        'config.cacheWarning': '更改模型或思考强度后，可能无法复用当前会话的前缀缓存，单次调用成本可能升高。',
        'config.effort.off': '关闭思考',
        'config.effort.minimal': '最低',
        'config.effort.low': '低',
        'config.effort.medium': '中',
        'config.effort.high': '高',
        'config.effort.xhigh': '超高',
        'config.effort.max': '最高',
      },
    }

    let settings = null
    let settingsRevision = 0
    const settingsListeners = new Set()

    function subscribeSettings(listener) {
      settingsListeners.add(listener)
      return () => settingsListeners.delete(listener)
    }

    function readSettings() {
      return settings
    }

    function publishSettings(value) {
      settingsRevision += 1
      settings = value
      for (const listener of settingsListeners) listener()
    }

    function useSettings() {
      return React.useSyncExternalStore(subscribeSettings, readSettings, readSettings)
    }

    async function fetchJson(path, options) {
      const response = await fetch(path, options)
      if (!response.ok) {
        const payload = await response.json().catch(() => null)
        const error = new Error(typeof payload?.reason === 'string' ? payload.reason : `HTTP ${response.status}`)
        error.status = response.status
        error.reason = payload?.reason
        error.field = payload?.field
        throw error
      }
      return await response.json()
    }

    async function loadSettings(signal) {
      const revision = ++settingsRevision
      try {
        const value = await fetchJson(SETTINGS_ENDPOINT, { signal })
        if (!signal?.aborted && revision === settingsRevision) publishSettings(value)
      } catch {
        if (!signal?.aborted && revision === settingsRevision && settings === null) publishSettings(null)
      }
    }

    const modelKey = ({ provider, model }) => JSON.stringify([provider, model])
    const followSessionKey = modelKey({ provider: '', model: '' })
    const routeKey = (provider, model) => modelKey({ provider, model })
    const splitRouteKey = (key) => {
      const [provider, model] = JSON.parse(key)
      return { provider, model }
    }

    // The placeholder sits where the ghost starts, so it hides exactly while a ghost is on screen.
    const PREDICTION_CSS = '[data-composer-card]:has([data-composer-prediction]) [data-composer-placeholder]{visibility:hidden !important}'
      + '.dep-predict-retry{box-sizing:border-box;display:inline-flex;align-items:center;height:22px;padding:0 8px;margin-left:8px;border:.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-md,6px);background:transparent;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:20px;cursor:pointer;pointer-events:auto;vertical-align:middle;user-select:none}'
      + '.dep-predict-retry:hover{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover)}'

    const NO_PREDICTION = { status: 'idle', turn: 0, items: [], index: 0 }
    const HIDDEN_VIEW = { kind: 'hidden' }
    const IDLE_CARET = { focused: false, atEnd: null }

    // The replica never paints the draft: it only reserves the space the draft occupies.
    const REPLICA_STYLE = {
      position: 'absolute',
      boxSizing: 'border-box',
      overflow: 'hidden',
      margin: 0,
      border: 0,
      pointerEvents: 'none',
      userSelect: 'none',
      zIndex: 2,
      color: 'transparent',
    }

    const GHOST_TEXT_STYLE = {
      color: 'var(--dsw-alias-label-caption)',
      opacity: 0.9,
    }

    // Relative type sizes keep the hint in step with the DSH composer's own font size.
    const HINT_GROUP_STYLE = {
      display: 'inline-block',
      marginLeft: '8px',
      fontSize: '0.7333em',
      lineHeight: 1.45,
      verticalAlign: 'text-bottom',
      whiteSpace: 'nowrap',
    }

    const KEYCAP_STYLE = {
      display: 'inline-block',
      padding: '0 0.45em',
      borderRadius: '0.36em',
      border: '1px solid var(--dsw-alias-border-l2)',
      color: 'var(--dsw-alias-label-tertiary)',
      background: 'transparent',
      fontSize: 'inherit',
      lineHeight: 'inherit',
      verticalAlign: 'text-bottom',
    }

    const HINT_SEPARATOR_STYLE = {
      display: 'inline-block',
      margin: '0 0.35em',
      color: 'var(--dsw-alias-label-tertiary)',
      verticalAlign: 'text-bottom',
    }

    const BADGE_STYLE = {
      display: 'inline-block',
      position: 'relative',
      top: '-0.25em',
      marginLeft: '8px',
      fontSize: '0.6667em',
      lineHeight: '1.4',
      color: 'var(--dsw-alias-label-tertiary)',
      opacity: 0.8,
      verticalAlign: 'text-bottom',
    }

    const LIVE_REGION_STYLE = {
      position: 'absolute',
      width: 1,
      height: 1,
      padding: 0,
      margin: -1,
      overflow: 'hidden',
      clipPath: 'inset(50%)',
      whiteSpace: 'nowrap',
    }

    // Everything that decides where glyphs land, read from the editor so the replica wraps like it.
    const REPLICA_PROPS = [
      'boxSizing',
      'paddingTop',
      'paddingRight',
      'paddingBottom',
      'paddingLeft',
      'borderTopWidth',
      'borderRightWidth',
      'borderBottomWidth',
      'borderLeftWidth',
      'fontFamily',
      'fontSize',
      'fontWeight',
      'fontStyle',
      'fontStretch',
      'fontVariantCaps',
      'fontVariantNumeric',
      'fontVariantEastAsian',
      'fontVariantLigatures',
      'fontVariantPosition',
      'fontVariantAlternates',
      'fontKerning',
      'fontOpticalSizing',
      'fontFeatureSettings',
      'fontVariationSettings',
      'lineHeight',
      'letterSpacing',
      'wordSpacing',
      'textTransform',
      'textIndent',
      'textAlign',
      'textRendering',
      'tabSize',
      'whiteSpace',
      'whiteSpaceCollapse',
      'textWrap',
      'wordBreak',
      'overflowWrap',
      'lineBreak',
      'hyphens',
      'direction',
      'unicodeBidi',
      'WebkitFontSmoothing',
    ]
    const BLOCK_PROPS = ['marginTop', 'marginRight', 'marginBottom', 'marginLeft', ...REPLICA_PROPS]
    // An inline wrapper is invisible to layout when these match its parent and it has no box.
    const NEUTRAL_PROPS = [
      'fontFamily',
      'fontSize',
      'fontWeight',
      'fontStyle',
      'letterSpacing',
      'wordSpacing',
      'lineHeight',
      'verticalAlign',
    ]
    const ZERO_BOX_PROPS = [
      'paddingTop',
      'paddingRight',
      'paddingBottom',
      'paddingLeft',
      'borderTopWidth',
      'borderRightWidth',
      'borderBottomWidth',
      'borderLeftWidth',
      'marginTop',
      'marginRight',
      'marginBottom',
      'marginLeft',
    ]

    function composerElementsNear(anchor) {
      if (typeof document === 'undefined') return null
      if (anchor === null || anchor === undefined || !anchor.isConnected) return null
      const card = anchor.closest('[data-composer-card]')
      if (card === null) return null
      const editor = card.querySelector('[contenteditable="true"]') || card.querySelector('[role="textbox"]')
      return editor === null ? null : { card, editor }
    }

    function predictionSuffix(candidate, draft) {
      if (candidate === '' || (draft !== '' && !candidate.startsWith(draft))) return ''
      return candidate.slice(draft.length)
    }

    function predictionSnapshot(value) {
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return null
      const status = value.status
      const turn = Number.isInteger(value.turn) ? value.turn : 0
      const items = Array.isArray(value.items)
        ? value.items.filter((item) => typeof item === 'string' && item !== '')
        : []
      if (status === 'ready' && items.length > 0) return { status, turn, items }
      if (status === 'error') {
        return { status, turn, items: [], ...typeof value.reason === 'string' && value.reason !== '' ? { reason: value.reason } : {} }
      }
      if (status === 'pending' || status === 'waiting') return { status: 'pending', turn, items: [] }
      return { status: 'idle', turn, items: [] }
    }

    // Back off between persisted prediction polls so a slow prediction does not keep
    // hammering the Host at a fixed cadence.
    function predictionPollDelay(polls) {
      const exponent = Math.max(0, Math.min(polls - 1, 10))
      return Math.min(PREDICTION_POLL_MAX_MS, PREDICTION_POLL_INITIAL_MS * 2 ** exponent)
    }

    // Decide what to do after one persisted prediction poll. Pending polls are bounded by
    // both a poll count and elapsed time; hitting either bound becomes a visible error
    // instead of a forever-spinning state, and a hidden tab schedules nothing
    // (visibilitychange restarts the effect when visible).
    function predictionPollStep(fetched, polls, hidden, elapsedMs = 0) {
      if (fetched.status !== 'pending') return { snapshot: fetched, schedule: false, polls }
      if (polls >= PREDICTION_POLL_LIMIT || elapsedMs >= PREDICTION_POLL_BUDGET_MS) {
        return { snapshot: { status: 'error', turn: fetched.turn, items: [] }, schedule: false, polls }
      }
      if (hidden) return { snapshot: fetched, schedule: false, polls }
      return { snapshot: fetched, schedule: true, polls: polls + 1 }
    }

    // The persisted snapshot is the only source of truth. UI actions never rewrite it;
    // this is the sole place a newer snapshot replaces the held one.
    function applySnapshot(previous, snapshot) {
      if (snapshot.turn < previous.turn) return previous
      if (snapshot.status !== 'ready' || snapshot.items.length === 0) return { ...snapshot, index: 0 }
      const index = snapshot.turn === previous.turn ? Math.min(previous.index, snapshot.items.length - 1) : 0
      return { ...snapshot, index }
    }

    async function fetchPredictionRetry({ sessionId, turn }) {
      const response = await fetch(PREDICTION_STATE_ENDPOINT, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ sessionId, action: 'retry', ...(Number.isInteger(turn) && turn > 0 ? { turn } : {}) }),
      })
      if (!response.ok) return null
      return predictionSnapshot(await response.json().catch(() => null))
    }

    // What the user sees is a pure function of the snapshot, the draft, and the caret.
    // The suggestion continues the draft at its end, so it needs one of two anchors: an empty
    // draft, where the whole candidate is the suggestion, or a caret known to sit at the end.
    // A caret that has not landed in the editor yet (null) or sits elsewhere (false) is no anchor.
    function deriveView({ prediction, draft, focused, caretAtEnd, enabled, running }) {
      if (!enabled || running) return HIDDEN_VIEW
      const empty = draft === ''
      if (prediction.status === 'pending') return empty && !focused ? { kind: 'pending' } : HIDDEN_VIEW
      if (prediction.status === 'error') {
        return empty && !focused ? { kind: 'error', ...prediction.reason ? { reason: prediction.reason } : {} } : HIDDEN_VIEW
      }
      if (prediction.status !== 'ready' || prediction.items.length === 0) return HIDDEN_VIEW
      if (!empty && caretAtEnd !== true) return HIDDEN_VIEW
      const index = Math.min(Math.max(prediction.index, 0), prediction.items.length - 1)
      const candidate = prediction.items[index]
      const suffix = predictionSuffix(candidate, draft)
      if (suffix === '') return HIDDEN_VIEW
      return { kind: 'suggestion', candidate, suffix, index, count: prediction.items.length }
    }

    // true: the caret sits at the end of the draft; false: it sits elsewhere inside the editor;
    // null: the selection is not in the editor, so where the caret sits is unknown.
    function caretAtDraftEnd(editor, draft) {
      const selection = window.getSelection()
      if (selection === null || selection.rangeCount === 0) return null
      const range = selection.getRangeAt(0)
      if (!editor.contains(range.startContainer)) return null
      if (!selection.isCollapsed) return false
      const before = range.cloneRange()
      before.selectNodeContents(editor)
      before.setEnd(range.startContainer, range.startOffset)
      const length = typeof before.cloneContents === 'function'
        ? draftFlowTextOf(before.cloneContents()).length
        : before.toString().length
      return length >= draft.length
    }

    function cssName(property) {
      return property.replace(/[A-Z]/gu, (letter) => `-${letter.toLowerCase()}`)
    }

    function styleMap(element, properties) {
      const computed = window.getComputedStyle(element)
      const map = {}
      for (const property of properties) map[property] = computed.getPropertyValue(cssName(property))
      return map
    }

    // The editor draws line breaks as <br> or as separate blocks; the replica draws the same
    // draft as one paragraph, so both are read as the newline-joined text the input state holds.
    function draftTextOf(node) {
      if (node === null || node === undefined) return ''
      if (node.nodeType === 3) return node.nodeValue ?? ''
      if (node.nodeType === 1 && node.tagName === 'BR') {
        return typeof node.getAttribute === 'function' && node.getAttribute('data-lexical-managed-linebreak') !== null ? '' : '\n'
      }
      const children = node.childNodes
      if (children === undefined || children === null) return node.textContent ?? ''
      let text = ''
      for (const child of children) text += draftTextOf(child)
      return text
    }

    function draftFlowTextOf(root) {
      const children = root.childNodes
      if (children === undefined || children === null) return root.textContent ?? ''
      let text = ''
      let blocks = 0
      for (const child of children) {
        if (child.nodeType === 1) {
          if (blocks > 0) text += '\n'
          blocks += 1
        }
        text += draftTextOf(child)
      }
      return text
    }

    // The replica only lines up when the editor shows the draft as one flow of plain text.
    function plainDraftOf(editor, draft) {
      if (draftFlowTextOf(editor) !== draft) return null
      const computedByNode = new Map()
      const neutralByNode = new Map()
      const computedOf = (node) => {
        let computed = computedByNode.get(node)
        if (computed === undefined) {
          computed = window.getComputedStyle(node)
          computedByNode.set(node, computed)
        }
        return computed
      }
      const neutralOf = (node) => {
        let map = neutralByNode.get(node)
        if (map === undefined) {
          const computed = computedOf(node)
          map = {}
          for (const property of NEUTRAL_PROPS) map[property] = computed.getPropertyValue(cssName(property))
          neutralByNode.set(node, map)
        }
        return map
      }
      let blockStyle = null
      for (const element of editor.querySelectorAll('*')) {
        if (element.tagName === 'BR') continue
        const style = computedOf(element)
        if (element.parentElement === editor) {
          if (style.display !== 'block') return null
          const current = BLOCK_PROPS.map((property) => style.getPropertyValue(cssName(property)))
          if (blockStyle === null) blockStyle = current
          else if (current.some((value, index) => value !== blockStyle[index])) return null
          continue
        }
        if (style.display !== 'inline') return null
        const own = neutralOf(element)
        const parent = neutralOf(element.parentElement)
        if (NEUTRAL_PROPS.some((property) => own[property] !== parent[property])) return null
        if (ZERO_BOX_PROPS.some((property) => style.getPropertyValue(cssName(property)) !== '0px')) return null
      }
      return draft
    }

    function offsetOriginOf(node, stop) {
      for (let element = node.parentElement; element !== null && element !== stop; element = element.parentElement) {
        if (window.getComputedStyle(element).position !== 'static') return element
      }
      return stop
    }

    // The part of the editor the user can see: everything past a scrolling ancestor is cut off.
    function visibleClip(card, editor, editorRect) {
      for (let element = editor.parentElement; element !== null && element !== card; element = element.parentElement) {
        const style = window.getComputedStyle(element)
        if (style.overflowX === 'visible' && style.overflowY === 'visible') continue
        const rect = element.getBoundingClientRect()
        const clip = {
          top: Math.max(0, rect.top - editorRect.top),
          right: Math.max(0, editorRect.right - rect.right),
          bottom: Math.max(0, editorRect.bottom - rect.bottom),
          left: Math.max(0, rect.left - editorRect.left),
        }
        return clip.top + clip.right + clip.bottom + clip.left > 0 ? clip : null
      }
      return null
    }

    // Where the replica goes and how it typesets, measured against the box that positions it.
    function measureReplica(anchor, card, editor) {
      const origin = offsetOriginOf(anchor, card)
      const originRect = origin.getBoundingClientRect()
      const editorRect = editor.getBoundingClientRect()
      const block = editor.lastElementChild
      return {
        left: editorRect.left - originRect.left - origin.clientLeft,
        top: editorRect.top - originRect.top - origin.clientTop,
        width: editorRect.width,
        height: editorRect.height,
        clip: visibleClip(card, editor, editorRect),
        root: styleMap(editor, REPLICA_PROPS),
        block: block === null ? null : styleMap(block, BLOCK_PROPS),
      }
    }

    function sameStyleMap(left, right) {
      if (left === right) return true
      if (left === null || right === null) return false
      const keys = Object.keys(left)
      if (keys.length !== Object.keys(right).length) return false
      return keys.every((key) => left[key] === right[key])
    }

    function sameClip(left, right) {
      if (left === right) return true
      if (left === null || right === null) return false
      return left.top === right.top && left.right === right.right && left.bottom === right.bottom && left.left === right.left
    }

    function sameFrame(left, right) {
      return left !== null
        && left.left === right.left
        && left.top === right.top
        && left.width === right.width
        && left.height === right.height
        && sameClip(left.clip, right.clip)
        && sameStyleMap(left.root, right.root)
        && sameStyleMap(left.block, right.block)
    }

    // The ghost replica is absolutely positioned, so it cannot grow the editor
    // by itself. Its own box is sized to the editor height, so the content height
    // has to come from the paragraph inside it (plus the replica's own padding and
    // borders); otherwise a previously taller editor would never shrink back.
    function replicaContentHeight(host) {
      if (host === null || host === undefined) return 0
      const paragraph = host.firstElementChild
      if (paragraph === null || paragraph === undefined || typeof paragraph.getBoundingClientRect !== 'function') {
        const height = Number(host.scrollHeight)
        return Number.isFinite(height) ? height : 0
      }
      const box = paragraph.getBoundingClientRect()
      const height = Number(box?.height)
      if (!Number.isFinite(height)) return 0
      const hostStyle = window.getComputedStyle(host)
      const paragraphStyle = window.getComputedStyle(paragraph)
      const px = (style, name) => {
        const value = Number.parseFloat(style.getPropertyValue(name))
        return Number.isFinite(value) ? value : 0
      }
      return height
        + px(paragraphStyle, 'margin-top') + px(paragraphStyle, 'margin-bottom')
        + px(hostStyle, 'padding-top') + px(hostStyle, 'padding-bottom')
        + px(hostStyle, 'border-top-width') + px(hostStyle, 'border-bottom-width')
    }

    const SUGGESTION_HINT_KEYS = ['Tab', 'Alt+↓', 'Alt+↑']

    function suggestionHintKeys(count) {
      return count > 1 ? SUGGESTION_HINT_KEYS : SUGGESTION_HINT_KEYS.slice(0, 1)
    }

    function suggestionHintText(count) {
      return suggestionHintKeys(count).join(' / ')
    }

    const ENHANCE_CSS = [
      '.dse-root{position:relative;display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto}',
      '.dse-button{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;padding:0;border:0;border-radius:var(--dsw-radius-md,8px);background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;transition:background-color .12s,color .12s}',
      '.dse-button:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}',
      '.dse-button:active:not(:disabled){background:var(--dsw-alias-interactive-bg-active)}',
      '.dse-root button:focus-visible,.dse-result button:focus-visible,.dse-resultText:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--dsw-alias-brand-primary));outline-offset:2px}',
      '.dse-button:disabled{cursor:default}',
      '.dse-button[data-state="busy"]{color:var(--dsw-alias-state-business-primary)}',
      '.dse-button[data-state="idle"]:hover{color:var(--dsw-alias-state-business-primary)}',
      '.dse-button[aria-expanded="true"]{color:var(--dsw-alias-state-business-primary)}',
      '.dse-spinner{animation:dse-spin .9s linear infinite;transform-origin:center}',
      '@keyframes dse-spin{to{transform:rotate(360deg)}}',
      '@media (prefers-reduced-motion:reduce){.dse-spinner{animation:none}}',
      '.dse-error{position:absolute;right:0;bottom:calc(100% + 10px);z-index:20;width:max-content;max-width:min(280px,60vw);padding:6px 9px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md,8px);background:var(--dsw-specific-menu,var(--dsw-alias-bg-layer-2));box-shadow:var(--dsw-elevation-panel);color:var(--dsw-alias-label-primary);font-size:12px;line-height:18px;white-space:normal;cursor:pointer}',
      '.dse-result{position:fixed;top:0;left:0;z-index:20;width:min(390px,70vw);box-sizing:border-box;padding:14px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-lg,12px);background:var(--dsw-alias-bg-layer-1);box-shadow:var(--dsw-elevation-panel);color:var(--dsw-alias-label-primary);white-space:normal;user-select:text}',
      '.dse-resultHandle{margin:-14px -14px 0;padding:14px 14px 0;font-size:14px;line-height:20px;cursor:grab;touch-action:none;user-select:none}',
      '.dse-resultHandle[data-dragging]{cursor:grabbing}',
      '.dse-resultText{margin:8px 0 12px;max-height:min(280px,35vh);overflow:auto;overflow-wrap:anywhere;white-space:pre-wrap;font-size:14px;line-height:24px}',
      '.dse-resultActions{display:flex;justify-content:flex-end;flex-wrap:wrap;gap:8px}',
      '.dse-resultActions button{min-height:32px;padding:0 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md,8px);background:transparent;color:inherit;font:inherit;cursor:pointer}',
      '.dse-resultActions button:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}',
      '.dse-resultActions button:disabled{opacity:.5;cursor:default}',
      '.dse-resultActions button[data-primary="true"]{border-color:transparent;color:var(--dsw-alias-state-business-primary);background:var(--dsw-alias-interactive-bg-hover)}',
      '.dse-copyStatus:not(:empty){margin-top:8px;font-size:12px;line-height:18px}',
      '.dse-replaceNote{margin-top:8px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}',
      '.dse-hover{display:grid;gap:4px;max-width:260px;font-size:12px;line-height:18px}',
      '.dse-hoverTitle{font-size:13px;font-weight:500}',
      '.dse-hoverText{color:var(--dsw-alias-label-secondary)}',
    ].join('')

    const iconProps = {
      width: 15, height: 15, viewBox: '0 0 24 24',
      fill: 'none', stroke: 'currentColor', 'aria-hidden': true,
    }

    function StarIcon() {
      return h('svg', iconProps, h('path', {
        d: 'M12 2 20.66 17H3.34Z M12 22 3.34 7h17.32Z',
        strokeWidth: 1.8, strokeLinejoin: 'round',
      }))
    }

    function SpinnerIcon() {
      return h('svg', { ...iconProps, className: 'dse-spinner' }, h('circle', {
        cx: 12, cy: 12, r: 8, strokeWidth: 2.4, strokeLinecap: 'round', strokeDasharray: '36 16',
      }))
    }

    function buttonState({ busy, phase, draft }) {
      if (busy) return { mode: 'busy', disabled: true, label: 'enhancing' }
      if (draft.trim().length === 0) return { mode: 'empty', disabled: true, label: 'tooShort' }
      if (phase !== 'plain') return { mode: 'blocked', disabled: true, label: 'blocked' }
      if (draft.length > MAX_ENHANCE_CHARS) return { mode: 'long', disabled: true, label: 'tooLong' }
      return { mode: 'idle', disabled: false, label: 'label' }
    }

    function enhanceMessageKey(code) {
      const keys = {
        network: 'error.network',
        timeout: 'error.timeout',
        unauthorized: 'error.unauthorized',
        forbidden: 'error.unauthorized',
        'rate-limit': 'error.rateLimit',
        rateLimit: 'error.rateLimit',
        server: 'error.server',
        cancelled: 'error.cancelled',
        truncated: 'error.truncated',
        empty: 'error.empty',
        'no-model': 'error.noModel',
        'model-unavailable': 'error.modelUnavailable',
        'history-unavailable': 'error.historyUnavailable',
        'too-short': 'tooShort',
        'too-long': 'tooLong',
        'draft-changed': 'error.draftChanged',
      }
      return keys[code] ?? 'error.default'
    }

    function enhanceParseFrame(frame) {
      const data = frame
        .split(/\r?\n/)
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trimStart())
        .join('\n')
      if (data === '') return undefined
      try {
        return JSON.parse(data)
      } catch {
        return undefined
      }
    }

    function enhanceParseSseText(raw, onDelta, onReset) {
      let carried = ''
      for (const frame of raw.split(/\r?\n\r?\n/)) {
        const event = enhanceParseFrame(frame)
        if (event === undefined) continue
        if (event.type === 'reset') {
          carried = ''
          onReset?.()
          continue
        }
        if (event.type === 'delta' && typeof event.text === 'string') {
          carried += event.text
          onDelta?.(event.text)
          continue
        }
        if (event.type === 'done') {
          const text = typeof event.text === 'string' && event.text !== '' ? event.text : carried
          return text === '' ? { error: 'empty' } : { text }
        }
        if (event.type === 'error') {
          return { error: typeof event.code === 'string' && event.code !== '' ? event.code : 'default' }
        }
      }
      return { error: 'default' }
    }

    async function consumeEnhanceSse(body, signal, onDelta, onReset) {
      const reader = body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      let carried = ''

      const apply = (event) => {
        if (event.type === 'reset') {
          carried = ''
          onReset?.()
          return undefined
        }
        if (event.type === 'delta' && typeof event.text === 'string') {
          carried += event.text
          onDelta?.(event.text)
          return undefined
        }
        if (event.type === 'done') {
          const text = typeof event.text === 'string' && event.text !== '' ? event.text : carried
          return text === '' ? { error: 'empty' } : { text }
        }
        if (event.type === 'error') {
          return { error: typeof event.code === 'string' && event.code !== '' ? event.code : 'default' }
        }
        return undefined
      }

      try {
        for (;;) {
          if (signal.aborted) return { error: 'cancelled' }
          const { done, value } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          let boundary = buffer.indexOf('\n\n')
          while (boundary >= 0) {
            const frame = buffer.slice(0, boundary)
            buffer = buffer.slice(boundary + 2)
            const event = enhanceParseFrame(frame)
            if (event !== undefined) {
              const outcome = apply(event)
              if (outcome !== undefined) return outcome
            }
            boundary = buffer.indexOf('\n\n')
          }
        }
        buffer += decoder.decode()
        if (buffer.trim() !== '') {
          const event = enhanceParseFrame(buffer)
          if (event !== undefined) {
            const outcome = apply(event)
            if (outcome !== undefined) return outcome
          }
        }
        return { error: 'default' }
      } finally {
        try {
          await reader.cancel()
        } catch {}
        reader.releaseLock()
      }
    }

    async function fetchEnhanceEvents({ text, sessionId, signal, onDelta, onReset }) {
      let response
      try {
        response = await fetch(ENHANCE_ENDPOINT, {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'text/event-stream' },
          body: JSON.stringify({ sessionId, text }),
          signal,
        })
      } catch {
        return { error: signal.aborted ? 'cancelled' : 'network' }
      }

      if (!response.ok) {
        const payload = await response.json().catch(() => null)
        if (signal.aborted) return { error: 'cancelled' }
        if (typeof payload?.reason === 'string' && payload.reason !== '') return { error: payload.reason }
        if (response.status === 401 || response.status === 403) return { error: 'unauthorized' }
        if (response.status === 429) return { error: 'rate-limit' }
        if (response.status >= 500) return { error: 'server' }
        return { error: 'default' }
      }

      const contentType = response.headers.get('content-type') ?? ''
      if (!contentType.includes('text/event-stream')) {
        const payload = await response.json().catch(() => null)
        if (signal.aborted) return { error: 'cancelled' }
        if (typeof payload?.text === 'string' && payload.text !== '') return { text: payload.text }
        if (typeof payload?.reason === 'string' && payload.reason !== '') return { error: payload.reason }
        return { error: 'default' }
      }

      if (response.body === null) {
        const raw = await response.text().catch(() => '')
        if (signal.aborted) return { error: 'cancelled' }
        return enhanceParseSseText(raw, onDelta, onReset)
      }

      return consumeEnhanceSse(response.body, signal, onDelta, onReset)
    }

    function initialEnhancePanelX(viewportWidth, panelWidth) {
      return Math.max(0, Math.round((viewportWidth - panelWidth) / 2))
    }

    function EnhanceResult(props) {
      const {
        id, t, text, streaming, copyStatus,
        onClose, onCopy, onReplace, onStop, anchorRef, focusResult, referenceCount = 0,
      } = props
      const panelRef = React.useRef(null)
      const textRef = React.useRef(null)
      const positionRef = React.useRef({ x: 0, y: 0 })
      const dragRef = React.useRef(null)

      function placePanel(panel, x, y) {
        const viewport = panel.ownerDocument.documentElement
        x = Math.max(0, Math.min(viewport.clientWidth - panel.offsetWidth, x))
        y = Math.max(0, Math.min(viewport.clientHeight - panel.offsetHeight, y))
        positionRef.current = { x, y }
        panel.style.translate = `${x}px ${y}px`
      }

      React.useLayoutEffect(() => {
        const panel = panelRef.current
        const anchor = anchorRef.current
        const viewport = panel.ownerDocument.documentElement
        placePanel(panel, initialEnhancePanelX(viewport.clientWidth, panel.offsetWidth), 12)
        const { activeElement, body } = anchor.ownerDocument
        if (focusResult && (activeElement === anchor || activeElement === body)) {
          textRef.current.focus({ preventScroll: true })
        }
        const keepVisible = () => {
          panel.style.visibility = anchor.getClientRects().length === 0 ? 'hidden' : ''
          const { x, y } = positionRef.current
          placePanel(panel, x, y)
        }
        const view = panel.ownerDocument.defaultView
        const observer = new view.ResizeObserver(keepVisible)
        observer.observe(panel)
        observer.observe(anchor)
        view.addEventListener('resize', keepVisible)
        return () => {
          observer.disconnect()
          view.removeEventListener('resize', keepVisible)
        }
      }, [anchorRef, focusResult])

      function startDrag(event) {
        if (event.button !== 0 || !event.isPrimary || dragRef.current !== null) return
        const { x, y } = positionRef.current
        dragRef.current = { id: event.pointerId, offsetX: event.clientX - x, offsetY: event.clientY - y }
        event.currentTarget.setPointerCapture(event.pointerId)
        event.currentTarget.dataset.dragging = ''
      }

      function moveDrag(event) {
        const drag = dragRef.current
        if (drag?.id !== event.pointerId) return
        placePanel(panelRef.current, event.clientX - drag.offsetX, event.clientY - drag.offsetY)
      }

      function stopDrag(event) {
        if (dragRef.current?.id !== event.pointerId) return
        dragRef.current = null
        delete event.currentTarget.dataset.dragging
      }

      const shownText = streaming && text === '' ? t('enhancing') : text
      const actions = streaming
        ? [
            h('button', { key: 'close', type: 'button', onClick: onClose }, t('closeResult')),
            h('button', { key: 'stop', type: 'button', onClick: onStop }, t('stopResult')),
          ]
        : [
            h('button', { key: 'close', type: 'button', onClick: onClose }, t('closeResult')),
            h('button', { key: 'copy', type: 'button', onClick: onCopy }, t('copyResult')),
            h('button', { key: 'replace', type: 'button', 'data-primary': 'true', onClick: onReplace }, t('replaceResult')),
          ]

      const children = [
        h('h3', {
          className: 'dse-resultHandle',
          onPointerDown: startDrag,
          onPointerMove: moveDrag,
          onLostPointerCapture: stopDrag,
        }, t('result')),
        h('div', { ref: textRef, className: 'dse-resultText', tabIndex: 0 }, shownText),
        h('div', { className: 'dse-resultActions' }, ...actions),
        h('div', { className: 'dse-copyStatus', role: 'status' }, copyStatus === null ? '' : t(copyStatus)),
      ]
      if (!streaming && referenceCount > 0) {
        children.push(h('div', { className: 'dse-replaceNote', role: 'note' }, t('replaceReferenceNote')))
      }

      return h('section', {
        ref: panelRef,
        id,
        className: 'dse-result',
        'aria-label': t('result'),
        'data-state': streaming ? 'streaming' : 'ready',
      },
        ...children)
    }

    function EnhanceButton(props) {
      const { sessionId, useInput, useDocumentPortal, inputActions, t } = props
      const DocumentPortal = useDocumentPortal()
      const draft = useInput((state) => (state === undefined ? '' : state.draft || ''))
      const draftEmpty = draft.trim().length === 0
      const referenceCount = useInput((state) => (Array.isArray(state?.occurrences) ? state.occurrences.length : 0))
      const draftRev = useInput((state) => state?.draftRev)
      const phase = useInput((state) => (state === undefined ? 'plain' : state.phase))
      const [busy, setBusy] = React.useState(false)
      const [preview, setPreview] = React.useState(null)
      const [copyStatus, setCopyStatus] = React.useState(null)
      const [error, setError] = React.useState(null)
      const previewId = React.useId()
      const buttonRef = React.useRef(null)
      const abortRef = React.useRef(null)
      const busyRef = React.useRef(false)
      const mountedRef = React.useRef(true)
      const sequenceRef = React.useRef(0)
      const errorSequenceRef = React.useRef(0)
      const latestRef = React.useRef(null)
      latestRef.current = { sessionId, draft, draftRev, phase, preview }

      const raiseError = React.useCallback((key) => {
        errorSequenceRef.current += 1
        setError({ key, seq: errorSequenceRef.current })
      }, [])

      React.useEffect(() => {
        mountedRef.current = true
        return () => {
          mountedRef.current = false
          abortRef.current?.abort()
        }
      }, [])

      React.useEffect(() => {
        abortRef.current?.abort()
        abortRef.current = null
        busyRef.current = false
        sequenceRef.current += 1
        setBusy(false)
        setPreview(null)
        setCopyStatus(null)
        setError(null)
      }, [sessionId])

      React.useEffect(() => {
        if (phase === 'plain') return
        abortRef.current?.abort()
        abortRef.current = null
        busyRef.current = false
        setBusy(false)
        setPreview(null)
      }, [phase])

      React.useEffect(() => {
        if (draftEmpty) {
          setPreview(null)
          setCopyStatus(null)
        }
      }, [draftEmpty])

      React.useEffect(() => {
        if (error === null) return undefined
        const timer = setTimeout(() => setError(null), ERROR_VISIBLE_MS)
        return () => clearTimeout(timer)
      }, [error])

      const start = React.useCallback((event) => {
        const focusResult = event?.detail === 0
        const current = latestRef.current
        if (busyRef.current) return
        if (current.phase !== 'plain') return
        if (current.draft.trim().length === 0) return
        if (current.draft.length > MAX_ENHANCE_CHARS) return

        abortRef.current?.abort()
        const controller = new AbortController()
        abortRef.current = controller
        busyRef.current = true
        sequenceRef.current += 1
        const sequence = sequenceRef.current
        const targetSession = current.sessionId
        const sourceDraft = current.draft
        const sourceRev = current.draftRev
        setBusy(true)
        setPreview({ sessionId: targetSession, text: '', streaming: true, focusResult })
        setCopyStatus(null)
        setError(null)

        fetchEnhanceEvents({
          text: sourceDraft,
          sessionId: targetSession,
          signal: controller.signal,
          onDelta: (text) => {
            if (!mountedRef.current || controller.signal.aborted) return
            if (sequenceRef.current !== sequence) return
            if (latestRef.current.sessionId !== targetSession) return
            setPreview((previous) => previous !== null && previous.sessionId === targetSession
              ? { ...previous, text: previous.text + text }
              : previous)
          },
          onReset: () => {
            if (!mountedRef.current || controller.signal.aborted) return
            if (sequenceRef.current !== sequence) return
            if (latestRef.current.sessionId !== targetSession) return
            setPreview((previous) => previous !== null && previous.sessionId === targetSession
              ? { ...previous, text: '', streaming: true }
              : previous)
          },
        }).then((result) => {
          if (!mountedRef.current || controller.signal.aborted) return
          if (sequenceRef.current !== sequence) return
          if (latestRef.current.sessionId !== targetSession) return
          busyRef.current = false
          if (abortRef.current === controller) abortRef.current = null
          setBusy(false)

          if (result.error !== undefined) {
            setPreview(null)
            setCopyStatus(null)
            raiseError(enhanceMessageKey(result.error))
            return
          }

          const latest = latestRef.current
          if (latest.phase !== 'plain') {
            setPreview(null)
            return
          }
          if (latest.draft !== sourceDraft || latest.draftRev !== sourceRev) {
            setPreview(null)
            setCopyStatus(null)
            raiseError('error.draftChanged')
            return
          }

          setPreview({ sessionId: targetSession, text: result.text, streaming: false, focusResult })
          setError(null)
        }).catch(() => {
          if (!mountedRef.current || controller.signal.aborted) return
          if (sequenceRef.current !== sequence) return
          busyRef.current = false
          if (abortRef.current === controller) abortRef.current = null
          setBusy(false)
          setPreview(null)
          raiseError('error.default')
        })
      }, [raiseError])

      const stop = () => {
        const controller = abortRef.current
        if (!busyRef.current) return
        sequenceRef.current += 1
        busyRef.current = false
        abortRef.current = null
        controller?.abort()
        setBusy(false)
        setPreview(null)
        setCopyStatus(null)
        raiseError('error.cancelled')
      }
      const closePreview = () => {
        if (busyRef.current) {
          stop()
          return
        }
        setPreview(null)
        setCopyStatus(null)
        buttonRef.current?.focus()
      }
      const replaceDraft = () => {
        if (preview === null || preview.streaming === true || preview.sessionId !== sessionId) return
        if (typeof inputActions?.setDraft !== 'function') return
        try {
          inputActions.setDraft(preview.text)
        } catch {
          return
        }
        setPreview(null)
        setCopyStatus(null)
        try {
          const found = composerElementsNear(buttonRef.current)
          const editor = found?.editor ?? (typeof document === 'undefined'
            ? null
            : document.querySelector('[data-composer-card] [contenteditable="true"], [data-composer-card] [role="textbox"]'))
          editor?.focus()
        } catch {
        }
      }
      const copyPreview = async () => {
        let status = 'copiedResult'
        try {
          await navigator.clipboard.writeText(preview.text)
        } catch {
          status = 'copyError'
        }
        if (mountedRef.current && latestRef.current.preview === preview) setCopyStatus(status)
      }

      const state = buttonState({ busy, phase, draft })
      const label = t(state.label)
      const showingPreview = !draftEmpty && preview !== null && preview.sessionId === sessionId && phase === 'plain'
      const hoverContent = h('div', { className: 'dse-hover' },
        h('div', { className: 'dse-hoverTitle' }, t('label')),
        h('div', { className: 'dse-hoverText' }, t(state.mode === 'idle' ? 'hoverIdle' : state.label)),
        h('div', { className: 'dse-hoverText' }, t('hoverSettings')))

      if (state.mode === 'empty') return null

      const button = h('button', {
        ref: buttonRef,
        type: 'button',
        className: 'dse-button',
        title: label,
        'aria-label': label,
        'aria-busy': busy ? 'true' : undefined,
        'aria-expanded': showingPreview,
        'aria-controls': showingPreview ? previewId : undefined,
        disabled: state.disabled,
        'data-state': state.mode,
        onClick: showingPreview ? closePreview : start,
      }, busy ? h(SpinnerIcon) : h(StarIcon))
      const anchor = HoverCard === undefined ? button : h(HoverCard, {
        anchor: button,
        content: hoverContent,
        disabled: busy,
        surface: 'theme',
      })

      return h('span', {
        className: 'dse-root',
        'data-enhance-prompt': state.mode,
        onKeyDown: (event) => {
          if (!showingPreview || event.defaultPrevented || event.key !== 'Escape' || event.nativeEvent.isComposing) return
          event.preventDefault()
          event.stopPropagation()
          closePreview()
        },
      },
      error === null ? null : h('span', {
        className: 'dse-error',
        role: 'alert',
        onClick: () => setError(null),
      }, t(error.key)),
      anchor,
      showingPreview ? h(DocumentPortal, null, h(EnhanceResult, {
        id: previewId,
        anchorRef: buttonRef,
        focusResult: preview.focusResult,
        t,
        text: preview.text,
        streaming: preview.streaming === true,
        copyStatus,
        referenceCount,
        onClose: closePreview,
        onCopy: copyPreview,
        onReplace: replaceDraft,
        onStop: stop,
      })) : null)
    }

    function ComposerPrediction(props) {
      const { sessionId, useInput, useSession, inputActions, t, openPluginSettings, canOpenPluginSettings } = props
      const settings = useSettings()
      const prediction = settings?.values?.predict
      const predictionsEnabled = prediction?.enabled !== false
      const draft = useInput((state) => (state === undefined ? '' : state.draft || ''))
      const running = typeof useSession === 'function' ? useSession((state) => state?.running === true) : false
      const subagent = typeof useSession === 'function' ? useSession((state) => state?.subagent != null) : false
      const [snapshot, setSnapshot] = React.useState(NO_PREDICTION)
      const [caret, setCaret] = React.useState(IDLE_CARET)
      const [mirror, setMirror] = React.useState(null)
      const [frame, setFrame] = React.useState(null)
      const [revision, setRevision] = React.useState(0)

      const anchorRef = React.useRef(null)
      const replicaRef = React.useRef(null)
      const elements = () => composerElementsNear(anchorRef.current)

      React.useEffect(() => {
        if (typeof document === 'undefined') return undefined
        const update = () => {
          const found = elements()
          const focused = found !== null && found.editor.contains(document.activeElement)
          // A focus change invalidates what was known about the caret: the selection has not landed yet.
          setCaret((previous) => (previous.focused === focused ? previous : { focused, atEnd: null }))
        }
        update()
        document.addEventListener('focusin', update, true)
        document.addEventListener('focusout', update, true)
        return () => {
          document.removeEventListener('focusin', update, true)
          document.removeEventListener('focusout', update, true)
        }
      }, [sessionId])

      React.useEffect(() => {
        setSnapshot(NO_PREDICTION)
      }, [sessionId, subagent])

      React.useEffect(() => {
        if (sessionId === undefined || sessionId === null || !predictionsEnabled || running || subagent) return undefined
        if (typeof document !== 'undefined' && document.hidden === true) return undefined
        const controller = new AbortController()
        let cancelled = false
        let timer = null
        let polls = 0
        const startedAt = Date.now()

        const tick = async () => {
          let fetched = null
          try {
            const response = await fetch(PREDICTION_STATE_ENDPOINT, {
              method: 'POST',
              headers: { 'content-type': 'application/json', accept: 'application/json' },
              body: JSON.stringify({ sessionId }),
              signal: controller.signal,
            })
            if (response.ok) fetched = predictionSnapshot(await response.json().catch(() => null))
          } catch {
            fetched = null
          }
          if (cancelled) return
          if (fetched === null) {
            setSnapshot((previous) => applySnapshot(previous, { status: 'error', turn: previous.turn, items: [] }))
            return
          }
          const hidden = typeof document !== 'undefined' && document.hidden === true
          const step = predictionPollStep(fetched, polls, hidden, Date.now() - startedAt)
          polls = step.polls
          setSnapshot((previous) => applySnapshot(previous, step.snapshot))
          if (step.schedule) {
            timer = setTimeout(() => {
              if (typeof document !== 'undefined' && document.hidden === true) return
              void tick()
            }, predictionPollDelay(step.polls))
          }
        }

        void tick()
        return () => {
          cancelled = true
          if (timer !== null) clearTimeout(timer)
          controller.abort()
        }
      }, [sessionId, running, predictionsEnabled, revision])

      React.useEffect(() => {
        if (typeof document === 'undefined') return undefined
        const onVisibility = () => {
          if (!predictionsEnabled || running) return
          if (sessionId === undefined || sessionId === null) return
          setRevision((value) => value + 1)
        }
        document.addEventListener('visibilitychange', onVisibility)
        return () => document.removeEventListener('visibilitychange', onVisibility)
      }, [running, sessionId, predictionsEnabled, subagent])

      React.useLayoutEffect(() => {
        if (!caret.focused || typeof document === 'undefined') return undefined
        const update = () => {
          const found = elements()
          const atEnd = found === null ? null : caretAtDraftEnd(found.editor, draft)
          setCaret((previous) => (!previous.focused || previous.atEnd === atEnd ? previous : { focused: true, atEnd }))
        }
        update()
        document.addEventListener('selectionchange', update)
        return () => document.removeEventListener('selectionchange', update)
      }, [caret.focused, draft, sessionId])

      const { focused, atEnd } = caret
      const view = deriveView({ prediction: snapshot, draft, focused, caretAtEnd: atEnd, enabled: predictionsEnabled && !subagent, running })
      const wanted = view.kind !== 'hidden'

      // The replica mirrors the editor's own text; it only exists while the editor shows the draft as plain text.
      React.useLayoutEffect(() => {
        const found = wanted ? elements() : null
        if (found === null) {
          setMirror(null)
          return undefined
        }
        const update = () => setMirror(plainDraftOf(found.editor, draft))
        update()
        if (typeof MutationObserver !== 'function') return undefined
        const observer = new MutationObserver(update)
        observer.observe(found.editor, { childList: true, characterData: true, subtree: true })
        return () => observer.disconnect()
      }, [wanted, draft, sessionId, view.kind, focused])

      React.useLayoutEffect(() => {
        if (!wanted) return undefined
        const measure = () => {
          const found = elements()
          if (found === null) {
            setFrame(null)
            return
          }
          const next = measureReplica(anchorRef.current, found.card, found.editor)
          setFrame((previous) => (sameFrame(previous, next) ? previous : next))
        }
        measure()
        const found = elements()
        let observer
        if (found !== null && typeof ResizeObserver === 'function') {
          observer = new ResizeObserver(measure)
          observer.observe(found.card)
          observer.observe(found.editor)
        }
        window.addEventListener('resize', measure)
        found?.card.addEventListener('scroll', measure, { capture: true, passive: true })
        return () => {
          observer?.disconnect()
          window.removeEventListener('resize', measure)
          found?.card.removeEventListener('scroll', measure, true)
        }
      }, [wanted, draft, sessionId])

      // Accepting writes the suffix into the draft and nothing else: the next render derives
      // the rest, so deleting a character or the whole draft brings the suggestion back.
      const accept = () => {
        if (view.kind !== 'suggestion') return
        let inserted = false
        try {
          inserted = inputActions.insertText(view.suffix, inputActions.captureInsertion()) === true
        } catch {
          return
        }
        if (!inserted) return
        try {
          const found = elements()
          if (found !== null && !found.card.contains(document.activeElement)) found.editor.focus()
        } catch {
        }
      }

      const cycle = (delta) => {
        setSnapshot((previous) => {
          if (previous.items.length <= 1) return previous
          const index = (previous.index + delta + previous.items.length) % previous.items.length
          return { ...previous, index }
        })
      }

      const retryingRef = React.useRef(false)
      const retryPrediction = () => {
        if (sessionId === undefined || sessionId === null || retryingRef.current) return
        retryingRef.current = true
        setSnapshot((previous) => ({ status: 'pending', turn: previous.turn, items: [], index: 0 }))
        fetchPredictionRetry({ sessionId, turn: snapshot.turn })
          .then((fetched) => {
            if (fetched !== null) setSnapshot((previous) => applySnapshot(previous, fetched))
          })
          .catch(() => {})
          .finally(() => {
            retryingRef.current = false
            setRevision((value) => value + 1)
          })
      }

      const handlers = React.useRef(null)
      handlers.current = { accept, cycle, view }

      const visible = wanted && mirror !== null && frame !== null

      const reservationRef = React.useRef(null)

      React.useLayoutEffect(() => {
        if (!visible) return undefined
        return () => {
          const reserved = reservationRef.current
          if (reserved === null) return
          reserved.editor.style.minHeight = reserved.previous
          reservationRef.current = null
        }
      }, [visible])

      React.useLayoutEffect(() => {
        if (!visible) return
        const host = replicaRef.current
        const found = elements()
        if (host === null || found === null) return
        const contentHeight = replicaContentHeight(host)
        const needed = Number.isFinite(contentHeight) && contentHeight > 0.5 ? Math.ceil(contentHeight) : 0
        let reserved = reservationRef.current
        if (reserved === null || reserved.editor !== found.editor) {
          if (reserved !== null) reserved.editor.style.minHeight = reserved.previous
          reserved = {
            editor: found.editor,
            previous: found.editor.style.minHeight,
            floor: found.editor.getBoundingClientRect().height,
          }
          reservationRef.current = reserved
        }
        const floor = Number.isFinite(reserved.floor) ? reserved.floor : 0
        const target = needed > floor ? `${needed}px` : reserved.previous
        if (found.editor.style.minHeight !== target) found.editor.style.minHeight = target
      }, [visible, frame, view.suffix, view.count, view.index])

      React.useEffect(() => {
        if (!visible) return undefined
        const onKeyDown = (event) => {
          if (event.defaultPrevented) return
          if (event.isComposing === true || event.keyCode === 229) return
          const found = elements()
          if (found === null) return
          const target = typeof Node !== 'undefined' && event.target instanceof Node ? event.target : null
          const inEditor = found.editor.contains(document.activeElement)
          const inCard =
            found.card.contains(document.activeElement) || (target !== null && found.card.contains(target))
          if (!inCard) return
          const current = handlers.current
          if (event.altKey && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
            if (current.view.kind !== 'suggestion' || current.view.count <= 1) return
            event.preventDefault()
            event.stopPropagation()
            current.cycle(event.key === 'ArrowDown' ? 1 : -1)
            return
          }
          if (event.key !== 'Tab' || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return
          if (!inEditor || current.view.kind !== 'suggestion') return
          event.preventDefault()
          event.stopPropagation()
          current.accept()
        }
        document.addEventListener('keydown', onKeyDown, true)
        return () => {
          document.removeEventListener('keydown', onKeyDown, true)
        }
      }, [visible])

      if (subagent) return null

      const anchor = h('span', {
        ref: anchorRef,
        'data-composer-prediction-anchor': '',
        'aria-hidden': 'true',
        style: { display: 'none' },
      })

      if (!visible) return anchor

      const statusText = view.kind === 'pending'
        ? t('predicting')
        : view.kind === 'error'
          ? t(view.reason === 'model-unavailable' ? 'error.modelUnavailable' : 'predictError')
          : view.suffix

      const replicaStyle = {
        ...REPLICA_STYLE,
        ...frame.root,
        left: frame.left,
        top: frame.top,
        width: frame.width,
        height: frame.height,
        clipPath: frame.clip === null
          ? undefined
          : `inset(${frame.clip.top}px ${frame.clip.right}px ${frame.clip.bottom}px ${frame.clip.left}px)`,
      }
      const paragraphStyle = frame.block === null ? { margin: 0, padding: 0, color: 'transparent' } : { ...frame.block, color: 'transparent' }
      const canConfigureModel = view.kind === 'error'
        && view.reason === 'model-unavailable'
        && typeof openPluginSettings === 'function'
        && (typeof canOpenPluginSettings !== 'function' || canOpenPluginSettings())
      const retryButton = h('button', {
        type: 'button',
        className: 'dep-predict-retry',
        onMouseDown: (event) => event.preventDefault(),
        onClick: (event) => {
          event.preventDefault()
          event.stopPropagation()
          retryPrediction()
        },
      }, t('retry'))
      const replicaChildren = view.kind === 'error'
        ? [
            h('span', { style: GHOST_TEXT_STYLE }, statusText),
            canConfigureModel ? h('button', {
              type: 'button',
              className: 'dep-predict-retry',
              onMouseDown: (event) => event.preventDefault(),
              onClick: (event) => {
                event.preventDefault()
                event.stopPropagation()
                openPluginSettings()
              },
            }, t('configureModel')) : null,
            retryButton,
          ]
        : [
            mirror,
            h('span', { style: GHOST_TEXT_STYLE }, statusText),
            view.kind === 'suggestion' && view.count > 1 ? h('span', { style: BADGE_STYLE }, `${view.index + 1}/${view.count}`) : null,
            view.kind === 'suggestion'
              ? h('span', { style: HINT_GROUP_STYLE },
                suggestionHintKeys(view.count).map((key, index) => h(React.Fragment, { key },
                  index > 0 ? h('span', { style: HINT_SEPARATOR_STYLE }, '/') : null,
                  h('kbd', { style: KEYCAP_STYLE }, key))))
              : null,
          ]

      return h(React.Fragment, null,
        h('span', { role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true', style: LIVE_REGION_STYLE }, view.kind === 'suggestion' ? t(view.count > 1 ? 'ready' : 'readyOne').replace('{text}', view.candidate) : statusText),
        h('div',
          {
            ref: replicaRef,
            'aria-hidden': view.kind === 'error' ? undefined : 'true',
            'data-composer-prediction': 'next',
            'data-state': view.kind === 'error' ? 'error' : view.kind === 'suggestion' ? 'ready' : view.kind,
            style: replicaStyle,
          },
          h('p', { dir: 'auto', style: paragraphStyle }, ...replicaChildren),
        ),
        anchor,
      )
    }

    const EFFORT_LABELS = {
      '': 'config.effort.follow',
      off: 'config.effort.off',
      minimal: 'config.effort.minimal',
      low: 'config.effort.low',
      medium: 'config.effort.medium',
      high: 'config.effort.high',
      xhigh: 'config.effort.xhigh',
      max: 'config.effort.max',
    }

    function formFromSettings(value) {
      const selection = (section) => ({
        provider: section?.provider ?? '',
        model: section?.model ?? '',
        reasoningEffort: section?.reasoningEffort ?? '',
      })
      return {
        enhance: selection(value?.enhance),
        predict: {
          ...selection(value?.predict),
          enabled: typeof value?.predict?.enabled === 'boolean' ? value.predict.enabled : true,
          maxSuggestions: value?.predict?.maxSuggestions ?? 1,
        },
      }
    }

    function validateForm(form, settings) {
      const efforts = Array.isArray(settings?.efforts) ? settings.efforts : []
      const errors = {}
      for (const section of ['enhance', 'predict']) {
        const provider = form[section].provider
        const model = form[section].model
        if ((provider === '') !== (model === '')) {
          errors[`${section}.provider`] = true
          errors[`${section}.model`] = true
        }
        if (!efforts.includes(form[section].reasoningEffort)) {
          errors[`${section}.reasoningEffort`] = true
        }
      }
      const countRange = Array.isArray(settings?.ranges?.predict?.maxSuggestions)
        ? settings.ranges.predict.maxSuggestions
        : [1, 5]
      const count = form.predict?.maxSuggestions
      if (!Number.isInteger(count) || count < countRange[0] || count > countRange[1]) {
        errors['predict.maxSuggestions'] = true
      }
      if (typeof form.predict?.enabled !== 'boolean') {
        errors['predict.enabled'] = true
      }
      return { errors, payload: formFromSettings(form), valid: Object.keys(errors).length === 0 }
    }

    function sameSettings(left, right) {
      return JSON.stringify(left) === JSON.stringify(right)
    }

    function ChoiceMenu({ id, selectedId, text, items, disabled, invalid, onChange, search, onOpen }) {
      const [open, setOpen] = React.useState(false)
      React.useEffect(() => { if (disabled) setOpen(false) }, [disabled])
      const close = () => {
        setOpen(false)
        search?.onChange('')
      }
      return h(Menu, {
        className: 'my-dsh-choice', portal: true, align: 'end', minWidthFromAnchor: true,
        open: open && !disabled, onClose: close, autoFocus: true, items, selectedId, search,
        maxVisibleRows: search ? 8 : undefined,
        onSelect: (key) => {
          close()
          if (!disabled && key !== selectedId) onChange(key)
        },
        anchor: h(Button, {
          id, variant: 'outline', className: 'my-dsh-menu', disabled, title: text,
          'aria-haspopup': 'menu', 'aria-expanded': open && !disabled,
          'aria-labelledby': `${id}-label ${id}-value`,
          'aria-invalid': invalid ? 'true' : undefined,
          onClick: () => {
            if (open) close()
            else {
              onOpen?.()
              setOpen(true)
            }
          },
        }, h('span', { id: `${id}-value` }, text)),
      })
    }

    function displayNames(entries) {
      const counts = new Map()
      for (const entry of entries) {
        const name = entry.name || entry.id
        counts.set(name, (counts.get(name) ?? 0) + 1)
      }
      return (entry) => {
        const name = entry.name || entry.id
        return counts.get(name) > 1 ? `${name} (${entry.id})` : name
      }
    }

    function ModelSelect({ id, value, saved, catalog, disabled, invalid, t, onChange, onOpen }) {
      const [query, setQuery] = React.useState('')
      const selectedId = modelKey(value)
      const savedKey = modelKey(saved)
      const groups = Array.isArray(catalog) ? catalog : []
      const inherit = t('followSession')
      const words = query.trim().toLowerCase().split(/\s+/)
      const matches = text => words.every(word => text.toLowerCase().includes(word))
      const items = matches(inherit) ? [{ id: followSessionKey, label: inherit }] : []
      let text = inherit
      let savedListed = false
      const providerName = displayNames(groups)
      for (const group of groups) {
        const provider = providerName(group)
        const modelName = displayNames(group.models)
        const rows = []
        for (const model of group.models) {
          const key = routeKey(group.id, model.id)
          const name = modelName(model)
          const fullName = `${name} · ${provider}`
          if (key === savedKey) savedListed = true
          if (key === selectedId) text = fullName
          if (!matches(`${fullName} ${group.id} ${model.id}`)) continue
          rows.push({ id: key, label: h('span', { title: fullName },
            h('span', { 'aria-hidden': true }, name),
            h('span', { className: 'dep-sr-only' }, fullName)) })
        }
        if (rows.length) items.push({ type: 'label', id: `provider:${group.id}`, text: provider }, ...rows)
      }
      if (savedKey !== followSessionKey && !savedListed) {
        const route = `${saved.model} · ${saved.provider}`
        const label = Array.isArray(catalog) ? `${t('unavailableModel')} · ${route}` : route
        if (selectedId === savedKey) text = label
        if (matches(label)) items.push({ id: savedKey, label })
      }
      const searchable = groups.reduce((count, group) => count + group.models.length, 0) > 12
      return h(ChoiceMenu, {
        id, selectedId, text, items, invalid, disabled, onOpen,
        onChange: key => onChange(splitRouteKey(key)),
        search: searchable ? {
          value: query, onChange: setQuery, skipAutoFocusOnTouch: true,
          label: t('modelSearch'), clearLabel: t('clearSearch'), emptyMessage: t('noMatches'),
        } : undefined,
      })
    }

    function Field({ id, label, invalid, children }) {
      return h('div', { className: invalid ? 'dep-field dep-field-invalid' : 'dep-field' },
        h('label', { className: 'dep-field-label', id: `${id}-label`, htmlFor: id }, label),
        children)
    }

    function EffortSelect({ id, value, options, disabled, invalid, onChange, t }) {
      const items = options.map(key => ({ id: key, label: t(EFFORT_LABELS[key] ?? key) }))
      return h(ChoiceMenu, {
        id, items, selectedId: value, text: t(EFFORT_LABELS[value] ?? value), disabled, invalid, onChange,
      })
    }

    function effortsForModel(catalog, provider, model, fallback) {
      const options = Array.isArray(fallback) ? fallback : []
      if (!provider || !model || !Array.isArray(catalog)) return options
      const group = catalog.find(entry => entry?.id === provider)
      const found = Array.isArray(group?.models) ? group.models.find(entry => entry?.id === model) : undefined
      if (!found || !Array.isArray(found.efforts)) return options
      return options.filter(key => key === '' || found.efforts.includes(key))
    }

    function saveErrorKey(error) {
      if (error?.reason === 'invalid-model') return 'config.error.invalidModel'
      if (error?.reason === 'models-unavailable') return 'config.error.modelsUnavailable'
      if (error?.reason === 'settings-unavailable') return 'config.error.settingsUnavailable'
      return 'config.saveFailed'
    }

    function modelEffortsOf(model) {
      const raw = Array.isArray(model?.efforts) ? model.efforts : model?.reasoning?.efforts
      if (!Array.isArray(raw)) return undefined
      const efforts = raw
        .map(item => typeof item === 'string' ? item : item?.id)
        .filter(id => typeof id === 'string' && id !== '')
      return efforts.length > 0 ? efforts : undefined
    }

    function catalogFromModelCatalog(value, pickerGroups) {
      if (!Array.isArray(value?.groups)) return null
      const source = typeof pickerGroups === 'function' ? pickerGroups(value.groups) : value.groups
      return source
        .filter(group => group && typeof group.id === 'string')
        .map(group => ({
          id: group.id,
          name: group.name || group.id,
          models: (Array.isArray(group.models) ? group.models : [])
            .filter(model => model && typeof model.id === 'string')
            .map(model => {
              const efforts = modelEffortsOf(model)
              return { id: model.id, name: model.name || model.id, ...(efforts === undefined ? {} : { efforts }) }
            }),
        }))
        .filter(group => group.models.length > 0)
    }

    function cachedCatalogOf(modelDirectories) {
      try {
        return catalogFromModelCatalog(modelDirectories?.catalogState?.getSnapshot?.()?.value)
      } catch {
        return null
      }
    }

    function PluginConfig({ t, getModelDirectories }) {
      const modelDirectories = typeof getModelDirectories === 'function' ? getModelDirectories() : undefined
      const catalogState = modelDirectories?.catalogState
      const [phase, setPhase] = React.useState('loading')
      const [saved, setSaved] = React.useState(null)
      const [form, setForm] = React.useState(null)
      const [catalog, setCatalog] = React.useState(() => cachedCatalogOf(modelDirectories))
      const [settingsAttempt, retrySettings] = React.useReducer((count) => count + 1, 0)
      const [modelsAttempt, retryModels] = React.useReducer((count) => count + 1, 0)
      const [errors, setErrors] = React.useState({})
      const [notice, setNotice] = React.useState(null)
      const [failure, setFailure] = React.useState(null)
      const [saving, setSaving] = React.useState(false)
      const [modelsLoading, setModelsLoading] = React.useState(false)
      const dirtyRef = React.useRef(false)
      const panel = React.useRef(null)
      const modelsRequestRef = React.useRef(null)
      const modelsFirstRunRef = React.useRef(true)

      React.useEffect(() => {
        if (notice !== 'invalid' || !panel.current) return
        const invalid = panel.current.querySelector('.dep-field-invalid button')
        invalid?.focus({ preventScroll: true })
        invalid?.scrollIntoView({ block: 'center' })
      }, [errors, notice])

      React.useEffect(() => {
        if (form === null || saved === null) return
        dirtyRef.current = !sameSettings(form, formFromSettings(saved.values))
      }, [form, saved])

      React.useEffect(() => {
        const onStorage = (event) => {
          if ((event.key === SETTINGS_CHANGED_KEY || event.key === null) && !dirtyRef.current) retrySettings()
        }
        window.addEventListener('storage', onStorage)
        return () => window.removeEventListener('storage', onStorage)
      }, [])

      React.useEffect(() => {
        let cancelled = false
        const controller = new AbortController()
        setPhase('loading')
        fetchJson(SETTINGS_ENDPOINT, { signal: controller.signal }).then(
          (value) => {
            if (cancelled) return
            publishSettings(value)
            setSaved(value)
            setForm(formFromSettings(value.values))
            setErrors({})
            setFailure(null)
            setPhase('ready')
          },
          () => {
            if (!cancelled) setPhase('failed')
          },
        )
        return () => {
          cancelled = true
          controller.abort()
        }
      }, [settingsAttempt])

      React.useEffect(() => {
        if (!modelDirectories) return undefined
        let cancelled = false
        const applyState = (state) => {
          if (cancelled) return
          const groups = catalogFromModelCatalog(
            state?.value,
            modelDirectories.pickerGroups?.bind(modelDirectories),
          )
          if (groups !== null) {
            setCatalog(groups)
            setModelsLoading(false)
          }
        }
        applyState(catalogState?.getSnapshot?.())
        const unsubscribe = catalogState?.subscribe?.(() => {
          applyState(catalogState?.getSnapshot?.())
        })
        Promise.resolve(modelDirectories.readCatalog?.()).then(applyState, () => {}).finally(() => {
          if (!cancelled) setModelsLoading(false)
        })
        return () => {
          cancelled = true
          if (typeof unsubscribe === 'function') unsubscribe()
        }
      }, [catalogState])

      React.useEffect(() => () => {
        const controller = modelsRequestRef.current
        modelsRequestRef.current = null
        controller?.abort()
      }, [])

      const loadRemoteModels = () => {
        modelsRequestRef.current?.abort()
        const controller = new AbortController()
        modelsRequestRef.current = controller
        setModelsLoading(true)
        fetchJson(MODELS_ENDPOINT, { signal: controller.signal }).then(
          (groups) => {
            if (modelsRequestRef.current !== controller) return
            modelsRequestRef.current = null
            setCatalog(Array.isArray(groups) ? groups : [])
            setModelsLoading(false)
          },
          () => {
            if (modelsRequestRef.current !== controller) return
            modelsRequestRef.current = null
            setCatalog(false)
            setModelsLoading(false)
          },
        )
      }

      const applyCatalogState = (state) => {
        const groups = catalogFromModelCatalog(state?.value, modelDirectories.pickerGroups?.bind(modelDirectories))
        if (groups !== null) {
          setCatalog(groups)
          setModelsLoading(false)
        } else {
          loadRemoteModels()
        }
      }

      const ensureCatalog = () => {
        if (catalog !== null || modelsLoading) return
        if (typeof modelDirectories?.readCatalog === 'function') {
          setModelsLoading(true)
          Promise.resolve(modelDirectories.readCatalog()).then(
            applyCatalogState,
            () => loadRemoteModels(),
          )
          return
        }
        loadRemoteModels()
      }

      React.useEffect(() => {
        if (modelsFirstRunRef.current) {
          modelsFirstRunRef.current = false
          return
        }
        if (typeof modelDirectories?.refreshCatalog === 'function') {
          setModelsLoading(true)
          Promise.resolve(modelDirectories.refreshCatalog()).then(
            () => modelDirectories.readCatalog(),
            () => null,
          ).then(
            applyCatalogState,
            () => loadRemoteModels(),
          )
          return
        }
        loadRemoteModels()
      }, [modelsAttempt])

      if (phase === 'loading') {
        return h('div', { className: 'dep-config' },
          h('div', { className: 'dep-config-status', role: 'status' }, t('config.loading')))
      }
      if (phase === 'failed' || form === null || saved === null) {
        return h('div', { className: 'dep-config' },
          h('div', { className: 'dep-config-status', role: 'status' }, t('config.loadFailed'),
            h(Button, { size: 'sm', variant: 'outline', onClick: retrySettings }, t('config.retry'))))
      }

      const dirty = !sameSettings(form, formFromSettings(saved.values))
      const modelsFailed = catalog === false

      const update = (section, field, value) => {
        setForm((previous) => ({
          ...previous,
          [section]: { ...previous[section], [field]: value },
        }))
        setNotice(null)
        setFailure(null)
        setErrors((previous) => {
          const next = { ...previous }
          delete next[`${section}.${field}`]
          if (field === 'provider' || field === 'model') {
            delete next[`${section}.provider`]
            delete next[`${section}.model`]
          }
          return next
        })
      }

      const save = () => {
        const checked = validateForm(form, saved)
        setErrors(checked.errors)
        if (!checked.valid) {
          setNotice('invalid')
          setFailure(null)
          return
        }
        setSaving(true)
        setNotice(null)
        setFailure(null)
        fetchJson(SETTINGS_ENDPOINT, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(checked.payload),
        }).then(
          (value) => {
            publishSettings(value)
            setSaved(value)
            setForm(formFromSettings(value.values))
            setErrors({})
            setFailure(null)
            setNotice('saved')
            try {
              window.localStorage.setItem(SETTINGS_CHANGED_KEY, String(Date.now()))
            } catch {}
          },
          (error) => {
            const [section, key] = (error.field ?? '').split('.')
            if (error.reason === 'invalid-settings' && Object.hasOwn(form, section) && Object.hasOwn(form[section], key)) {
              setErrors({ [error.field]: true })
              setNotice('invalid')
            } else {
              setFailure(saveErrorKey(error))
            }
          },
        ).finally(() => setSaving(false))
      }

      const reset = () => {
        setForm(formFromSettings(saved.defaults))
        setFailure(null)
        setErrors({})
        setNotice(null)
      }

      const status = saving
        ? t('config.saving')
        : notice === 'saved'
          ? t('config.saved')
          : failure !== null
            ? t(failure)
            : notice === 'invalid'
              ? t('config.invalid')
              : dirty
                ? t('config.dirty')
                : ''

      const modelField = (section) => {
        const id = `dep-${section}-model`
        const invalid = errors[`${section}.provider`] || errors[`${section}.model`]
        return h(Field, { id, label: t(`config.${section}.model`), invalid },
          h(ModelSelect, {
            id, value: form[section], saved: saved.values[section], catalog, disabled: saving, invalid, t,
            onOpen: ensureCatalog,
            onChange: (route) => {
              update(section, 'provider', route.provider)
              update(section, 'model', route.model)
              const supported = effortsForModel(catalog, route.provider, route.model, saved.efforts)
              if (!supported.includes(form[section].reasoningEffort)) update(section, 'reasoningEffort', '')
            },
          }))
      }

      const featureSection = (section) => {
        const values = form[section]
        const title = `dep-${section}-title`
        const id = `dep-${section}-effort`
        const invalid = errors[`${section}.reasoningEffort`]
        const countId = 'dep-predict-maxSuggestions'
        const countInvalid = errors['predict.maxSuggestions']
        const countRange = saved?.ranges?.predict?.maxSuggestions ?? [1, 5]
        const custom = (values.provider && values.model) || values.reasoningEffort
        return h('section', { 'aria-labelledby': title },
          h('h3', { className: 'dep-config-section-title', id: title }, t(`config.${section}.title`)),
          h('div', { className: 'dep-config-card' },
            section === 'predict' ? h('div', { className: 'dep-field' },
              h('span', { className: 'dep-field-label' }, t('config.predict.enabled')),
              Switch === undefined
                ? h(Button, {
                    size: 'sm',
                    variant: 'outline',
                    disabled: saving,
                    'aria-label': t('config.predict.enabled'),
                    'aria-pressed': values.enabled !== false,
                    onClick: () => update('predict', 'enabled', values.enabled === false),
                  }, t(values.enabled !== false ? 'config.on' : 'config.off'))
                : h(Switch, {
                    checked: values.enabled !== false,
                    disabled: saving,
                    label: t('config.predict.enabled'),
                    onChange: (next) => update('predict', 'enabled', next === true),
                  })) : null,
            modelField(section),
            section === 'predict' ? h(Field, { id: countId, label: t('config.predict.maxSuggestions'), invalid: countInvalid },
              h('input', {
                id: countId,
                className: 'dep-number',
                type: 'number',
                inputMode: 'numeric',
                min: countRange[0],
                max: countRange[1],
                step: 1,
                value: String(values.maxSuggestions ?? 1),
                disabled: saving,
                'aria-invalid': countInvalid ? 'true' : undefined,
                onChange: (event) => update('predict', 'maxSuggestions', event.target.value === '' ? '' : Number(event.target.value)),
              })) : null,
            h(Field, { id, label: t(`config.${section}.reasoning`), invalid },
              h(EffortSelect, {
                id, invalid, t, value: values.reasoningEffort,
                options: effortsForModel(catalog, values.provider, values.model, saved.efforts), disabled: saving,
                onChange: (value) => update(section, 'reasoningEffort', value),
              })),
            h('div', { className: 'dep-cache-warning', role: 'status' }, custom ? t('config.cacheWarning') : null)))
      }

      return h('div', { className: 'dep-config', ref: panel },
        modelsLoading && catalog === null ? h('div', { className: 'dep-config-status', role: 'status' }, t('config.modelsLoading')) : null,
        modelsFailed ? h('div', { className: 'dep-config-status', role: 'status' }, t('config.modelsFailed'),
          h(Button, { size: 'sm', variant: 'outline', onClick: retryModels }, t('config.retry'))) : null,

        featureSection('predict'),
        featureSection('enhance'),

        h('div', { className: 'dep-config-footer', 'data-sticky': dirty || notice === 'saved' ? '' : undefined },
          h('div', { className: 'dep-config-status', role: 'status', 'aria-live': 'polite' }, status),
          h('div', { className: 'dep-config-actions' },
            h(Button, { size: 'sm', variant: 'outline', disabled: saving, onClick: reset }, t('config.reset')),
            h(Button, {
              size: 'sm',
              variant: 'primary',
              disabled: saving || !dirty,
              onClick: save,
            }, saving ? t('config.saving') : t('config.save')))))
    }

    return {
      inject: ['slots', 'locale'],
      __testing: {
        predictionSuffix,
        predictionSnapshot,
        predictionPollStep,
        predictionPollDelay,
        applySnapshot,
        fetchPredictionRetry,
        catalogFromModelCatalog,
        cachedCatalogOf,
        deriveView,
        buttonState,
        enhanceMessageKey,
        enhanceParseFrame,
        enhanceParseSseText,
        consumeEnhanceSse,
        formFromSettings,
        validateForm,
        sameSettings,
        saveErrorKey,
        effortsForModel,
        plainDraftOf,
        caretAtDraftEnd,
        modelKey,
        routeKey,
        splitRouteKey,
        publishSettings,
        readSettings,
        PREDICTION_STATE_ENDPOINT,
        PREDICTION_POLL_INITIAL_MS,
        PREDICTION_POLL_MAX_MS,
        PREDICTION_POLL_BUDGET_MS,
        PREDICTION_POLL_LIMIT,
        NO_PREDICTION,
        HIDDEN_VIEW,
        REPLICA_PROPS,
        BLOCK_PROPS,
        cssName,
        replicaContentHeight,
        suggestionHintKeys,
        suggestionHintText,
        HINT_GROUP_STYLE,
        KEYCAP_STYLE,
        HINT_SEPARATOR_STYLE,
        BADGE_STYLE,
        initialEnhancePanelX,
        PREDICTION_CSS,
        DICTIONARIES,
      },
      apply(ctx) {
        const t = ctx.locale.bind(NS)
        const getModelDirectories = () => {
          if (typeof ctx.get !== 'function') return undefined
          try {
            return ctx.get('modelDirectories')
          } catch {
            return undefined
          }
        }
        const getPluginNavigation = () => {
          if (typeof ctx.get !== 'function') return undefined
          try {
            return ctx.get('pluginNavigation')
          } catch {
            return undefined
          }
        }
        const pluginSettingsNavigation = () => {
          const navigation = getPluginNavigation()
          return navigation !== undefined && navigation !== null && typeof navigation.openBundle === 'function'
            ? navigation
            : undefined
        }
        const canOpenPluginSettings = () => pluginSettingsNavigation() !== undefined
        const openPluginSettings = () => {
          const navigation = pluginSettingsNavigation()
          if (navigation === undefined) return false
          try {
            navigation.openBundle(PACKAGE_NAME)
            return true
          } catch {
            return false
          }
        }
        ctx.effect(() => ctx.locale.register(NS, DICTIONARIES))
        ctx.effect(() => {
          if (typeof document === 'undefined') return undefined
          const style = document.createElement('style')
          style.dataset.plugin = PACKAGE_NAME
          style.textContent = controlsCss + CONFIG_CSS + ENHANCE_CSS + PREDICTION_CSS
          document.head.append(style)
          return () => style.remove()
        })
        ctx.effect(() => {
          const controller = new AbortController()
          const refresh = () => void loadSettings(controller.signal)
          const onStorage = (event) => {
            if (event.key === SETTINGS_CHANGED_KEY || event.key === null) refresh()
          }
          refresh()
          window.addEventListener('storage', onStorage)
          window.addEventListener('focus', refresh)
          return () => {
            controller.abort()
            window.removeEventListener('storage', onStorage)
            window.removeEventListener('focus', refresh)
          }
        })
        ctx.slots.inject(OVERLAY_SLOT, () => ctx.slots.register({
          name: OVERLAY_SLOT,
          id: 'enhance-prompt-prediction',
          order: 10,
          label: () => t('predictLabel'),
        }, (slotProps) => h(ComposerPrediction, { ...slotProps, t, openPluginSettings, canOpenPluginSettings })))
        ctx.slots.inject(BUTTON_SLOT, () => ctx.slots.register({
          name: BUTTON_SLOT,
          id: 'enhance-prompt',
          order: -10,
          label: () => t('label'),
        }, (slotProps) => h(EnhanceButton, { ...slotProps, t })))
        ctx.slots.inject(CONFIG_SLOT, () => ctx.slots.register({
          name: CONFIG_SLOT,
          key: PACKAGE_NAME,
          label: () => t('config.label'),
        }, (slotProps) => h(PluginConfig, { ...slotProps, t, getModelDirectories })))
      },
    }
  },
})
