window.__ModuleLoader__.load({
  id: '@lynn123411/dsh-enhance-prompt',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const CONFIG_CSS = [
      '.dep-config{--dep-font-size:var(--dsh-content-font-size,14px);--dep-font-delta:var(--dsh-content-font-delta,0px);display:grid;gap:16px;padding:4px 0 8px}',
      '.dep-config-head{display:grid;gap:4px}',
      '.dep-config-title{font-size:var(--dep-font-size);line-height:calc(20px + var(--dep-font-delta));font-weight:600;color:var(--dsw-alias-label-primary)}',
      '.dep-config-description{font-size:calc(var(--dep-font-size) - 2px);line-height:calc(18px + var(--dep-font-delta));color:var(--dsw-alias-label-secondary)}',
      '.dep-config-status{display:flex;align-items:center;flex-wrap:wrap;gap:8px;font-size:calc(var(--dep-font-size) - 2px);line-height:calc(18px + var(--dep-font-delta));color:var(--dsw-alias-label-secondary)}',
      '.dep-config-section{display:grid;gap:12px;padding:14px 16px;border:1px solid var(--dsw-alias-border-l2);border-radius:10px}',
      '.dep-config-section-head{display:flex;align-items:flex-start;justify-content:space-between;gap:16px}',
      '.dep-config-section-title{font-size:calc(var(--dep-font-size) - 1px);line-height:calc(20px + var(--dep-font-delta));font-weight:600;color:var(--dsw-alias-label-primary)}',
      '.dep-config-section-description{margin-top:2px;font-size:calc(var(--dep-font-size) - 2px);line-height:calc(18px + var(--dep-font-delta));color:var(--dsw-alias-label-secondary);max-width:56ch}',
      '.dep-feature-list{display:grid;border-top:1px solid var(--dsw-alias-border-l1)}',
      '.dep-feature{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:9px 0;border-bottom:1px solid var(--dsw-alias-border-l1)}',
      '.dep-feature:last-child{border-bottom:0}',
      '.dep-feature[data-disabled]{opacity:.55}',
      '.dep-feature-copy{display:grid;gap:2px;min-width:0}',
      '.dep-feature-label{font-size:calc(var(--dep-font-size) - 2px);line-height:calc(18px + var(--dep-font-delta));color:var(--dsw-alias-label-primary)}',
      '.dep-feature-note{font-size:calc(var(--dep-font-size) - 3px);line-height:calc(16px + var(--dep-font-delta));color:var(--dsw-alias-label-caption)}',
      '.dep-config-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px 16px}',
      '.dep-field{display:grid;gap:4px;min-width:0}',
      '.dep-field-wide{grid-column:1/-1}',
      '.dep-field-label{font-size:calc(var(--dep-font-size) - 2px);line-height:calc(18px + var(--dep-font-delta));color:var(--dsw-alias-label-primary)}',
      '.dep-field-note{font-size:calc(var(--dep-font-size) - 3px);line-height:calc(16px + var(--dep-font-delta));color:var(--dsw-alias-label-caption)}',
      '.dep-field-invalid .dep-input,.dep-field-invalid .dep-select{border-color:var(--dsw-alias-state-error-primary,#ec1313)}',
      '.dep-input,.dep-select{box-sizing:border-box;width:100%;min-height:32px;padding:4px 8px;border:1px solid var(--dsw-alias-border-l2);border-radius:6px;background:var(--dsw-alias-fill-l3);color:var(--dsw-alias-label-primary);font:inherit;font-size:calc(var(--dep-font-size) - 2px);line-height:calc(20px + var(--dep-font-delta))}',
      '.dep-input:focus-visible,.dep-select:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:1px}',
      '.dep-input:disabled,.dep-select:disabled{opacity:.6;cursor:default}',
      '.dep-number{position:relative;display:flex;align-items:center}',
      '.dep-number .dep-input{padding-right:52px}',
      '.dep-number-unit{position:absolute;right:9px;font-size:calc(var(--dep-font-size) - 3px);line-height:calc(16px + var(--dep-font-delta));color:var(--dsw-alias-label-caption);pointer-events:none}',
      '.dep-advanced{border-top:1px solid var(--dsw-alias-border-l2);padding-top:10px}',
      '.dep-advanced summary{cursor:pointer;font-size:calc(var(--dep-font-size) - 2px);line-height:calc(18px + var(--dep-font-delta));color:var(--dsw-alias-label-secondary);user-select:none}',
      '.dep-advanced summary:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px;border-radius:4px}',
      '.dep-advanced .dep-config-grid{padding-top:10px}',
      '.dep-config-footer{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;border-top:1px solid var(--dsw-alias-border-l2);padding-top:12px}',
      '.dep-config-actions{display:flex;align-items:center;gap:8px;margin-left:auto}',
      '.dep-btn{box-sizing:border-box;min-height:30px;padding:4px 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:6px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:calc(var(--dep-font-size) - 2px);line-height:calc(20px + var(--dep-font-delta));cursor:pointer}',
      '.dep-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}',
      '.dep-btn:focus-visible{outline:2px solid var(--dsw-alias-state-business-primary);outline-offset:2px}',
      '.dep-btn:disabled{opacity:.5;cursor:default}',
      '.dep-btn-primary{border-color:transparent;background:var(--dsw-alias-state-business-primary);color:var(--dsw-alias-label-primary-foreground)}',
      '.dep-btn-primary:hover:not(:disabled){background:var(--dsw-alias-state-business-primary);opacity:.9}',
      '.dep-btn-small{min-height:26px;padding:2px 8px;font-size:calc(var(--dep-font-size) - 3px)}',
      'body[data-ds-dark-theme] .dep-config select{color-scheme:dark}',
      '@supports (appearance:base-select) and selector(::picker(select)){',
      '.dep-config select,.dep-config select::picker(select){appearance:base-select}',
      '.dep-config select::picker(select){box-sizing:border-box;margin-block:4px;padding:4px;max-block-size:min(22rem,55dvh);overflow:auto;border:0;border-radius:8px;background:var(--dsw-specific-menu);backdrop-filter:var(--dsw-menu-backdrop-filter);box-shadow:var(--dsw-elevation-panel);color:var(--dsw-alias-label-primary);font:inherit;font-size:12px}',
      '.dep-config select::picker-icon{color:var(--dsw-alias-menu-icon)}',
      '.dep-config optgroup{color:var(--dsw-alias-label-secondary);font-weight:600}',
      '.dep-config option{min-block-size:30px;padding:5px 8px;border-radius:6px;color:var(--dsw-alias-label-primary);font-weight:400}',
      '.dep-config option:checked{background:var(--dsw-alias-interactive-bg-active)}',
      '.dep-config option:is(:hover,:focus-visible){background:var(--dsw-alias-interactive-bg-hover)}',
      '.dep-config option::checkmark{color:var(--dsw-alias-state-business-primary)}',
      '}',
      '@supports not (appearance:base-select){.dep-config :is(option,optgroup){background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}}',
      '@media (max-width:600px){.dep-config-grid{grid-template-columns:minmax(0,1fr)}.dep-field-wide{grid-column:auto}}',
    ].join('')

    const SWITCH_CSS = [
      '.cp-switch{box-sizing:border-box;position:relative;flex:0 0 auto;width:36px;height:20px;padding:2px;border:0;border-radius:999px;background:var(--dsw-alias-border-l3);cursor:pointer}',
      '.cp-switch[aria-checked="true"]{background:var(--dsw-alias-brand-primary)}',
      '.cp-switch:disabled{cursor:default;opacity:.5}',
      '.cp-switch:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary));outline-offset:2px}',
      '.cp-switch__thumb{display:block;width:16px;height:16px;border-radius:50%;background:var(--dsw-alias-label-primary-foreground);transition:transform .12s}',
      '.cp-switch[aria-checked="false"] .cp-switch__thumb{background:var(--dsw-alias-switch-thumb)}',
      '.cp-switch[aria-checked="true"] .cp-switch__thumb{transform:translate(16px)}',
    ].join('')

    function Switch({ checked, label, onChange, disabled }) {
      return h(
        'button',
        {
          type: 'button',
          role: 'switch',
          'aria-checked': checked === true ? 'true' : 'false',
          'aria-label': label,
          className: 'cp-switch',
          disabled: disabled === true,
          onClick: () => onChange(checked !== true),
        },
        h('span', { className: 'cp-switch__thumb', 'aria-hidden': 'true' }),
      )
    }

    const NS = 'enhance-prompt'
    const ENHANCE_ENDPOINT = '/enhance-prompt/v1'
    const PREDICT_ENDPOINT = '/enhance-prompt/predict/v2'
    const SETTINGS_ENDPOINT = '/enhance-prompt/settings'
    const MODELS_ENDPOINT = '/enhance-prompt/models'
    const SETTINGS_CHANGED_KEY = 'dsh-enhance-prompt.settings-changed'
    const OVERLAY_SLOT = 'conversation.input.overlay'
    const BUTTON_SLOT = 'conversation.input.right'
    const CONFIG_SLOT = 'plugins.bundle.config'
    const PACKAGE_NAME = '@lynn123411/dsh-enhance-prompt'

    const SETTLE_MS = 600
    const CONTINUE_MIN_CHARS = 3
    const DEFAULT_DELAY_SECONDS = 1
    const MAX_DRAFT_CHARS = 4_000
    const MAX_ENHANCE_CHARS = 20_000
    const STREAM_MIN_CHARS = 3
    const ERROR_VISIBLE_MS = 6_000

    const EDITOR_INSET_TOP = 4
    const EDITOR_INSET_LEFT = 14
    const EDITOR_INSET_RIGHT = 8
    const EDITOR_SCROLL_MARGIN = 4
    const FALLBACK_LINE_HEIGHT = 24

    const DEFAULT_SETTINGS = {
      enhance: {
        provider: '',
        model: '',
        timeoutMs: 20_000,
        maxOutputTokens: 1_000,
        minTextLength: 1,
        reasoningEffort: 'off',
      },
      predict: {
        enabled: true,
        nextEnabled: true,
        continueEnabled: true,
        shortcutEnabled: true,
        provider: '',
        model: '',
        delaySeconds: 1,
        maxOutputTokens: 220,
        timeoutMs: 20_000,
        maxMessages: 10,
        maxChars: 8_000,
        maxSuggestions: 3,
        maxToolNotes: 6,
        reasoningEffort: '',
      },
    }

    const DICTIONARIES = {
      en: {
        label: 'Enhance prompt',
        predictLabel: 'Composer prediction',
        enhancing: 'Enhancing...',
        revert: 'Revert to original',
        blocked: 'Wait for the current message to finish',
        tooShort: 'Please enter more text for enhancement',
        tooLong: 'The draft is too long to enhance',
        accept: 'Press Tab to accept this suggestion',
        more: 'Alt+Down for the next suggestion',
        ready: 'Suggestion: {text}. Press Tab to accept. Alt+Down or Alt+Up changes candidates. Escape dismisses.',
        followSession: 'Follow the conversation model',
        unavailableModel: 'Saved model (not listed)',
        modelsFailed: 'Model list could not be loaded.',
        retry: 'Retry',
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
        'error.draftChanged': 'The draft changed, so the enhanced prompt was not applied.',
        'config.label': 'Input assistance',
        'config.description': 'Prediction and enhancement share one plugin configuration. Changes apply after saving.',
        'config.predict.title': 'Composer prediction',
        'config.predict.description': 'Suggests the next message after a turn and completes drafts after a pause. Tab accepts, Alt+Down cycles, and nothing is sent.',
        'config.predict.enabled': 'Enable composer prediction',
        'config.predict.next': 'Next-message suggestions',
        'config.predict.nextNote': 'After a turn settles, suggest the next message in the empty composer.',
        'config.predict.continue': 'Inline draft continuation',
        'config.predict.continueNote': 'After a typing pause, continue the draft at the caret.',
        'config.predict.shortcut': 'Shortcut request',
        'config.predict.shortcutNote': 'Ctrl+Alt+Enter (⌘⌥⏎ on Mac) asks at once instead of waiting for the pause.',
        'config.predict.model': 'Prediction model',
        'config.predict.modelNote': 'Follow the conversation model, or pin a cheaper model for suggestions.',
        'config.predict.delay': 'Typing pause',
        'config.predict.delayNote': 'How long draft continuation waits after typing stops. 1–60 seconds.',
        'config.enhance.title': 'Prompt enhancement',
        'config.enhance.description': 'Click the ✨ in the composer to rewrite the current draft into a fuller prompt and replace it in place.',
        'config.enhance.model': 'Enhancement model',
        'config.enhance.modelNote': 'Follow the conversation model, or pin a model for rewrites.',
        'config.enhance.reasoning': 'Reasoning effort',
        'config.enhance.reasoningNote': 'Auxiliary rewrites default to no thinking to keep them fast and cheap.',
        'config.enhance.timeout': 'Timeout',
        'config.enhance.maxOutput': 'Output limit',
        'config.enhance.minLength': 'Minimum length',
        'config.predict.timeout': 'Timeout',
        'config.predict.maxOutput': 'Output limit',
        'config.predict.candidates': 'Candidates',
        'config.predict.maxMessages': 'Recent messages',
        'config.predict.maxChars': 'Context limit',
        'config.predict.toolNotes': 'Tool notes',
        'config.predict.reasoning': 'Reasoning effort',
        'config.advanced': 'Advanced limits',
        'config.save': 'Save',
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
        'config.unit.seconds': 's',
        'config.unit.ms': 'ms',
        'config.unit.tokens': 'tokens',
        'config.unit.chars': 'chars',
        'config.unit.messages': 'messages',
        'config.unit.items': 'items',
        'config.effort.follow': 'Lowest supported',
        'config.effort.modelDefault': 'Model default',
        'config.effort.off': 'Off',
        'config.effort.minimal': 'Minimal',
        'config.effort.low': 'Low',
        'config.effort.medium': 'Medium',
        'config.effort.high': 'High',
        'config.effort.max': 'Max',
      },
      zh: {
        label: '增强提示词',
        predictLabel: '输入预测',
        enhancing: '增强中...',
        revert: '恢复原文',
        blocked: '请等待当前消息发送完成',
        tooShort: '请输入更多文本，进行增强',
        tooLong: '草稿过长，请缩短后再试',
        accept: '按 Tab 采纳该建议',
        more: '按 Alt+↓ 查看下一条建议',
        ready: '建议：{text}。按 Tab 采纳，Alt+↓ 或 Alt+↑ 切换，Escape 关闭。',
        followSession: '跟随当前会话模型',
        unavailableModel: '已保存的模型（不在目录）',
        modelsFailed: '模型列表加载失败',
        retry: '重试',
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
        'error.draftChanged': '草稿已改动，未替换增强结果',
        'config.label': '输入辅助',
        'config.description': '输入预测与增强提示词共用这一份插件配置，保存后生效。',
        'config.predict.title': '输入预测',
        'config.predict.description': '回复结束后建议下一句，输入停顿后续写草稿。Tab 采纳，Alt+↓ 切换，只补全不发送。',
        'config.predict.enabled': '启用输入预测',
        'config.predict.next': '下一句建议',
        'config.predict.nextNote': '回合结束后，在空输入框里建议下一条消息。',
        'config.predict.continue': '输入过程续写',
        'config.predict.continueNote': '输入停顿时，续写光标处的草稿。',
        'config.predict.shortcut': '快捷键立即请求',
        'config.predict.shortcutNote': 'Ctrl+Alt+Enter（Mac 为 ⌘⌥⏎）不等停顿，立即请求当前模式。',
        'config.predict.model': '预测模型',
        'config.predict.modelNote': '跟随会话时使用当前对话的模型，也可以固定一个更便宜的模型。',
        'config.predict.delay': '输入停顿',
        'config.predict.delayNote': '草稿续写等待多久再请求，可设 1–60 秒。',
        'config.enhance.title': '增强提示词',
        'config.enhance.description': '点输入框右下角的 ✨，把当前草稿改写成更完整的提示词并直接替换。',
        'config.enhance.model': '增强模型',
        'config.enhance.modelNote': '跟随会话时使用当前对话的模型，也可以固定一个模型。',
        'config.enhance.reasoning': '思考强度',
        'config.enhance.reasoningNote': '辅助改写默认关闭思考，延迟和用量更低。',
        'config.enhance.timeout': '超时',
        'config.enhance.maxOutput': '输出上限',
        'config.enhance.minLength': '最短字数',
        'config.predict.timeout': '超时',
        'config.predict.maxOutput': '输出上限',
        'config.predict.candidates': '候选数',
        'config.predict.maxMessages': '最近消息',
        'config.predict.maxChars': '上下文上限',
        'config.predict.toolNotes': '工具记录',
        'config.predict.reasoning': '思考强度',
        'config.advanced': '高级限制',
        'config.save': '保存',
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
        'config.unit.seconds': '秒',
        'config.unit.ms': '毫秒',
        'config.unit.tokens': 'tokens',
        'config.unit.chars': '字符',
        'config.unit.messages': '条',
        'config.unit.items': '条',
        'config.effort.follow': '跟随模型最低档',
        'config.effort.modelDefault': '跟随模型默认',
        'config.effort.off': '关闭思考',
        'config.effort.minimal': '最低',
        'config.effort.low': '低',
        'config.effort.medium': '中',
        'config.effort.high': '高',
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

    const GHOST_CSS = '[data-composer-card]:has([data-composer-prediction]) [data-composer-placeholder]{visibility:hidden !important}'

    const NO_GHOST = { mode: 'next', items: [], index: 0, stream: '', active: false }

    const NEXT_GHOST_STYLE = {
      position: 'absolute',
      display: 'flex',
      alignItems: 'center',
      gap: '8px',
      boxSizing: 'border-box',
      fontFamily: 'inherit',
      fontSize: 'inherit',
      lineHeight: 'inherit',
      color: 'var(--dsw-alias-label-caption)',
      background: 'var(--dsw-specific-input-major)',
      overflow: 'hidden',
      whiteSpace: 'nowrap',
      pointerEvents: 'none',
      userSelect: 'none',
      zIndex: 2,
    }

    const CONTINUE_GHOST_STYLE = {
      ...NEXT_GHOST_STYLE,
      gap: '6px',
      padding: '0 4px',
      borderRadius: '4px',
      zIndex: 3,
    }

    const TEXT_STYLE = {
      flex: '1 1 auto',
      minWidth: 0,
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      whiteSpace: 'nowrap',
      opacity: 0.9,
    }

    const CONTINUE_TEXT_STYLE = {
      ...TEXT_STYLE,
      flex: '0 1 auto',
    }

    const KEYCAP_STYLE = {
      flex: 'none',
      fontSize: '11px',
      lineHeight: '16px',
      padding: '0 5px',
      borderRadius: '4px',
      border: '1px solid var(--dsw-alias-border-l2)',
      color: 'var(--dsw-alias-label-tertiary)',
      background: 'transparent',
    }

    const BADGE_STYLE = {
      flex: 'none',
      fontSize: '10px',
      lineHeight: '14px',
      color: 'var(--dsw-alias-label-tertiary)',
      opacity: 0.8,
    }

    function composerElementsNear(anchor) {
      if (typeof document === 'undefined') return null
      if (anchor === null || anchor === undefined || !anchor.isConnected) return null
      const card = anchor.closest('[data-composer-card]')
      if (card === null) return null
      const editor = card.querySelector('[contenteditable="true"]') || card.querySelector('[role="textbox"]')
      return editor === null ? null : { card, editor }
    }

    function readCaret(editor) {
      if (typeof window === 'undefined' || typeof document === 'undefined') return null
      const selection = window.getSelection()
      if (selection === null || selection.rangeCount === 0) return null
      const range = selection.getRangeAt(0)
      if (range === null || !range.collapsed) return null
      if (!editor.contains(range.startContainer)) return null

      const prefixRange = document.createRange()
      prefixRange.selectNodeContents(editor)
      prefixRange.setEnd(range.startContainer, range.startOffset)
      const prefix = prefixRange.toString()

      const rect = caretRect(range)
      if (rect === null) return null
      return { prefix, left: rect.left, top: rect.top, height: rect.height }
    }

    function caretRect(range) {
      let rect = range.getBoundingClientRect()
      if (rect.width === 0 && rect.height === 0) {
        const rects = range.getClientRects()
        if (rects.length > 0) rect = rects[0]
      }
      if ((rect.width === 0 && rect.height === 0) || rect.top === 0 && rect.left === 0) {
        const fallback = rectBeforeCaret(range)
        if (fallback !== null) return fallback
      }
      if (rect.width === 0 && rect.height === 0) return null
      return { left: rect.left, top: rect.top, height: rect.height }
    }

    function rectBeforeCaret(range) {
      const node = range.startContainer
      const offset = range.startOffset
      if (typeof Node === 'undefined' || node === null || node.nodeType !== Node.TEXT_NODE || offset <= 0) return null
      const probe = document.createRange()
      probe.setStart(node, offset - 1)
      probe.setEnd(node, offset)
      const rect = probe.getBoundingClientRect()
      if (rect.width === 0 && rect.height === 0) return null
      return { left: rect.right, top: rect.top, height: rect.height }
    }

    function caretAtEnd(editor, draft) {
      const caret = readCaret(editor)
      if (caret === null) return null
      const draftText = collapse(draft.trimEnd())
      const prefix = collapse(caret.prefix.trimEnd())
      if (prefix === '') return null
      return draftText === prefix ? caret : null
    }

    function collapse(text) {
      return text.replace(/\s+/gu, ' ').trim()
    }

    function isTriggerToken(draft) {
      return /(?:^|\s)\/[^\s]*$/u.test(draft) || /(?:^|\s)@"?[^\s]*$/u.test(draft)
    }

    function streamingCandidate(stream) {
      if (stream.trim().length < STREAM_MIN_CHARS) return ''
      for (const raw of stream.split(/\r?\n/u)) {
        let line = raw.trim()
        if (line === '') continue
        if (/^none$/iu.test(line)) return ''
        line = cleanLine(line)
        if (line === '') continue
        return line.length > 240 ? line.slice(0, 240) : line
      }
      return ''
    }

    function cleanLine(line) {
      return line
        .replace(/^(?:[-*•]|\d+[.)])\s+/u, '')
        .replace(/^["'`\u201c\u201d]+|["'`\u201c\u201d]+$/gu, '')
        .replace(/\s+/gu, ' ')
        .trim()
    }

    function joinContinuation(draft, value) {
      if (draft === '' || value === '') return value
      if (/\s$/u.test(draft)) return value.replace(/^\s+/u, '')
      if (/^\s/u.test(value)) return value
      const last = draft.slice(-1)
      const first = value.slice(0, 1)
      if (isCjk(last) || isCjk(first)) return value
      if (/[([{/\-—"'`]$/u.test(last)) return value
      if (/^[,.;:!?)\]}%]/u.test(first)) return value
      return ` ${value}`
    }

    function isCjk(character) {
      return /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/u.test(character)
    }

    function sameBox(left, right) {
      return (
        left !== null &&
        left !== undefined &&
        left.top === right.top &&
        left.left === right.left &&
        left.height === right.height &&
        left.right === right.right &&
        left.maxWidth === right.maxWidth
      )
    }

    function parseSseText(text) {
      const events = []
      for (const frame of text.split('\n\n')) {
        for (const line of frame.split('\n')) {
          if (!line.startsWith('data:')) continue
          const payload = line.slice(5).trim()
          if (payload === '') continue
          try {
            events.push(JSON.parse(payload))
          } catch {
          }
        }
      }
      return events
    }

    async function consumeStream(body, signal, onEvent) {
      const reader = body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      let terminal = false
      try {
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          if (signal.aborted) break
          buffer += decoder.decode(value, { stream: true })
          let boundary = buffer.indexOf('\n\n')
          while (boundary >= 0) {
            const frame = buffer.slice(0, boundary)
            buffer = buffer.slice(boundary + 2)
            for (const line of frame.split('\n')) {
              if (!line.startsWith('data:')) continue
              const payload = line.slice(5).trim()
              if (payload === '') continue
              try {
                const event = JSON.parse(payload)
                if (event.type === 'done' || event.type === 'error') terminal = true
                onEvent(event)
              } catch {
              }
            }
            boundary = buffer.indexOf('\n\n')
          }
        }
        return terminal
      } finally {
        if (signal.aborted) {
          try {
            await reader.cancel()
          } catch {
          }
        }
        reader.releaseLock()
      }
    }

    const ENHANCE_CSS = [
      '.dse-root{position:relative;display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto}',
      '.dse-button{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;padding:0;border:0;border-radius:var(--dsw-radius-md,8px);background:transparent;color:var(--dsw-alias-label-secondary);cursor:pointer;transition:background-color .12s,color .12s}',
      '.dse-button:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}',
      '.dse-button:active:not(:disabled){background:var(--dsw-alias-interactive-bg-active)}',
      '.dse-button:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--dsw-alias-brand-primary));outline-offset:2px}',
      '.dse-button:disabled{cursor:default}',
      '.dse-button[data-state="busy"]{color:var(--dsw-alias-state-business-primary)}',
      '.dse-button[data-state="idle"]:hover{color:var(--dsw-alias-state-business-primary)}',
      '.dse-button[data-state="restore"]{color:var(--dsw-alias-label-primary)}',
      '.dse-spinner{animation:dse-spin .9s linear infinite;transform-origin:center}',
      '@keyframes dse-spin{to{transform:rotate(360deg)}}',
      '@media (prefers-reduced-motion:reduce){.dse-spinner{animation:none}}',
      '.dse-error{position:absolute;right:0;bottom:calc(100% + 10px);z-index:20;width:max-content;max-width:min(280px,60vw);padding:6px 9px;border:1px solid var(--dsw-alias-border-l2);border-radius:var(--dsw-radius-md,8px);background:var(--dsw-specific-menu,var(--dsw-alias-bg-layer-2));box-shadow:var(--dsw-elevation-panel);color:var(--dsw-alias-label-primary);font-size:12px;line-height:18px;white-space:normal;cursor:pointer}',
    ].join('')

    function SparkleIcon() {
      return h('svg', {
        width: 18,
        height: 18,
        viewBox: '0 0 24 24',
        fill: 'none',
        'aria-hidden': 'true',
      },
      h('path', {
        d: 'M12 2 14.8 9.2 22 12 14.8 14.8 12 22 9.2 14.8 2 12 9.2 9.2Z',
        fill: 'currentColor',
      }))
    }

    function RestoreIcon() {
      return h('svg', {
        width: 18,
        height: 18,
        viewBox: '0 0 24 24',
        fill: 'none',
        'aria-hidden': 'true',
      },
      h('path', {
        d: 'M20 12a8 8 0 1 1-2.4-5.7',
        stroke: 'currentColor',
        strokeWidth: 2.2,
        strokeLinecap: 'round',
      }),
      h('path', {
        d: 'M20 4v5h-5',
        stroke: 'currentColor',
        strokeWidth: 2.2,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
      }))
    }

    function SpinnerIcon() {
      return h('svg', {
        className: 'dse-spinner',
        width: 18,
        height: 18,
        viewBox: '0 0 24 24',
        fill: 'none',
        'aria-hidden': 'true',
      },
      h('circle', {
        cx: 12,
        cy: 12,
        r: 8,
        stroke: 'currentColor',
        strokeWidth: 2.4,
        strokeLinecap: 'round',
        strokeDasharray: '36 16',
      }))
    }

    function buttonState({ busy, phase, draft, revert }) {
      if (busy) return { mode: 'busy', disabled: true, label: 'enhancing' }
      if (phase !== 'plain') return { mode: 'blocked', disabled: true, label: 'blocked' }
      if (revert !== null && draft === revert.enhanced) {
        return { mode: 'restore', disabled: false, label: 'revert' }
      }
      if (draft.trim().length === 0) return { mode: 'empty', disabled: true, label: 'tooShort' }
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

    function enhanceParseSseText(raw, onDelta) {
      let carried = ''
      for (const frame of raw.split(/\r?\n\r?\n/)) {
        const event = enhanceParseFrame(frame)
        if (event === undefined) continue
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

    async function consumeEnhanceSse(body, signal, onDelta) {
      const reader = body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      let carried = ''

      const apply = (event) => {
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

    async function fetchEnhanceEvents({ text, sessionId, signal, onDelta }) {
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
        return enhanceParseSseText(raw, onDelta)
      }

      return consumeEnhanceSse(response.body, signal, onDelta)
    }

    function EnhanceButton(props) {
      const { sessionId, useInput, inputActions, t } = props
      const draft = useInput((state) => (state === undefined ? '' : state.draft || ''))
      const phase = useInput((state) => (state === undefined ? 'plain' : state.phase))
      const [busy, setBusy] = React.useState(false)
      const [revert, setRevert] = React.useState(null)
      const [error, setError] = React.useState(null)
      const abortRef = React.useRef(null)
      const busyRef = React.useRef(false)
      const mountedRef = React.useRef(true)
      const sequenceRef = React.useRef(0)
      const errorSequenceRef = React.useRef(0)
      const latestRef = React.useRef({ sessionId, draft, phase })
      latestRef.current = { sessionId, draft, phase }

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
        setRevert(null)
        setError(null)
      }, [sessionId])

      React.useEffect(() => {
        if (phase === 'plain') return
        abortRef.current?.abort()
        abortRef.current = null
        busyRef.current = false
        setBusy(false)
      }, [phase])

      React.useEffect(() => {
        if (error === null) return undefined
        const timer = setTimeout(() => setError(null), ERROR_VISIBLE_MS)
        return () => clearTimeout(timer)
      }, [error])

      const start = React.useCallback(() => {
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
        setBusy(true)
        setError(null)

        fetchEnhanceEvents({
          text: sourceDraft,
          sessionId: targetSession,
          signal: controller.signal,
          onDelta: () => {},
        }).then((result) => {
          if (!mountedRef.current || controller.signal.aborted) return
          if (sequenceRef.current !== sequence) return
          if (latestRef.current.sessionId !== targetSession) return
          busyRef.current = false
          setBusy(false)

          if (result.error !== undefined) {
            raiseError(enhanceMessageKey(result.error))
            return
          }

          const latest = latestRef.current
          if (latest.phase !== 'plain') return
          if (latest.draft !== sourceDraft) {
            raiseError('error.draftChanged')
            return
          }

          inputActions.setDraft(result.text)
          setRevert({ original: sourceDraft, enhanced: result.text })
          setError(null)
        }).catch(() => {
          if (!mountedRef.current || controller.signal.aborted) return
          if (sequenceRef.current !== sequence) return
          busyRef.current = false
          setBusy(false)
          raiseError('error.default')
        })
      }, [inputActions, raiseError])

      const restore = React.useCallback(() => {
        const latest = latestRef.current
        if (revert === null || latest.phase !== 'plain') return
        if (latest.draft !== revert.enhanced) return
        inputActions.setDraft(revert.original)
        setRevert(null)
        setError(null)
      }, [inputActions, revert])

      const state = buttonState({ busy, phase, draft, revert })
      const label = t(state.label)

      return h('span', {
        className: 'dse-root',
        'data-enhance-prompt': state.mode,
      },
      error === null ? null : h('span', {
        className: 'dse-error',
        role: 'alert',
        onClick: () => setError(null),
      }, t(error.key)),
      h('button', {
        type: 'button',
        className: 'dse-button',
        title: label,
        'aria-label': label,
        'aria-busy': busy ? 'true' : undefined,
        disabled: state.disabled,
        'data-state': state.mode,
        onClick: state.mode === 'restore' ? restore : start,
      }, busy ? h(SpinnerIcon) : state.mode === 'restore' ? h(RestoreIcon) : h(SparkleIcon)))
    }

    function ComposerPrediction(props) {
      const { sessionId, useInput, useSessionStatus, inputActions, t } = props
      const settings = useSettings()
      const prediction = settings?.predict
      const predictionsEnabled = prediction?.enabled === true
      const nextEnabled = prediction?.nextEnabled !== false
      const continueEnabled = prediction?.continueEnabled !== false
      const shortcutEnabled = prediction?.shortcutEnabled !== false
      const delaySeconds = prediction?.delaySeconds ?? DEFAULT_DELAY_SECONDS
      const provider = prediction?.provider
      const model = prediction?.model
      const draft = useInput((state) => (state === undefined ? '' : state.draft || ''))
      const running = useSessionStatus((state) => (state === undefined ? false : state.get(sessionId)?.running === true))
      const [ghost, setGhost] = React.useState(NO_GHOST)
      const [box, setBox] = React.useState(null)
      const [compositionEnd, setCompositionEnd] = React.useState(0)

      const anchorRef = React.useRef(null)
      const elements = () => composerElementsNear(anchorRef.current)
      const abortRef = React.useRef(null)
      const composingRef = React.useRef(false)
      const dismissedRef = React.useRef(null)
      const acceptRef = React.useRef(null)
      const cycleRef = React.useRef(null)
      const currentRef = React.useRef('')

      const request = React.useCallback(
        async (mode, draftText) => {
          if (sessionId === undefined || sessionId === null) return
          if (typeof document !== 'undefined' && document.hidden) return
          abortRef.current?.abort()
          const controller = new AbortController()
          abortRef.current = controller
          setGhost({ mode, items: [], index: 0, stream: '', active: true })

          const settle = (items) => {
            if (controller.signal.aborted) return
            setGhost((previous) => {
              if (previous.mode !== mode) return previous
              if (items.length === 0) return NO_GHOST
              return { mode, items, index: 0, stream: '', active: false }
            })
          }

          try {
            const response = await fetch(PREDICT_ENDPOINT, {
              method: 'POST',
              headers: { 'content-type': 'application/json', accept: 'text/event-stream' },
              body: JSON.stringify({ sessionId, mode, draft: draftText }),
              signal: controller.signal,
            })
            if (!response.ok || controller.signal.aborted) {
              settle([])
              return
            }

            const contentType = response.headers.get('content-type') || ''
            if (!contentType.includes('text/event-stream')) {
              const payload = await response.json().catch(() => null)
              const items = Array.isArray(payload?.suggestions)
                ? payload.suggestions.filter((item) => typeof item === 'string' && item !== '')
                : typeof payload?.suggestion === 'string' && payload.suggestion !== ''
                  ? [payload.suggestion]
                  : []
              settle(items)
              return
            }

            if (response.body === null) {
              const text = await response.text().catch(() => '')
              const done = parseSseText(text).find((event) => event.type === 'done')
              settle(
                Array.isArray(done?.items)
                  ? done.items.filter((item) => typeof item === 'string' && item !== '')
                  : [],
              )
              return
            }

            const terminal = await consumeStream(response.body, controller.signal, (event) => {
              if (controller.signal.aborted) return
              if (event.type === 'delta' && typeof event.text === 'string') {
                setGhost((previous) =>
                  previous.active && previous.mode === mode
                    ? { ...previous, stream: previous.stream + event.text }
                    : previous,
                )
              } else if (event.type === 'done') {
                const items = Array.isArray(event.items)
                  ? event.items.filter((item) => typeof item === 'string' && item !== '')
                  : []
                settle(items)
              } else if (event.type === 'error') {
                settle([])
              }
            })
            if (!terminal) settle([])
          } catch {
            if (!controller.signal.aborted) settle([])
          }
        },
        [sessionId],
      )

      React.useEffect(() => {
        if (predictionsEnabled) return
        abortRef.current?.abort()
        setGhost(NO_GHOST)
        setBox(null)
      }, [predictionsEnabled])

      React.useEffect(() => {
        const showing = ghost.active || ghost.stream !== '' || ghost.items.length > 0
        if (!showing) return
        if ((ghost.mode === 'next' && !nextEnabled) || (ghost.mode === 'continue' && !continueEnabled)) {
          abortRef.current?.abort()
          setGhost(NO_GHOST)
          setBox(null)
        }
      }, [nextEnabled, continueEnabled, ghost.active, ghost.stream, ghost.items.length, ghost.mode])

      React.useEffect(() => {
        const onCompositionStart = () => {
          composingRef.current = true
          abortRef.current?.abort()
          setGhost(NO_GHOST)
          setBox(null)
        }
        const onCompositionEnd = () => {
          composingRef.current = false
          setCompositionEnd(value => value + 1)
        }
        document.addEventListener('compositionstart', onCompositionStart, true)
        document.addEventListener('compositionend', onCompositionEnd, true)
        return () => {
          document.removeEventListener('compositionstart', onCompositionStart, true)
          document.removeEventListener('compositionend', onCompositionEnd, true)
        }
      }, [])

      React.useEffect(() => {
        dismissedRef.current = null
        abortRef.current?.abort()
        setGhost(NO_GHOST)
        setBox(null)
        return () => abortRef.current?.abort()
      }, [sessionId])

      const priorRoute = React.useRef(null)
      const [routeRevision, setRouteRevision] = React.useState(0)
      React.useEffect(() => {
        if (provider === undefined || model === undefined) return
        const nextRoute = modelKey({ provider, model })
        if (priorRoute.current !== null && priorRoute.current !== nextRoute) {
          abortRef.current?.abort()
          setGhost(NO_GHOST)
          dismissedRef.current = null
          setRouteRevision((value) => value + 1)
        }
        priorRoute.current = nextRoute
      }, [provider, model])

      React.useEffect(() => {
        abortRef.current?.abort()
        setGhost(NO_GHOST)
        if (dismissedRef.current !== null && dismissedRef.current.draft !== draft) {
          dismissedRef.current = null
        }
      }, [draft])

      React.useEffect(() => {
        if (!running) return
        abortRef.current?.abort()
        setGhost(NO_GHOST)
        dismissedRef.current = null
      }, [running])

      React.useEffect(() => {
        if (sessionId === undefined || sessionId === null) return undefined
        if (!predictionsEnabled || !nextEnabled || running || draft !== '') return undefined
        if (dismissedRef.current !== null && dismissedRef.current.draft === draft) return undefined
        const timer = setTimeout(() => {
          if (composingRef.current) return
          void request('next', '')
        }, SETTLE_MS)
        return () => clearTimeout(timer)
      }, [sessionId, running, draft, request, predictionsEnabled, nextEnabled, compositionEnd, routeRevision])

      React.useEffect(() => {
        if (sessionId === undefined || sessionId === null) return undefined
        if (!predictionsEnabled || !continueEnabled || delaySeconds === undefined || draft.trim() === '' || draft.length < CONTINUE_MIN_CHARS) return undefined
        if (isTriggerToken(draft)) return undefined
        if (dismissedRef.current !== null && dismissedRef.current.draft === draft) return undefined
        const timer = setTimeout(() => {
          if (composingRef.current) return
          const found = elements()
          if (found === null) return
          if (caretAtEnd(found.editor, draft) === null) return
          void request('continue', draft.slice(-MAX_DRAFT_CHARS))
        }, delaySeconds * 1000)
        return () => clearTimeout(timer)
      }, [sessionId, draft, request, predictionsEnabled, continueEnabled, compositionEnd, delaySeconds, provider, model])

      React.useEffect(() => {
        const onKeyDown = (event) => {
          if (!event.altKey || (!event.ctrlKey && !event.metaKey) || event.key !== 'Enter') return
          if (!predictionsEnabled || !shortcutEnabled || event.defaultPrevented) return
          if (event.isComposing === true || event.keyCode === 229 || composingRef.current) return
          if (sessionId === undefined || sessionId === null) return
          if (document.hidden) return
          const found = elements()
          if (found === null) return
          const target = typeof Node !== 'undefined' && event.target instanceof Node ? event.target : null
          const inCard =
            found.card.contains(document.activeElement) || (target !== null && found.card.contains(target))
          if (!inCard) return
          if (draft === '') {
            if (!nextEnabled || running) return
            event.preventDefault()
            event.stopPropagation()
            dismissedRef.current = null
            void request('next', '')
            return
          }
          if (!continueEnabled) return
          if (caretAtEnd(found.editor, draft) === null) return
          if (isTriggerToken(draft)) return
          event.preventDefault()
          event.stopPropagation()
          dismissedRef.current = null
          void request('continue', draft.slice(-MAX_DRAFT_CHARS))
        }
        document.addEventListener('keydown', onKeyDown, true)
        return () => document.removeEventListener('keydown', onKeyDown, true)
      }, [sessionId, draft, running, request, predictionsEnabled, shortcutEnabled, nextEnabled, continueEnabled])

      React.useEffect(() => {
        const onVisibility = () => {
          if (!predictionsEnabled || !nextEnabled || document.hidden) return
          if (draft !== '' || running) return
          if (currentRef.current !== '' || dismissedRef.current !== null) return
          if (sessionId === undefined || sessionId === null) return
          void request('next', '')
        }
        document.addEventListener('visibilitychange', onVisibility)
        return () => document.removeEventListener('visibilitychange', onVisibility)
      }, [draft, running, sessionId, request, predictionsEnabled, nextEnabled])

      const rawCandidate = ghost.items.length > 0
        ? ghost.items[Math.min(ghost.index, ghost.items.length - 1)] ?? ''
        : streamingCandidate(ghost.stream)
      const current = ghost.mode === 'continue' ? joinContinuation(draft, rawCandidate) : rawCandidate
      currentRef.current = current
      const hasCandidate = current !== ''

      const visible =
        predictionsEnabled &&
        (ghost.mode === 'next' ? nextEnabled : continueEnabled) &&
        current !== '' &&
        box !== null &&
        (ghost.mode === 'next'
          ? draft === '' && !running
          : draft.trim() !== '' && !isTriggerToken(draft))

      React.useLayoutEffect(() => {
        if (ghost.mode !== 'next') return undefined
        const measure = () => {
          const found = elements()
          if (found === null) {
            setBox((previous) => (previous === null ? previous : null))
            return
          }
          const cardRect = found.card.getBoundingClientRect()
          const editorRect = found.editor.getBoundingClientRect()
          if (editorRect.width <= 0 || editorRect.height <= 0) {
            setBox((previous) => (previous === null ? previous : null))
            return
          }
          const computed = window.getComputedStyle(found.editor)
          const lineHeight = Number.parseFloat(computed.lineHeight)
          const paddingTop = Number.parseFloat(computed.paddingTop)
          const paddingLeft = Number.parseFloat(computed.paddingLeft)
          const topInset = Number.isFinite(paddingTop) ? paddingTop : EDITOR_INSET_TOP
          const leftInset = Number.isFinite(paddingLeft) ? paddingLeft : EDITOR_INSET_LEFT
          const next = {
            top: Math.max(0, Math.round(editorRect.top - cardRect.top + topInset)),
            left: Math.max(0, Math.round(editorRect.left - cardRect.left + leftInset)),
            right: Math.max(EDITOR_INSET_RIGHT, Math.round(cardRect.right - editorRect.right + EDITOR_SCROLL_MARGIN)),
            height: Number.isFinite(lineHeight) && lineHeight > 0 ? Math.round(lineHeight) : FALLBACK_LINE_HEIGHT,
          }
          setBox((previous) => (sameBox(previous, next) ? previous : next))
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
        return () => {
          observer?.disconnect()
          window.removeEventListener('resize', measure)
        }
      }, [ghost.mode, draft, sessionId, running, hasCandidate])

      React.useLayoutEffect(() => {
        if (ghost.mode !== 'continue') return undefined
        let frame = 0
        const measure = () => {
          frame = 0
          const found = elements()
          if (found === null) {
            setBox((previous) => (previous === null ? previous : null))
            return
          }
          const caret = caretAtEnd(found.editor, draft)
          if (caret === null) {
            setBox((previous) => (previous === null ? previous : null))
            return
          }
          const editorRect = found.editor.getBoundingClientRect()
          if (editorRect.width <= 0 || editorRect.height <= 0) {
            setBox((previous) => (previous === null ? previous : null))
            return
          }
          const cardRect = found.card.getBoundingClientRect()
          const computed = window.getComputedStyle(found.editor)
          const lineHeight = Number.parseFloat(computed.lineHeight)
          const height =
            Number.isFinite(caret.height) && caret.height > 0
              ? Math.round(caret.height)
              : Number.isFinite(lineHeight) && lineHeight > 0
                ? Math.round(lineHeight)
                : FALLBACK_LINE_HEIGHT
          const desired = caret.left - cardRect.left
          const left = Math.max(0, desired)
          const maxWidth = cardRect.right - (cardRect.left + left) - 16
          if (maxWidth < 48) {
            setBox((previous) => (previous === null ? previous : null))
            return
          }
          const top = caret.top - cardRect.top
          if (top < 0 || top > cardRect.height - 8) {
            setBox((previous) => (previous === null ? previous : null))
            return
          }
          const next = {
            top: Math.round(top),
            left: Math.round(left),
            maxWidth: Math.round(maxWidth),
            height,
          }
          setBox((previous) => (sameBox(previous, next) ? previous : next))
        }
        const schedule = () => {
          if (frame === 0) frame = requestAnimationFrame(measure)
        }
        measure()
        document.addEventListener('selectionchange', schedule)
        document.addEventListener('scroll', schedule, true)
        const found = elements()
        window.addEventListener('resize', schedule)
        let observer
        if (found !== null && typeof ResizeObserver === 'function') {
          observer = new ResizeObserver(schedule)
          observer.observe(found.card)
          observer.observe(found.editor)
        }
        return () => {
          if (frame !== 0) cancelAnimationFrame(frame)
          document.removeEventListener('selectionchange', schedule)
          document.removeEventListener('scroll', schedule, true)
          window.removeEventListener('resize', schedule)
          observer?.disconnect()
        }
      }, [ghost.mode, draft, sessionId, running, hasCandidate])

      const accept = () => {
        const value = currentRef.current
        if (value === '' || ghost.active) return
        const expected = ghost.mode === 'continue' ? draft + value : value
        dismissedRef.current = { draft: expected }
        abortRef.current?.abort()
        setGhost(NO_GHOST)
        setBox(null)
        try {
          if (inputActions.insertText(value, inputActions.captureInsertion()) !== true) return
        } catch {
          return
        }
        try {
          const found = elements()
          if (found !== null && !found.card.contains(document.activeElement)) found.editor.focus()
        } catch {
        }
      }
      acceptRef.current = accept

      const cycle = (delta) => {
        setGhost((previous) => {
          if (previous.items.length <= 1) return previous
          const index = (previous.index + delta + previous.items.length) % previous.items.length
          return { ...previous, index }
        })
      }
      cycleRef.current = cycle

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
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            dismissedRef.current = { draft }
            abortRef.current?.abort()
            setGhost(NO_GHOST)
            setBox(null)
            return
          }
          if (event.altKey && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
            if (ghost.items.length <= 1) return
            event.preventDefault()
            event.stopPropagation()
            cycleRef.current?.(event.key === 'ArrowDown' ? 1 : -1)
            return
          }
          if (event.key !== 'Tab' || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return
          if (!inEditor || ghost.active) return
          if (ghost.mode === 'continue' && caretAtEnd(found.editor, draft) === null) return
          event.preventDefault()
          event.stopPropagation()
          acceptRef.current?.()
        }
        document.addEventListener('keydown', onKeyDown, true)
        return () => document.removeEventListener('keydown', onKeyDown, true)
      }, [visible, draft, ghost.items.length, ghost.active, ghost.mode])

      const anchor = h('span', {
        ref: anchorRef,
        'data-composer-prediction-anchor': '',
        'aria-hidden': 'true',
        style: { display: 'none' },
      })

      if (!visible || box === null) return anchor

      const continuation = ghost.mode === 'continue'
      const style = continuation ? CONTINUE_GHOST_STYLE : NEXT_GHOST_STYLE
      const showKeycap = !ghost.active && (!continuation || (box.maxWidth ?? 0) >= 96)
      const showBadge = ghost.items.length > 1

      return h(React.Fragment, null,
        h('span', { role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true', style: { position: 'absolute', width: 1, height: 1, padding: 0, margin: -1, overflow: 'hidden', clipPath: 'inset(50%)', whiteSpace: 'nowrap' } }, ghost.active ? '' : t('ready').replace('{text}', current)),
        h('div',
          {
            style: { ...style, ...box, pointerEvents: 'none' },
            'aria-hidden': 'true',
            'data-composer-prediction': ghost.mode,
            title: current,
          },
          h('span', { style: continuation ? CONTINUE_TEXT_STYLE : TEXT_STYLE }, current),
          showBadge ? h('span', { style: BADGE_STYLE, title: t('more') }, `${ghost.index + 1}/${ghost.items.length}`) : null,
          showKeycap ? h('kbd', { style: KEYCAP_STYLE, title: t('accept') }, 'Tab') : null,
        ),
        h('style', null, GHOST_CSS),
        anchor,
      )
    }

    const EFFORT_VALUES = ['', 'off', 'minimal', 'low', 'medium', 'high', 'max']
    const EFFORT_LABELS = {
      '': 'config.effort.modelDefault',
      off: 'config.effort.off',
      minimal: 'config.effort.minimal',
      low: 'config.effort.low',
      medium: 'config.effort.medium',
      high: 'config.effort.high',
      max: 'config.effort.max',
    }
    const PREDICT_EFFORT_LABELS = { ...EFFORT_LABELS, '': 'config.effort.follow' }
    const ENHANCE_NUMBERS = {
      timeoutMs: [500, 120_000],
      maxOutputTokens: [64, 4_096],
      minTextLength: [1, 10_000],
    }
    const PREDICT_NUMBERS = {
      delaySeconds: [1, 60],
      maxOutputTokens: [16, 4_096],
      timeoutMs: [1_000, 120_000],
      maxMessages: [2, 40],
      maxChars: [500, 40_000],
      maxSuggestions: [1, 5],
      maxToolNotes: [0, 20],
    }

    function formFromSettings(value) {
      const source = value ?? DEFAULT_SETTINGS
      const enhance = source.enhance ?? DEFAULT_SETTINGS.enhance
      const predict = source.predict ?? DEFAULT_SETTINGS.predict
      return {
        enhance: {
          provider: enhance.provider ?? '',
          model: enhance.model ?? '',
          timeoutMs: String(enhance.timeoutMs ?? DEFAULT_SETTINGS.enhance.timeoutMs),
          maxOutputTokens: String(enhance.maxOutputTokens ?? DEFAULT_SETTINGS.enhance.maxOutputTokens),
          minTextLength: String(enhance.minTextLength ?? DEFAULT_SETTINGS.enhance.minTextLength),
          reasoningEffort: enhance.reasoningEffort ?? DEFAULT_SETTINGS.enhance.reasoningEffort,
        },
        predict: {
          enabled: predict.enabled === true,
          nextEnabled: predict.nextEnabled !== false,
          continueEnabled: predict.continueEnabled !== false,
          shortcutEnabled: predict.shortcutEnabled !== false,
          provider: predict.provider ?? '',
          model: predict.model ?? '',
          delaySeconds: String(predict.delaySeconds ?? DEFAULT_SETTINGS.predict.delaySeconds),
          maxOutputTokens: String(predict.maxOutputTokens ?? DEFAULT_SETTINGS.predict.maxOutputTokens),
          timeoutMs: String(predict.timeoutMs ?? DEFAULT_SETTINGS.predict.timeoutMs),
          maxMessages: String(predict.maxMessages ?? DEFAULT_SETTINGS.predict.maxMessages),
          maxChars: String(predict.maxChars ?? DEFAULT_SETTINGS.predict.maxChars),
          maxSuggestions: String(predict.maxSuggestions ?? DEFAULT_SETTINGS.predict.maxSuggestions),
          maxToolNotes: String(predict.maxToolNotes ?? DEFAULT_SETTINGS.predict.maxToolNotes),
          reasoningEffort: predict.reasoningEffort ?? DEFAULT_SETTINGS.predict.reasoningEffort,
        },
      }
    }

    function payloadFromForm(form) {
      const enhance = form.enhance
      const predict = form.predict
      return {
        enhance: {
          provider: enhance.provider,
          model: enhance.model,
          timeoutMs: Number(enhance.timeoutMs),
          maxOutputTokens: Number(enhance.maxOutputTokens),
          minTextLength: Number(enhance.minTextLength),
          reasoningEffort: enhance.reasoningEffort,
        },
        predict: {
          enabled: predict.enabled === true,
          nextEnabled: predict.nextEnabled === true,
          continueEnabled: predict.continueEnabled === true,
          shortcutEnabled: predict.shortcutEnabled === true,
          provider: predict.provider,
          model: predict.model,
          delaySeconds: Number(predict.delaySeconds),
          maxOutputTokens: Number(predict.maxOutputTokens),
          timeoutMs: Number(predict.timeoutMs),
          maxMessages: Number(predict.maxMessages),
          maxChars: Number(predict.maxChars),
          maxSuggestions: Number(predict.maxSuggestions),
          maxToolNotes: Number(predict.maxToolNotes),
          reasoningEffort: predict.reasoningEffort,
        },
      }
    }

    function numberErrors(section, form, ranges) {
      const errors = {}
      for (const [field, [min, max]] of Object.entries(ranges)) {
        const raw = form[section][field]
        const value = Number(raw)
        const valid = field === 'timeoutMs' ? Number.isFinite(value) : Number.isInteger(value)
        if (!valid || value < min || value > max) errors[`${section}.${field}`] = true
      }
      return errors
    }

    function validateForm(form) {
      const errors = {
        ...numberErrors('enhance', form, ENHANCE_NUMBERS),
        ...numberErrors('predict', form, PREDICT_NUMBERS),
      }
      for (const section of ['enhance', 'predict']) {
        const provider = form[section].provider
        const model = form[section].model
        if ((provider === '') !== (model === '')) {
          errors[`${section}.provider`] = true
          errors[`${section}.model`] = true
        }
        if (!EFFORT_VALUES.includes(form[section].reasoningEffort)) {
          errors[`${section}.reasoningEffort`] = true
        }
      }
      for (const field of ['enabled', 'nextEnabled', 'continueEnabled', 'shortcutEnabled']) {
        if (typeof form.predict[field] !== 'boolean') errors[`predict.${field}`] = true
      }
      return { errors, payload: payloadFromForm(form), valid: Object.keys(errors).length === 0 }
    }

    function sameSettings(left, right) {
      return JSON.stringify(left) === JSON.stringify(right)
    }

    function ModelSelect({ id, value, saved, catalog, disabled, t, onChange }) {
      const savedKey = routeKey(saved?.provider ?? '', saved?.model ?? '')
      const selected = routeKey(value.provider, value.model)
      const groups = Array.isArray(catalog) ? catalog : []
      const listed = groups.some((group) => group.models.some((model) => (
        routeKey(group.id, model.id) === savedKey
      )))
      return h('select', {
        id,
        className: 'dep-select',
        value: selected,
        disabled: disabled || catalog === null,
        onChange: (event) => onChange(splitRouteKey(event.target.value)),
      },
      h('option', { value: followSessionKey }, t('followSession')),
      savedKey !== followSessionKey && !listed
        ? h('option', { value: savedKey }, `${t('unavailableModel')} (${saved?.model ?? ''})`)
        : null,
      groups.map((group) => h('optgroup', { key: group.id, label: group.name },
        group.models.map((model) => h('option', {
          key: routeKey(group.id, model.id),
          value: routeKey(group.id, model.id),
        }, `${model.name} (${group.name})`)))))
    }

    function NumberField({ id, value, unit, min, max, disabled, invalid, onChange, t }) {
      return h('div', { className: 'dep-number' },
        h('input', {
          id,
          className: 'dep-input',
          type: 'number',
          inputMode: 'numeric',
          min,
          max,
          step: 1,
          value,
          disabled,
          'aria-invalid': invalid ? 'true' : undefined,
          onChange: (event) => onChange(event.target.value),
        }),
        h('span', { className: 'dep-number-unit', 'aria-hidden': 'true' }, unit))
    }

    function Field({ id, label, note, wide, invalid, children, t }) {
      return h('div', { className: `dep-field${wide ? ' dep-field-wide' : ''}${invalid ? ' dep-field-invalid' : ''}` },
        h('label', { className: 'dep-field-label', htmlFor: id }, label),
        children,
        note !== undefined ? h('div', { className: 'dep-field-note' }, note) : null)
    }

    function EffortSelect({ id, value, options, labels = EFFORT_LABELS, disabled, invalid, onChange, t }) {
      return h('select', {
        id,
        className: 'dep-select',
        value,
        disabled,
        'aria-invalid': invalid ? 'true' : undefined,
        onChange: (event) => onChange(event.target.value),
      }, options.map((option) => h('option', { key: option, value: option }, t(labels[option]))))
    }

    function saveErrorKey(error) {
      if (error?.reason === 'invalid-model') return 'config.error.invalidModel'
      if (error?.reason === 'models-unavailable') return 'config.error.modelsUnavailable'
      if (error?.reason === 'settings-unavailable') return 'config.error.settingsUnavailable'
      if (error?.reason === 'invalid-settings' || error?.reason === 'invalid-field') return 'config.invalid'
      return 'config.saveFailed'
    }

    function FeatureRow({ label, note, checked, disabled, onChange }) {
      return h('div', { className: 'dep-feature', 'data-disabled': disabled ? '' : undefined },
        h('div', { className: 'dep-feature-copy' },
          h('div', { className: 'dep-feature-label' }, label),
          h('div', { className: 'dep-feature-note' }, note)),
        h(Switch, { checked, label, disabled, onChange }))
    }

    function PluginConfig({ t }) {
      const [phase, setPhase] = React.useState('loading')
      const [saved, setSaved] = React.useState(null)
      const [form, setForm] = React.useState(null)
      const [catalog, setCatalog] = React.useState(null)
      const [settingsAttempt, retrySettings] = React.useReducer((count) => count + 1, 0)
      const [modelsAttempt, retryModels] = React.useReducer((count) => count + 1, 0)
      const [errors, setErrors] = React.useState({})
      const [notice, setNotice] = React.useState(null)
      const [failure, setFailure] = React.useState(null)
      const [saving, setSaving] = React.useState(false)
      const dirtyRef = React.useRef(false)

      React.useEffect(() => {
        if (form === null || saved === null) return
        dirtyRef.current = !sameSettings(payloadFromForm(form), payloadFromForm(formFromSettings(saved)))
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
            setForm(formFromSettings(value))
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
        let cancelled = false
        const controller = new AbortController()
        setCatalog(null)
        fetchJson(MODELS_ENDPOINT, { signal: controller.signal }).then(
          (groups) => {
            if (!cancelled) setCatalog(Array.isArray(groups) ? groups : false)
          },
          () => {
            if (!cancelled) setCatalog(false)
          },
        )
        return () => {
          cancelled = true
          controller.abort()
        }
      }, [modelsAttempt])

      if (phase === 'loading') {
        return h('div', { className: 'dep-config' },
          h('div', { className: 'dep-config-head' },
            h('div', { className: 'dep-config-title' }, t('config.label')),
            h('div', { className: 'dep-config-description' }, t('config.description'))),
          h('div', { className: 'dep-config-status', role: 'status' }, t('config.loading')))
      }
      if (phase === 'failed' || form === null || saved === null) {
        return h('div', { className: 'dep-config' },
          h('div', { className: 'dep-config-head' },
            h('div', { className: 'dep-config-title' }, t('config.label')),
            h('div', { className: 'dep-config-description' }, t('config.description'))),
          h('div', { className: 'dep-config-status', role: 'status' }, t('config.loadFailed'),
            h('button', { type: 'button', className: 'dep-btn dep-btn-small', onClick: retrySettings }, t('config.retry'))))
      }

      const payload = payloadFromForm(form)
      const dirty = !sameSettings(payload, payloadFromForm(formFromSettings(saved)))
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
        const checked = validateForm(form)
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
            setForm(formFromSettings(value))
            setErrors({})
            setFailure(null)
            setNotice('saved')
            try {
              window.localStorage.setItem(SETTINGS_CHANGED_KEY, String(Date.now()))
            } catch {}
          },
          (error) => setFailure(saveErrorKey(error)),
        ).finally(() => setSaving(false))
      }

      const reset = () => {
        setForm(formFromSettings(DEFAULT_SETTINGS))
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

      const predict = form.predict
      const enhance = form.enhance

      return h('div', { className: 'dep-config' },
        h('div', { className: 'dep-config-head' },
          h('div', { className: 'dep-config-title' }, t('config.label')),
          h('div', { className: 'dep-config-description' }, t('config.description'))),

        catalog === null ? h('div', { className: 'dep-config-status', role: 'status' }, t('config.modelsLoading')) : null,
        modelsFailed ? h('div', { className: 'dep-config-status', role: 'status' }, t('config.modelsFailed'),
          h('button', { type: 'button', className: 'dep-btn dep-btn-small', onClick: retryModels }, t('config.retry'))) : null,

        h('section', { className: 'dep-config-section' },
          h('div', { className: 'dep-config-section-head' },
            h('div', {},
              h('div', { className: 'dep-config-section-title' }, t('config.predict.title')),
              h('div', { className: 'dep-config-section-description' }, t('config.predict.description'))),
            h(Switch, {
              checked: predict.enabled,
              label: t('config.predict.enabled'),
              disabled: saving,
              onChange: (value) => update('predict', 'enabled', value),
            })),
          h('div', { className: 'dep-feature-list' },
            h(FeatureRow, {
              label: t('config.predict.next'),
              note: t('config.predict.nextNote'),
              checked: predict.nextEnabled,
              disabled: saving || !predict.enabled,
              onChange: (value) => update('predict', 'nextEnabled', value),
            }),
            h(FeatureRow, {
              label: t('config.predict.continue'),
              note: t('config.predict.continueNote'),
              checked: predict.continueEnabled,
              disabled: saving || !predict.enabled,
              onChange: (value) => update('predict', 'continueEnabled', value),
            }),
            h(FeatureRow, {
              label: t('config.predict.shortcut'),
              note: t('config.predict.shortcutNote'),
              checked: predict.shortcutEnabled,
              disabled: saving || !predict.enabled,
              onChange: (value) => update('predict', 'shortcutEnabled', value),
            })),
          h('div', { className: 'dep-config-grid' },
            h(Field, {
              id: 'dep-predict-model',
              label: t('config.predict.model'),
              note: t('config.predict.modelNote'),
              wide: true,
              invalid: errors['predict.provider'] || errors['predict.model'],
              t,
            }, h(ModelSelect, {
              id: 'dep-predict-model',
              value: { provider: predict.provider, model: predict.model },
              saved: saved.predict,
              catalog,
              disabled: saving,
              t,
              onChange: (route) => {
                update('predict', 'provider', route.provider)
                update('predict', 'model', route.model)
              },
            })),
            h(Field, {
              id: 'dep-predict-delay',
              label: t('config.predict.delay'),
              note: t('config.predict.delayNote'),
              invalid: errors['predict.delaySeconds'],
              t,
            }, h(NumberField, {
              id: 'dep-predict-delay',
              value: predict.delaySeconds,
              unit: t('config.unit.seconds'),
              min: 1,
              max: 60,
              disabled: saving,
              invalid: errors['predict.delaySeconds'],
              onChange: (value) => update('predict', 'delaySeconds', value),
              t,
            }))),

          h('details', { className: 'dep-advanced' },
            h('summary', {}, t('config.advanced')),
            h('div', { className: 'dep-config-grid' },
              h(Field, {
                id: 'dep-predict-output',
                label: t('config.predict.maxOutput'),
                invalid: errors['predict.maxOutputTokens'],
                t,
              }, h(NumberField, {
                id: 'dep-predict-output',
                value: predict.maxOutputTokens,
                unit: t('config.unit.tokens'),
                min: 16,
                max: 4096,
                disabled: saving,
                invalid: errors['predict.maxOutputTokens'],
                onChange: (value) => update('predict', 'maxOutputTokens', value),
                t,
              })),
              h(Field, {
                id: 'dep-predict-timeout',
                label: t('config.predict.timeout'),
                invalid: errors['predict.timeoutMs'],
                t,
              }, h(NumberField, {
                id: 'dep-predict-timeout',
                value: predict.timeoutMs,
                unit: t('config.unit.ms'),
                min: 1000,
                max: 120000,
                disabled: saving,
                invalid: errors['predict.timeoutMs'],
                onChange: (value) => update('predict', 'timeoutMs', value),
                t,
              })),
              h(Field, {
                id: 'dep-predict-candidates',
                label: t('config.predict.candidates'),
                invalid: errors['predict.maxSuggestions'],
                t,
              }, h(NumberField, {
                id: 'dep-predict-candidates',
                value: predict.maxSuggestions,
                unit: t('config.unit.items'),
                min: 1,
                max: 5,
                disabled: saving,
                invalid: errors['predict.maxSuggestions'],
                onChange: (value) => update('predict', 'maxSuggestions', value),
                t,
              })),
              h(Field, {
                id: 'dep-predict-messages',
                label: t('config.predict.maxMessages'),
                invalid: errors['predict.maxMessages'],
                t,
              }, h(NumberField, {
                id: 'dep-predict-messages',
                value: predict.maxMessages,
                unit: t('config.unit.messages'),
                min: 2,
                max: 40,
                disabled: saving,
                invalid: errors['predict.maxMessages'],
                onChange: (value) => update('predict', 'maxMessages', value),
                t,
              })),
              h(Field, {
                id: 'dep-predict-chars',
                label: t('config.predict.maxChars'),
                invalid: errors['predict.maxChars'],
                t,
              }, h(NumberField, {
                id: 'dep-predict-chars',
                value: predict.maxChars,
                unit: t('config.unit.chars'),
                min: 500,
                max: 40000,
                disabled: saving,
                invalid: errors['predict.maxChars'],
                onChange: (value) => update('predict', 'maxChars', value),
                t,
              })),
              h(Field, {
                id: 'dep-predict-tools',
                label: t('config.predict.toolNotes'),
                invalid: errors['predict.maxToolNotes'],
                t,
              }, h(NumberField, {
                id: 'dep-predict-tools',
                value: predict.maxToolNotes,
                unit: t('config.unit.items'),
                min: 0,
                max: 20,
                disabled: saving,
                invalid: errors['predict.maxToolNotes'],
                onChange: (value) => update('predict', 'maxToolNotes', value),
                t,
              })),
              h(Field, {
                id: 'dep-predict-effort',
                label: t('config.predict.reasoning'),
                invalid: errors['predict.reasoningEffort'],
                t,
              }, h(EffortSelect, {
                id: 'dep-predict-effort',
                value: predict.reasoningEffort,
                options: EFFORT_VALUES,
                labels: PREDICT_EFFORT_LABELS,
                disabled: saving,
                invalid: errors['predict.reasoningEffort'],
                onChange: (value) => update('predict', 'reasoningEffort', value),
                t,
              }))))),

        h('section', { className: 'dep-config-section' },
          h('div', { className: 'dep-config-section-head' },
            h('div', {},
              h('div', { className: 'dep-config-section-title' }, t('config.enhance.title')),
              h('div', { className: 'dep-config-section-description' }, t('config.enhance.description')))),
          h('div', { className: 'dep-config-grid' },
            h(Field, {
              id: 'dep-enhance-model',
              label: t('config.enhance.model'),
              note: t('config.enhance.modelNote'),
              wide: true,
              invalid: errors['enhance.provider'] || errors['enhance.model'],
              t,
            }, h(ModelSelect, {
              id: 'dep-enhance-model',
              value: { provider: enhance.provider, model: enhance.model },
              saved: saved.enhance,
              catalog,
              disabled: saving,
              t,
              onChange: (route) => {
                update('enhance', 'provider', route.provider)
                update('enhance', 'model', route.model)
              },
            })),
            h(Field, {
              id: 'dep-enhance-effort',
              label: t('config.enhance.reasoning'),
              note: t('config.enhance.reasoningNote'),
              invalid: errors['enhance.reasoningEffort'],
              t,
            }, h(EffortSelect, {
              id: 'dep-enhance-effort',
              value: enhance.reasoningEffort,
              options: EFFORT_VALUES,
              disabled: saving,
              invalid: errors['enhance.reasoningEffort'],
              onChange: (value) => update('enhance', 'reasoningEffort', value),
              t,
            }))),

          h('details', { className: 'dep-advanced' },
            h('summary', {}, t('config.advanced')),
            h('div', { className: 'dep-config-grid' },
              h(Field, {
                id: 'dep-enhance-timeout',
                label: t('config.enhance.timeout'),
                invalid: errors['enhance.timeoutMs'],
                t,
              }, h(NumberField, {
                id: 'dep-enhance-timeout',
                value: enhance.timeoutMs,
                unit: t('config.unit.ms'),
                min: 500,
                max: 120000,
                disabled: saving,
                invalid: errors['enhance.timeoutMs'],
                onChange: (value) => update('enhance', 'timeoutMs', value),
                t,
              })),
              h(Field, {
                id: 'dep-enhance-output',
                label: t('config.enhance.maxOutput'),
                invalid: errors['enhance.maxOutputTokens'],
                t,
              }, h(NumberField, {
                id: 'dep-enhance-output',
                value: enhance.maxOutputTokens,
                unit: t('config.unit.tokens'),
                min: 64,
                max: 4096,
                disabled: saving,
                invalid: errors['enhance.maxOutputTokens'],
                onChange: (value) => update('enhance', 'maxOutputTokens', value),
                t,
              })),
              h(Field, {
                id: 'dep-enhance-min',
                label: t('config.enhance.minLength'),
                invalid: errors['enhance.minTextLength'],
                t,
              }, h(NumberField, {
                id: 'dep-enhance-min',
                value: enhance.minTextLength,
                unit: t('config.unit.chars'),
                min: 1,
                max: 10000,
                disabled: saving,
                invalid: errors['enhance.minTextLength'],
                onChange: (value) => update('enhance', 'minTextLength', value),
                t,
              }))))),

        h('div', { className: 'dep-config-footer' },
          h('div', { className: 'dep-config-status', role: 'status', 'aria-live': 'polite' }, status),
          h('div', { className: 'dep-config-actions' },
            h('button', { type: 'button', className: 'dep-btn', disabled: saving, onClick: reset }, t('config.reset')),
            h('button', {
              type: 'button',
              className: 'dep-btn dep-btn-primary',
              disabled: saving || !dirty,
              onClick: save,
            }, saving ? t('config.saving') : t('config.save')))))
    }

    return {
      inject: ['slots', 'locale'],
      __testing: {
        joinContinuation,
        parseSseText,
        streamingCandidate,
        cleanLine,
        consumeStream,
        buttonState,
        enhanceMessageKey,
        enhanceParseFrame,
        enhanceParseSseText,
        consumeEnhanceSse,
        formFromSettings,
        payloadFromForm,
        validateForm,
        sameSettings,
        saveErrorKey,
        modelKey,
        routeKey,
        splitRouteKey,
        publishSettings,
        readSettings,
        DICTIONARIES,
      },
      apply(ctx) {
        const t = ctx.locale.bind(NS)
        ctx.effect(() => ctx.locale.register(NS, DICTIONARIES))
        ctx.effect(() => {
          if (typeof document === 'undefined') return undefined
          const style = document.createElement('style')
          style.dataset.plugin = PACKAGE_NAME
          style.textContent = CONFIG_CSS + SWITCH_CSS + ENHANCE_CSS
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
        }, (slotProps) => h(ComposerPrediction, { ...slotProps, t })))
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
        }, (slotProps) => h(PluginConfig, { ...slotProps, t })))
      },
    }
  },
})
