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
const LIST_SELECTOR = '[data-sidebar-list-area]'
const ROW_KEY_PREFIX = 'workspace:'
const ROW_SELECTOR = `[data-row-key^="${ROW_KEY_PREFIX}"]`
const UNGROUPED_KEY = ''
const DESCRIPTION_ATTRIBUTE = 'data-sbp-activity-description'
let nextDescriptionId = 0
const descriptionIds = new WeakMap<Element, string>()

export function runningWorkspaceKeys(
  workspaces: WorkspaceListLike,
  sessions: SessionListLike,
  statuses: SessionStatusLike,
): Set<string> {
  const keys = new Set<string>()
  const accounted = new Set<string>()
  const running = (id: string): boolean =>
    (statuses.get(id)?.running ?? sessions.byId[id]?.running) === true
  const active = (id: string): boolean => running(id)
    || sessions.projectionsBySession[id]?.values.subagentCatalog?.some(child => running(child.id)) === true

  for (const workspace of workspaces.items) {
    for (const id of workspace.sessionIds) accounted.add(id)
    if (workspace.sessionIds.some(active)) keys.add(workspace.workspaceId)
  }
  if (sessions.ids.some(id => !accounted.has(id) && active(id))) keys.add(UNGROUPED_KEY)
  return keys
}

export function applyActivity(list: ParentNode, keys: ReadonlySet<string>, description = ''): void {
  for (const row of list.querySelectorAll(ROW_SELECTOR)) {
    const key = row.getAttribute('data-row-key')?.slice(ROW_KEY_PREFIX.length)
    const active = key !== undefined && keys.has(key)
    row.toggleAttribute(ACTIVITY_ATTRIBUTE, active)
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
      if (label.textContent !== description) label.textContent = description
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
  onActiveChange?(active: boolean): void
}): () => void {
  const view = doc.defaultView
  const Observer = view?.MutationObserver
  let list: Element | null = null
  let keys: ReadonlySet<string> = new Set()
  let active = false
  let enabled = options.enabled.getSnapshot()
  let frame: number | undefined
  const paint = (): void => {
    frame = undefined
    if (list !== null) applyActivity(list, enabled ? keys : new Set(), options.description.getSnapshot())
  }
  const syncActive = (): void => {
    const next = enabled && keys.size > 0
    if (active === next) return
    active = next
    options.onActiveChange?.(active)
  }
  const schedule = (): void => {
    if (list === null || frame !== undefined) return
    if (view?.requestAnimationFrame === undefined) paint()
    else frame = view.requestAnimationFrame(paint)
  }
  const recompute = (): void => {
    if (!enabled) return
    const next = runningWorkspaceKeys(
      sources.workspaces.getSnapshot(), sources.sessions.getSnapshot(), sources.statuses.getSnapshot(),
    )
    if (next.size === keys.size && [...next].every(key => keys.has(key))) return
    keys = next
    syncActive()
    schedule()
  }

  const observer = Observer === undefined ? undefined : new Observer(records => {
    if (list === null) {
      if (records.some(record => [...record.addedNodes].some(node => containsElement(node, LIST_SELECTOR)))) {
        bindList()
      }
    } else if (!list.isConnected) {
      bindList()
    } else if (active && records.some(record => list?.contains(record.target)
      && ([...record.addedNodes].some(node => containsElement(node, ROW_SELECTOR))
        || [...record.removedNodes].some(node => containsElement(node, `[${DESCRIPTION_ATTRIBUTE}]`))))) {
      schedule()
    }
  })
  function bindList(): void {
    observer?.disconnect()
    if (list !== null) applyActivity(list, new Set())
    list = doc.querySelector(LIST_SELECTOR)
    if (list === null) {
      observer?.observe(doc.documentElement, { childList: true, subtree: true })
      return
    }
    observer?.observe(list, { childList: true, subtree: true })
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
    syncActive()
    schedule()
  }), options.description.subscribe(() => { if (active) schedule() }))
  recompute()
  bindList()
  return () => {
    for (const dispose of disposers) dispose()
    observer?.disconnect()
    if (frame !== undefined) view?.cancelAnimationFrame?.(frame)
    if (list !== null) applyActivity(list, new Set())
  }
}
