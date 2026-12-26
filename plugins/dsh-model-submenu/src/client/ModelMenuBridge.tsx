import { useLayoutEffect, useRef, useState } from 'react'
import type { ModelSelectInjected } from '@deepseek-ai/dsh-client-ui-model-selection/client'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { QUICK_MODELS_PANE, QuickModelsOption } from './QuickModels.tsx'
import type { PickerStore } from './picker-state.ts'

const ROW_READY_TIMEOUT_MS = 120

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
  const { available, directory, locked, openPane, t } = props
  const marker = useRef<HTMLSpanElement>(null)
  const activate = useRef<() => void>(() => {})
  const [fallback, setFallback] = useState(false)

  useLayoutEffect(() => {
    activate.current = () => {
      if (!locked && directory.getSnapshot().pending === null) {
        openPane({ key: QUICK_MODELS_PANE, title: t('picker.quick') })
      }
    }
  }, [directory, locked, openPane, t])

  useLayoutEffect(() => {
    if (!available) {
      setFallback(false)
      return
    }

    let cancelled = false
    let settled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    let frame: number | undefined
    let observer: MutationObserver | undefined
    const undo: (() => void)[] = []
    const restore = () => { for (const cleanup of undo.splice(0).reverse()) cleanup() }
    const stopWaiting = () => {
      if (timer !== undefined) {
        clearTimeout(timer)
        timer = undefined
      }
      if (frame !== undefined && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(frame)
      }
      frame = undefined
      observer?.disconnect()
      observer = undefined
    }
    const fallback = () => {
      if (cancelled || settled) return
      settled = true
      stopWaiting()
      restore()
      setFallback(true)
    }
    const attempt = (): boolean => {
      if (cancelled || settled) return true
      const row = findModelRow(marker.current)
      if (row === null) return false
      try {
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
        settled = true
        stopWaiting()
        setFallback(false)
        return true
      } catch {
        restore()
        fallback()
        return true
      }
    }

    if (attempt()) {
      return () => {
        cancelled = true
        stopWaiting()
        restore()
      }
    }

    const menu = marker.current?.closest('[data-model-menu]') ?? marker.current?.parentElement
    if (menu !== null && menu !== undefined && typeof MutationObserver !== 'undefined') {
      observer = new MutationObserver(() => {
        if (!cancelled && !settled) attempt()
      })
      observer.observe(menu, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['data-provider-id', 'data-model-id', 'role', 'data-model-menu'],
      })
    }
    const retry = () => {
      if (cancelled || settled) return
      if (attempt()) return
      if (typeof requestAnimationFrame === 'function') frame = requestAnimationFrame(retry)
    }
    if (typeof requestAnimationFrame === 'function') frame = requestAnimationFrame(retry)
    timer = setTimeout(() => {
      if (cancelled || settled) return
      if (!attempt()) fallback()
    }, ROW_READY_TIMEOUT_MS)

    return () => {
      cancelled = true
      stopWaiting()
      restore()
    }
  }, [available])

  if (!available) return null
  return <>
    <span ref={marker} hidden />
    {fallback && <QuickModelsOption {...props} />}
  </>
}
