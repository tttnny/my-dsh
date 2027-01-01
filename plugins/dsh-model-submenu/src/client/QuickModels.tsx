import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent } from 'react'
import { IconCheckOutlineRegular, IconChevronRightOutlineRegular, MenuGroup, StateDot, Tag } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ModelDirectoryState, ModelSelectInjected } from '@deepseek-ai/dsh-client-ui-model-selection/client'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { FAVORITES_KEY, isFavorite, readFavorites } from './favorites.ts'
import { EFFORTS_KEY, effortFor, readEfforts, type RememberedEffort } from './effort-memory.ts'
import { rememberedEffortLabel } from './model-policy.ts'
import { RECENT_KEY, readRecent } from './recent.ts'
import { storageOf } from './safe-storage.ts'
import type { PickerStore } from './picker-state.ts'
import { flattenGroups, modelKey, type CatalogModel } from './rows.ts'
import { commitSelection, sameModel, selectionOf } from './selection.ts'
import { LoadNotices } from './StatusNotices.tsx'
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
  & Pick<ModelSelectInjected, 'directory' | 'resolveText' | 'select' | 'load'>
  & {
    readonly sessionId: string
    readonly picker: PickerStore
  }

export function QuickModels({ sessionId, picker, locked, dismiss, reportFailure, directory, resolveText, select, load, t }: QuickModelsProps) {
  const state = useSyncExternalStore<ModelDirectoryState>((listener) => directory.subscribe(listener), () => directory.getSnapshot())
  const [favorites, setFavorites] = useState(() => readFavorites(storageOf()))
  const [recent, setRecent] = useState(() => readRecent(storageOf()))
  const [memory, setMemory] = useState<readonly RememberedEffort[]>(() => readEfforts(storageOf()))
  const open = useRef(false)
  useLayoutEffect(() => {
    open.current = true
    return () => { open.current = false }
  }, [])
  useEffect(() => {
    const onStorage = (event: StorageEvent): void => {
      if (event.key !== null && event.key !== FAVORITES_KEY && event.key !== RECENT_KEY && event.key !== EFFORTS_KEY) return
      const storage = storageOf()
      if (event.key === null || event.key === FAVORITES_KEY) setFavorites(readFavorites(storage))
      if (event.key === null || event.key === RECENT_KEY) setRecent(readRecent(storage))
      if (event.key === null || event.key === EFFORTS_KEY) setMemory(readEfforts(storage))
    }
    window.addEventListener('storage', onStorage)
    return () => { window.removeEventListener('storage', onStorage) }
  }, [])

  const live = selectionOf(state)
  const busy = locked || state.pending !== null
  const catalog = useMemo(() => new Map(flattenGroups(state.groups).map((row) => [
    modelKey(row.provider, row.model), row,
  ])), [state.groups])
  const seenFavorites = new Set<string>()
  const favoritesRows = favorites.flatMap((entry) => {
    const key = modelKey(entry.provider, entry.model)
    if (seenFavorites.has(key)) return []
    seenFavorites.add(key)
    const row = catalog.get(key)
    return row === undefined ? [] : [row]
  })
  const groups = live === null || isFavorite(favorites, live.provider, live.model)
    ? []
    : state.groups.flatMap((group) => {
      const models = group.models.filter((model) => sameModel(live, group.id, model.id))
      return models.length === 0 ? [] : [{ ...group, models }]
    })
  const recentRows = recent.flatMap((entry) => {
    if (live !== null && sameModel(live, entry.provider, entry.model)) return []
    if (isFavorite(favorites, entry.provider, entry.model)) return []
    const row = catalog.get(modelKey(entry.provider, entry.model))
    return row === undefined ? [] : [row]
  })

  const choose = async (provider: string, model: CatalogModel): Promise<void> => {
    if (busy || directory.getSnapshot().pending !== null) return
    await commitSelection({
      live,
      provider,
      model: model.id,
      reasoningOf: () => model.reasoning,
      locked,
      isPending: () => directory.getSnapshot().pending !== null,
      active: () => open.current,
      select,
      close: dismiss,
      reportFailure,
      t,
    })
  }

  const renderModel = (provider: string, model: CatalogModel, selected: boolean, providerName?: string) => {
    const pending = state.pending !== null && sameModel(state.pending, provider, model.id)
    const effortLabel = rememberedEffortLabel(provider, model.reasoning, effortFor(memory, provider, model.id))
    return <button
      key={`${provider}/${model.id}`}
      type="button"
      role="menuitemradio"
      aria-checked={selected}
      aria-disabled={busy}
      autoFocus={selected}
      className={css.quickOption}
      title={model.name}
      onClick={() => { void choose(provider, model) }}
      onKeyDown={confirmOnTab}
    >
      <span className={css.quickCopy}>
        <span className={css.quickHead}>
          <span className={css.quickName}>{model.name}</span>
          {model.badge !== undefined && <Tag className={css.quickBadge} tone={model.badge.tone}>{resolveText(model.badge.text)}</Tag>}
        </span>
        {providerName !== undefined && <span className={css.quickProvider}>{providerName}</span>}
      </span>
      {effortLabel !== undefined && <span className={css.quickEffort}>{effortLabel}</span>}
      <span className={css.quickCheck} aria-hidden="true">
        {pending ? <StateDot state="ongoing" /> : selected && <IconCheckOutlineRegular size={14} />}
      </span>
    </button>
  }

  const loading = state.status === 'loading'
  const failed = state.status === 'error' && state.error !== null
  const showEmpty = favoritesRows.length === 0 && groups.length === 0 && recentRows.length === 0
    && !loading && !failed && state.failures.length === 0

  return <div role="menu" aria-label={t('picker.quick')} aria-busy={busy}>
    <LoadNotices state={state} failures={state.failures} onReload={load} t={t} />
    {showEmpty && <div className={css.notice}>{t('status.empty')}</div>}
    {favoritesRows.length > 0 && <MenuGroup label={t('picker.favorites')}>
      {favoritesRows.map((row) => renderModel(
        row.provider, row.entry, live !== null && sameModel(live, row.provider, row.model), row.providerName,
      ))}
    </MenuGroup>}
    {recentRows.length > 0 && <MenuGroup label={t('picker.recent')}>
      {recentRows.map((row) => renderModel(row.provider, row.entry, false, row.providerName))}
    </MenuGroup>}
    {groups.map((group) => <MenuGroup key={group.id} label={group.name}>
      {group.models.map((model) => renderModel(
        group.id, model, live !== null && sameModel(live, group.id, model.id),
      ))}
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
