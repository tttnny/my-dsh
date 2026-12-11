import { useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react'
import { IconCheckOutlineRegular, IconChevronRightOutlineRegular, MenuGroup, StateDot, Tag } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ModelDirectoryState, ModelSelectInjected } from '@deepseek-ai/dsh-client-ui-model-selection/client'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { effortFor, readEfforts } from './effort-memory.ts'
import { isFavorite, readFavorites, storageOf } from './favorites.ts'
import type { PickerStore } from './picker-state.ts'
import { planModelCommit, sameModel, selectionOf } from './selection.ts'
import type { CatalogModel } from './rows.ts'
import css from './ModelOptions.module.css'

export const QUICK_MODELS_PANE = 'lynn-quick-models'

type QuickModelsOptionProps = PropsRuntime<'conversation.input.model.options'>
  & PropsLocale<'modelSubmenu'>
  & Pick<ModelSelectInjected, 'available' | 'directory'>

export function QuickModelsOption({ available, directory, locked, openPane, t }: QuickModelsOptionProps) {
  const pending = useSyncExternalStore((listener) => directory.subscribe(listener), () => directory.getSnapshot().pending)
  if (!available) return null

  const title = t('picker.quick')
  return <button
    type="button"
    role="menuitem"
    aria-haspopup="menu"
    data-model-menu-pane={QUICK_MODELS_PANE}
    className={css.quickOption}
    disabled={locked || pending !== null}
    onClick={() => {
      if (locked || directory.getSnapshot().pending !== null) return
      openPane({ key: QUICK_MODELS_PANE, title })
    }}
  >
    <span className={css.quickCopy}>{title}</span>
    <IconChevronRightOutlineRegular className={css.quickChevron} size={12} aria-hidden="true" />
  </button>
}

function confirmOnTab(event: KeyboardEvent<HTMLButtonElement>): void {
  if (event.key !== 'Tab' || event.shiftKey || event.nativeEvent.isComposing) return
  event.preventDefault()
  event.stopPropagation()
  event.currentTarget.click()
}

type QuickModelsProps = PropsRuntime<'conversation.input.model.pane'>
  & PropsLocale<'modelSubmenu'>
  & Pick<ModelSelectInjected, 'directory' | 'resolveText' | 'select'>
  & {
    readonly sessionId: string
    readonly picker: PickerStore
  }

export function QuickModels({ sessionId, picker, locked, dismiss, reportFailure, directory, resolveText, select, t }: QuickModelsProps) {
  const state = useSyncExternalStore<ModelDirectoryState>((listener) => directory.subscribe(listener), () => directory.getSnapshot())
  const [favorites] = useState(() => readFavorites(storageOf()))
  const open = useRef(false)
  useLayoutEffect(() => {
    open.current = true
    return () => { open.current = false }
  }, [])

  const live = selectionOf(state)
  const busy = locked || state.pending !== null
  const groups = state.groups.flatMap((group) => {
    const models = group.models.filter((model) =>
      (live !== null && sameModel(live, group.id, model.id)) || isFavorite(favorites, group.id, model.id))
    return models.length === 0 ? [] : [{ ...group, models }]
  })

  const choose = async (provider: string, model: CatalogModel): Promise<void> => {
    if (busy || directory.getSnapshot().pending !== null) return
    const remembered = effortFor(readEfforts(storageOf()), provider, model.id)
    const selection = planModelCommit(live, provider, model.id, () => model.reasoning, remembered)
    if (selection === null) {
      dismiss()
      return
    }
    const result = await select(selection)
    if (result === undefined) return
    if (result.ok) {
      if (open.current) dismiss()
      return
    }
    reportFailure(result.error.code === 'session/writer-held'
      ? t('error.sessionInUse')
      : t('error.action', { message: `${result.error.code}: ${result.error.message}` }))
  }

  return <div role="menu" aria-label={t('picker.quick')} aria-busy={busy}>
    {groups.length === 0 && <div className={css.notice} role="status">
      {t(state.status === 'loading' ? 'status.loading' : 'status.empty')}
    </div>}
    {groups.map((group) => <MenuGroup key={group.id} label={group.name}>
      {group.models.map((model) => {
        const selected = live !== null && sameModel(live, group.id, model.id)
        const pending = state.pending !== null && sameModel(state.pending, group.id, model.id)
        return <button
          key={model.id}
          type="button"
          role="menuitemradio"
          aria-checked={selected}
          aria-disabled={busy}
          autoFocus={selected}
          className={css.quickOption}
          title={model.name}
          onClick={() => { void choose(group.id, model) }}
          onKeyDown={confirmOnTab}
        >
          <span className={css.quickCopy}>
            <span className={css.quickName}>{model.name}</span>
            {model.badge !== undefined && <Tag className={css.quickBadge} tone={model.badge.tone}>{resolveText(model.badge.text)}</Tag>}
          </span>
          <span className={css.quickCheck} aria-hidden="true">
            {pending ? <StateDot state="ongoing" /> : selected && <IconCheckOutlineRegular size={14} />}
          </span>
        </button>
      })}
    </MenuGroup>)}
    <div className={css.quickFooter}>
      <button
        type="button"
        role="menuitem"
        aria-haspopup="dialog"
        className={css.quickOption}
        disabled={busy}
        onClick={() => {
          if (busy || directory.getSnapshot().pending !== null) return
          dismiss()
          picker.open(sessionId)
        }}
        onKeyDown={confirmOnTab}
      >
        <span className={css.quickCopy}>{t('picker.browseAll')}</span>
        <IconChevronRightOutlineRegular size={12} />
      </button>
    </div>
  </div>
}
