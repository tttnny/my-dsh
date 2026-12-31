
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import {
  IconSearchOutlineRegular,
  Input,
  Modal,
} from '@deepseek-ai/dsh-client-ui-primitives'
import type { ModelDirectoryState } from '@deepseek-ai/dsh-client-ui-model-selection/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { ModelRow } from './ModelRow.tsx'
import { isFavorite, orderWithFavorites } from './favorites.ts'
import type { ModelFacts } from './model-facts.ts'
import { metaSegments } from './model-facts.ts'
import {
  ALL_TAB,
  MODEL_LIST_PAGE_SIZE,
  flattenGroups,
  pickerTabs,
  rowsForTab,
  createModelSearch,
  type CatalogModel,
  type ModelRow as CatalogRow,
} from './rows.ts'
import { Tag, isMobileDevice } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ModelFactsLookup } from './facts-source.ts'
import type { Selection } from './selection.ts'
import { LoadNotices } from './StatusNotices.tsx'
import css from './ModelOptions.module.css'

export interface ModelPickerProps {
  readonly open: boolean
  readonly resolveText: (text: NonNullable<CatalogModel['badge']>['text']) => string
  readonly state: ModelDirectoryState
  readonly live: Selection | null
  readonly facts: ModelFactsLookup
  readonly favorites: readonly { readonly provider: string; readonly model: string }[]
  readonly busy: boolean
  readonly staleCount: number
  readonly onPick: (provider: string, model: string) => void
  readonly onToggleFavorite: (provider: string, model: string) => void
  readonly onCleanupStale: () => void
  readonly onReload: () => void
  readonly onClose: () => void
}

export function ModelPicker({
  open, resolveText, state, live, facts, favorites, busy, staleCount, onPick, onToggleFavorite,
  onCleanupStale, onReload, onClose, t,
}: ModelPickerProps & PropsLocale<'modelSubmenu'>) {
  const id = useId()
  const listRef = useRef<HTMLDivElement | null>(null)
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([])
  const [query, setQuery] = useState('')
  const [tab, setTab] = useState(ALL_TAB)
  const [rowLimit, setRowLimit] = useState(MODEL_LIST_PAGE_SIZE)

  const tabs = useMemo(() => pickerTabs(state.groups, t('picker.all')), [state.groups, t])
  const activeTab = tabs.some((entry) => entry.id === tab) ? tab : ALL_TAB
  const search = useMemo(
    () => createModelSearch(rowsForTab(flattenGroups(state.groups), activeTab)),
    [state.groups, activeTab],
  )
  const visible = useMemo(() => orderWithFavorites(
    search.search(query),
    (row) => isFavorite(favorites, row.provider, row.model),
  ), [search, query, favorites])
  const rendered = activeTab === ALL_TAB && query === '' ? visible.slice(0, rowLimit) : visible
  const hasMore = rendered.length < visible.length

  useEffect(() => {
    if (!open) return
    setQuery('')
    setTab(ALL_TAB)
    setRowLimit(MODEL_LIST_PAGE_SIZE)
    if (listRef.current !== null) listRef.current.scrollTop = 0
  }, [open])

  useEffect(() => {
    setRowLimit(MODEL_LIST_PAGE_SIZE)
    if (listRef.current !== null) listRef.current.scrollTop = 0
  }, [activeTab, query])

  useEffect(() => {
    if (activeTab === tab) return
    setTab(ALL_TAB)
    if (listRef.current !== null) listRef.current.scrollTop = 0
  }, [activeTab, tab])

  if (!open) return null

  const moveTab = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.nativeEvent.isComposing) return
    const index = tabs.findIndex((entry) => entry.id === activeTab)
    if (index < 0) return
    let next: number
    switch (event.key) {
      case 'ArrowRight': next = (index + 1) % tabs.length; break
      case 'ArrowLeft': next = (index - 1 + tabs.length) % tabs.length; break
      case 'Home': next = 0; break
      case 'End': next = tabs.length - 1; break
      default: return
    }
    event.preventDefault()
    const entry = tabs[next]
    if (entry === undefined) return
    setTab(entry.id)
    tabRefs.current[next]?.focus()
  }

  const pick = (row: CatalogRow) => {
    onPick(row.provider, row.model)
  }
  const failures = state.failures.filter((failure) => activeTab === ALL_TAB || failure.id === activeTab)
  const failed = state.error !== null && state.status === 'error'
  const loading = state.status === 'loading'
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t('picker.title')}
      closeLabel={t('picker.close')}
      className={css.pickerDialog ?? ''}
      contentClassName={css.pickerContent ?? ''}
    >
      <div className={css.pickerBody}>
        <div className={css.pickerSearch}>
          <Input
            className={css.pickerSearchInput ?? ''}
            type="text"
            role="searchbox"
            aria-label={t('picker.search')}
            aria-controls={`${id}-list`}
            placeholder={t('picker.search')}
            icon={<IconSearchOutlineRegular size={14} />}
            value={query}
            readOnly={busy}
            onChange={(event) => { setQuery(event.target.value) }}
            data-modal-autofocus={isMobileDevice() ? undefined : ''}
          />
        </div>
        <div className={css.pickerTabs} role="tablist" aria-label={t('picker.title')} onKeyDown={moveTab}>
          {tabs.map((entry, index) => (
            <button
              key={entry.id}
              type="button"
              role="tab"
              id={`${id}-tab-${entry.id}`}
              ref={(element) => { tabRefs.current[index] = element }}
              aria-selected={entry.id === activeTab}
              aria-controls={`${id}-list`}
              tabIndex={entry.id === activeTab ? 0 : -1}
              className={css.pickerTab}
              onClick={() => { setTab(entry.id) }}
            >
              {entry.label}
            </button>
          ))}
        </div>
        <div
          ref={listRef}
          id={`${id}-list`}
          role="tabpanel"
          aria-labelledby={`${id}-tab-${activeTab}`}
          className={css.pickerList}
          onScroll={(event) => {
            if (!hasMore) return
            const list = event.currentTarget
            if (list.scrollHeight - list.scrollTop - list.clientHeight < 120) {
              setRowLimit((prev) => prev + MODEL_LIST_PAGE_SIZE)
            }
          }}
        >
          <LoadNotices state={state} failures={failures} onReload={onReload} t={t} />
          {visible.length === 0 && !loading && !failed && failures.length === 0 && (
            <div className={css.notice}>{state.groups.length === 0 ? t('status.empty') : t('picker.searchEmpty')}</div>
          )}
          {rendered.map((row) => {
            const favorited = isFavorite(favorites, row.provider, row.model)
            const modelFacts = facts(row.provider, row.model)
            return <ModelRow
              key={`${row.provider}/${row.model}`}
              name={row.entry.name}
              badge={row.entry.badge === undefined
                ? undefined
                : <Tag tone={row.entry.badge.tone} className={css.rowBadge}>{resolveText(row.entry.badge.text)}</Tag>}
              selected={live?.provider === row.provider && live.model === row.model}
              busy={busy}
              favorited={favorited}
              meta={metaLine({
                row,
                facts: modelFacts,
                providerName: activeTab === ALL_TAB ? row.providerName : undefined,
                thinks: row.entry.reasoning !== undefined,
                effortLabel: t('meta.effort'),
                imageLabel: t('meta.images'),
              })}
              starLabel={favorited
                ? t('picker.unfavorite', { model: row.entry.name })
                : t('picker.favorite', { model: row.entry.name })}
              onPick={() => { pick(row) }}
              onToggleFavorite={() => { onToggleFavorite(row.provider, row.model) }}
            />
          })}
          {hasMore && <button
            type="button"
            className={css.moreRows}
            onClick={() => { setRowLimit((prev) => prev + MODEL_LIST_PAGE_SIZE) }}
          >
            {t('picker.showMore')}
          </button>}
        </div>
        <div className={css.pickerFooter}>
          {staleCount > 0 && <button type="button" className={css.footerCleanup} onClick={onCleanupStale}>
            {t('picker.cleanupStale', { count: staleCount })}
          </button>}
          <span className={css.footerFavorites}>{t('picker.hintFavorites')}</span>
        </div>
      </div>
    </Modal>
  )
}

function metaLine(input: {
  readonly row: CatalogRow
  readonly facts: ModelFacts
  readonly providerName: string | undefined
  readonly thinks: boolean
  readonly effortLabel: string
  readonly imageLabel: string
}): string {
  return metaSegments({
    ...input.providerName === undefined ? {} : { providerName: input.providerName },
    facts: input.facts,
    thinks: input.thinks,
    effortLabel: input.effortLabel,
    imageLabel: input.imageLabel,
  }).join(' · ')
}
