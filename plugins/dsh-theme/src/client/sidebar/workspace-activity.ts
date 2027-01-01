export interface SnapshotSource<T> {
  getSnapshot(): T
  subscribe(listener: () => void): () => void
}

export interface WorkspaceListLike {
  readonly items: readonly {
    readonly workspaceId: string
    readonly sessionIds: readonly string[]
  }[]
}

export interface SessionListLike {
  readonly ids: readonly string[]
  readonly byId: Readonly<Record<string, { readonly running?: boolean } | undefined>>
  readonly projectionsBySession: Readonly<Record<string, {
    readonly values: { readonly subagentCatalog?: readonly { readonly id: string }[] }
  } | undefined>>
}

export type SessionStatusLike = ReadonlyMap<string, { readonly running?: boolean }>

export const ACTIVITY_ATTRIBUTE = 'data-sbp-running'
export const ACTIVITY_COUNT_ATTRIBUTE = 'data-sbp-running-count'
export const TOGGLE_BADGE_ATTRIBUTE = 'data-sbp-toggle-badge'
export const TOGGLE_COUNT_ATTRIBUTE = 'data-sbp-toggle-count'
const LIST_SELECTOR = '[data-sidebar-list-area]'
const TOGGLE_SELECTOR = 'button[data-sidebar-toggle]'
const ROW_KEY_PREFIX = 'workspace:'
const ROW_SELECTOR = `[data-row-key^="${ROW_KEY_PREFIX}"]`
const UNGROUPED_KEY = ''
const DESCRIPTION_ATTRIBUTE = 'data-sbp-activity-description'
let nextDescriptionId = 0
const descriptionIds = new WeakMap<Element, string>()

export function runningWorkspaceCounts(
  workspaces: WorkspaceListLike,
  sessions: SessionListLike,
  statuses: SessionStatusLike,
): Map<string, number> {
  const counts = new Map<string, number>()
  const accounted = new Set<string>()
  const running = (id: string): boolean =>
    (statuses.get(id)?.running ?? sessions.byId[id]?.running) === true
  const activeCount = (id: string): number => {
    let count = running(id) ? 1 : 0
    for (const child of sessions.projectionsBySession[id]?.values.subagentCatalog ?? []) {
      if (running(child.id)) count += 1
    }
    return count
  }

  for (const workspace of workspaces.items) {
    for (const id of workspace.sessionIds) accounted.add(id)
    const count = workspace.sessionIds.reduce((total, id) => total + activeCount(id), 0)
    if (count > 0) counts.set(workspace.workspaceId, count)
  }
  const ungrouped = sessions.ids.reduce((total, id) => accounted.has(id) ? total : total + activeCount(id), 0)
  if (ungrouped > 0) counts.set(UNGROUPED_KEY, ungrouped)
  return counts
}

export function runningWorkspaceKeys(
  workspaces: WorkspaceListLike,
  sessions: SessionListLike,
  statuses: SessionStatusLike,
): Set<string> {
  return new Set(runningWorkspaceCounts(workspaces, sessions, statuses).keys())
}

export function applyActivity(list: ParentNode, counts: ReadonlyMap<string, number>, description = '', countDescription = ''): void {
  for (const row of list.querySelectorAll(ROW_SELECTOR)) {
    const key = row.getAttribute('data-row-key')?.slice(ROW_KEY_PREFIX.length)
    const count = key !== undefined && row.getAttribute('aria-expanded') !== 'true' ? counts.get(key) ?? 0 : 0
    const active = count > 0
    row.toggleAttribute(ACTIVITY_ATTRIBUTE, active)
    if (active) row.setAttribute(ACTIVITY_COUNT_ATTRIBUTE, String(count))
    else row.removeAttribute(ACTIVITY_COUNT_ATTRIBUTE)
    let label = row.querySelector<HTMLElement>(`[${DESCRIPTION_ATTRIBUTE}]`)
    if (active && description) {
      if (label === null) {
        label = row.ownerDocument.createElement('span')
        label.setAttribute(DESCRIPTION_ATTRIBUTE, '')
        label.id = descriptionIds.get(row) ?? `dsh-sbp-activity-${++nextDescriptionId}`
        descriptionIds.set(row, label.id)
        label.className = 'dsh-sbp-visually-hidden'
        row.appendChild(label)
      }
      const text = count > 1 ? (countDescription ? countDescription.replace('{count}', String(count)) : `${description} (${count})`) : description
      if (label.textContent !== text) label.textContent = text
      const ids = (row.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean)
      if (!ids.includes(label.id)) row.setAttribute('aria-describedby', [...ids, label.id].join(' '))
    } else {
      const ownedId = label?.id ?? descriptionIds.get(row)
      if (ownedId !== undefined) {
        const ids = (row.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(id => id && id !== ownedId)
        if (ids.length) row.setAttribute('aria-describedby', ids.join(' '))
        else row.removeAttribute('aria-describedby')
        descriptionIds.delete(row)
      }
      label?.remove()
    }
  }
}

function applyToggleBadge(doc: Document, count: number): void {
  for (const toggle of doc.querySelectorAll<HTMLElement>(TOGGLE_SELECTOR)) {
    if (count > 0) {
      toggle.setAttribute(TOGGLE_BADGE_ATTRIBUTE, '')
      toggle.setAttribute(TOGGLE_COUNT_ATTRIBUTE, String(count))
    } else {
      toggle.removeAttribute(TOGGLE_BADGE_ATTRIBUTE)
      toggle.removeAttribute(TOGGLE_COUNT_ATTRIBUTE)
    }
  }
}

export interface ActivitySources {
  workspaces: SnapshotSource<WorkspaceListLike>
  sessions: SnapshotSource<SessionListLike>
  statuses: SnapshotSource<SessionStatusLike>
}

function containsElement(node: Node, selector: string): boolean {
  if (node.nodeType !== 1) return false
  const element = node as Element
  return element.matches(selector) || element.querySelector(selector) !== null
}

export function watchWorkspaceActivity(doc: Document, sources: ActivitySources, options: {
  enabled: SnapshotSource<boolean>
  description: SnapshotSource<string>
  countDescription?: SnapshotSource<string>
}): () => void {
  const view = doc.defaultView
  const Observer = view?.MutationObserver
  let list: Element | null = null
  let counts: ReadonlyMap<string, number> = new Map()
  let enabled = options.enabled.getSnapshot()
  let total = 0
  let frame: number | undefined
  const publishTotal = (): void => {
    const next = enabled ? [...counts.values()].reduce((sum, count) => sum + count, 0) : 0
    if (next !== total) total = next
    applyToggleBadge(doc, total)
  }
  const paint = (): void => {
    frame = undefined
    if (list !== null) {
      applyActivity(list, enabled ? counts : new Map(), options.description.getSnapshot(), options.countDescription?.getSnapshot() ?? '')
    }
  }
  const hasActivity = (): boolean => enabled && counts.size > 0
  const schedule = (): void => {
    if (list === null || frame !== undefined) return
    if (view?.requestAnimationFrame === undefined) paint()
    else frame = view.requestAnimationFrame(paint)
  }
  const recompute = (): void => {
    if (!enabled) {
      publishTotal()
      return
    }
    const next = runningWorkspaceCounts(
      sources.workspaces.getSnapshot(), sources.sessions.getSnapshot(), sources.statuses.getSnapshot(),
    )
    if (next.size === counts.size && [...next].every(([key, count]) => counts.get(key) === count)) {
      publishTotal()
      return
    }
    counts = next
    publishTotal()
    schedule()
  }

  const observer = Observer === undefined ? undefined : new Observer(records => {
    applyToggleBadge(doc, total)
    if (list === null) {
      if (records.some(record => [...record.addedNodes].some(node => containsElement(node, LIST_SELECTOR)))) {
        bindList()
      }
    } else if (!list.isConnected) {
      bindList()
    } else if (hasActivity() && records.some(record => list?.contains(record.target)
      && ((record.type === 'attributes' && (record.target as Element).matches(ROW_SELECTOR))
        || [...record.addedNodes].some(node => containsElement(node, ROW_SELECTOR))
        || [...record.removedNodes].some(node => containsElement(node, `[${DESCRIPTION_ATTRIBUTE}]`))))) {
      schedule()
    }
  })
  function bindList(): void {
    observer?.disconnect()
    if (list !== null) applyActivity(list, new Map())
    list = doc.querySelector(LIST_SELECTOR)
    if (list === null) {
      observer?.observe(doc.documentElement, { childList: true, subtree: true })
      return
    }
    observer?.observe(list, { childList: true, subtree: true, attributeFilter: ['aria-expanded'] })
    for (let parent = list.parentElement; parent !== null; parent = parent.parentElement) {
      observer?.observe(parent, { childList: true })
    }
    schedule()
  }

  const disposers = [sources.workspaces, sources.sessions, sources.statuses].map(source => source.subscribe(recompute))
  disposers.push(options.enabled.subscribe(() => {
    const next = options.enabled.getSnapshot()
    if (next === enabled) return
    enabled = next
    if (enabled) recompute()
    else publishTotal()
    schedule()
  }), options.description.subscribe(() => { if (hasActivity()) schedule() }))
  if (options.countDescription !== undefined) {
    disposers.push(options.countDescription.subscribe(() => { if (hasActivity()) schedule() }))
  }
  recompute()
  bindList()
  return () => {
    for (const dispose of disposers) dispose()
    observer?.disconnect()
    if (frame !== undefined) view?.cancelAnimationFrame?.(frame)
    if (list !== null) applyActivity(list, new Map())
    applyToggleBadge(doc, 0)
  }
}
