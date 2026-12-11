import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { IconChevronRightOutlineRegular, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ModelSelectInjected } from '@deepseek-ai/dsh-client-ui-model-selection/client'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { QUICK_MODELS_PANE, QuickModelsOption } from './QuickModels.tsx'
import type { PickerStore } from './picker-state.ts'
import css from './ModelOptions.module.css'

function findModelRow(marker: HTMLSpanElement | null): HTMLButtonElement | null {
  const rows = marker?.closest('[data-model-menu][role="menu"]')?.querySelectorAll<HTMLButtonElement>(
    ':scope > button[role="menuitem"]:has(> span > span[data-provider-id][data-model-id])',
  )
  return rows?.length === 1 ? rows.item(0) : null
}

type ModelMenuBridgeProps = PropsRuntime<'conversation.input.model.options'>
  & PropsLocale<'modelSubmenu'>
  & Pick<ModelSelectInjected, 'available' | 'directory'>
  & { readonly sessionId: string; readonly picker: PickerStore }

export function ModelMenuBridge(props: ModelMenuBridgeProps) {
  const { available, directory, dismiss, locked, openPane, picker, sessionId, t } = props
  const marker = useRef<HTMLSpanElement>(null)
  const activate = useRef<() => void>(() => {})
  const [override, setOverride] = useState<HTMLSpanElement | 'fallback' | null>(null)
  const pending = useSyncExternalStore((listener) => directory.subscribe(listener), () => directory.getSnapshot().pending)
  const busy = locked || pending !== null

  useLayoutEffect(() => {
    activate.current = () => {
      if (!locked && directory.getSnapshot().pending === null) {
        openPane({ key: QUICK_MODELS_PANE, title: t('picker.quick') })
      }
    }
  }, [directory, locked, openPane, t])

  useLayoutEffect(() => {
    if (!available) {
      setOverride(null)
      return
    }

    const undo: (() => void)[] = []
    const restore = () => { for (const cleanup of undo.reverse()) cleanup() }
    try {
      const row = findModelRow(marker.current)
      if (row === null) {
        setOverride('fallback')
        return
      }

      const mount = row.ownerDocument.createElement('span')
      mount.style.display = 'contents'
      row.after(mount)
      undo.push(() => mount.remove())
      for (const [name, value] of [['data-model-menu-pane', QUICK_MODELS_PANE], ['aria-haspopup', 'menu']] as const) {
        const previous = row.getAttribute(name)
        row.setAttribute(name, value)
        undo.push(() => {
          if (previous === null) row.removeAttribute(name)
          else row.setAttribute(name, previous)
        })
      }
      const redirect = (event: MouseEvent) => {
        if (event.defaultPrevented) return
        event.preventDefault()
        event.stopPropagation()
        activate.current()
      }
      row.addEventListener('click', redirect, true)
      undo.push(() => row.removeEventListener('click', redirect, true))
      setOverride(mount)
    } catch {
      restore()
      setOverride('fallback')
      return
    }
    return restore
  }, [available])

  if (!available) return null
  return <>
    <span ref={marker} hidden />
    {override === 'fallback' ? <QuickModelsOption {...props} /> : override !== null && createPortal(
      <Tooltip label={t('picker.browseAll')} delayMs={300} disabled={busy} portal>
        <button
          className={css.modelBrowse}
          type="button"
          role="menuitem"
          aria-haspopup="dialog"
          aria-label={t('picker.browseAll')}
          disabled={busy}
          onClick={() => {
            if (locked || directory.getSnapshot().pending !== null) return
            dismiss()
            picker.open(sessionId)
          }}
        >
          <IconChevronRightOutlineRegular size={12} />
        </button>
      </Tooltip>,
      override,
    )}
  </>
}
