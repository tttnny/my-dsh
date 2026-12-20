window.__ModuleLoader__.load({
  id: '@lynn123411/dsh-creator-run-code',
  factory(require) {
    const React = require('react')

    const NAME = '@lynn123411/dsh-creator-run-code'
    const ORIGIN_EVENT = 'creator-run-code/workflow-origin'
    const ORIGIN_KIND = 'creator-run-code-workflow-origin'
    const FAILURE_EVENT = 'creator-run-code/recording-failure'
    const FAILURE_KIND = 'creator-run-code-recording-failure'
    const WORKFLOW_RUN_KEY = 'workflow-run'

    const origins = new Map()
    let officialPanel = undefined

    function originDefinition() {
      return {
        kind: ORIGIN_KIND,
        match(event) {
          if (event.type !== ORIGIN_EVENT) return null
          const data = event.data
          if (data === null || typeof data !== 'object') return null
          return { id: String(data.runId), role: 'start' }
        },
        start(_context, match) {
          const data = match.event.data
          origins.set(String(data.runId), String(data.callId))
          return { callId: String(data.callId) }
        },
        update(context, match) {
          const data = match.event.data
          origins.set(String(data.runId), String(data.callId))
          return { callId: String(data.callId) }
        },
      }
    }

    function recordingFailureDefinition() {
      return {
        kind: FAILURE_KIND,
        target: 'chat',
        match(event) {
          if (event.type !== FAILURE_EVENT) return null
          return { id: String(event.seq), role: 'start' }
        },
        start(_context, match) {
          return { message: String(match.event.data.message) }
        },
        update(context) {
          return context.state
        },
        buildViewNode(context) {
          if (context.start === undefined) return null
          return {
            key: context.key,
            kind: FAILURE_KIND,
            id: context.id,
            target: 'chat',
            anchorSeq: context.start.event.seq,
            location: context.start.location,
            visibility: 'visible',
            data: { message: context.state.message },
          }
        },
      }
    }

    function RecordingFailureNotice({ node }) {
      return React.createElement('div', {
        role: 'status',
        'data-creator-run-code-notice': 'recording-failure',
        style: { padding: '4px 8px', fontSize: '12px', color: 'var(--dsw-alias-state-warning-primary, #a15c00)' },
      }, 'ⓘ ' + (node && node.data ? node.data.message : ''))
    }

    function WorkflowRunWithOrigin(props) {
      const panel = officialPanel === undefined ? null : React.createElement(officialPanel, props)
      const id = props.node === undefined ? undefined : String(props.node.id)
      const callId = id === undefined ? undefined : origins.get(id)
      if (callId === undefined) return panel
      const badge = React.createElement('button', {
        type: 'button',
        'data-creator-run-code-origin': callId,
        title: '来自 run_code',
        onClick: typeof props.inspectCall === 'function' ? () => { props.inspectCall(callId) } : undefined,
        style: {
          position: 'absolute', top: '4px', right: '8px', padding: '0 6px', border: 'none', borderRadius: '6px',
          fontSize: '11px', lineHeight: '18px', cursor: props.inspectCall === undefined ? 'default' : 'pointer',
          opacity: 0.85, background: 'var(--dsw-alias-bg-layer-2)', color: 'var(--dsw-alias-label-secondary)',
        },
      }, 'run_code')
      return React.createElement('div', { style: { position: 'relative' } }, panel, badge)
    }

    function apply(ctx) {
      ctx.effect(() => ctx.uiConversation.events.register(originDefinition()), 'creator-run-code: workflow origin definition')
      ctx.effect(() => ctx.uiConversation.events.register(recordingFailureDefinition()), 'creator-run-code: recording failure definition')

      ctx.slots.inject('conversation.chat.node', () => ctx.slots.register({
        name: 'conversation.chat.node',
        key: FAILURE_KIND,
        priority: -1,
      }, RecordingFailureNotice))

      ctx.slots.inject('conversation.chat.node', () => {
        const official = ctx.slots.entriesOfSlot('conversation.chat.node')
          .find((entry) => entry.options.key === WORKFLOW_RUN_KEY)
        if (official === undefined) return () => {}
        officialPanel = official.component
        const options = {
          name: 'conversation.chat.node',
          key: WORKFLOW_RUN_KEY,
          priority: -1,
        }
        if (official.locale !== undefined) options.locale = official.locale
        if (official.inject !== undefined) options.inject = (...args) => official.inject(...args)
        return ctx.slots.register(options, WorkflowRunWithOrigin)
      })

      ctx.effect(() => () => { origins.clear() }, 'creator-run-code: clear workflow origins')
    }

    return { name: NAME, inject: ['slots', 'uiConversation'], apply }
  },
})
