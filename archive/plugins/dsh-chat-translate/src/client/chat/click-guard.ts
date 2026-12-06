
interface MinimalPointerEvent {
  target: unknown;
  currentTarget: unknown;
}

interface MinimalWindow {
  getSelection?(): { isCollapsed?: boolean; toString?(): string } | null;
}

export function isCleanHotspotClick(event: MinimalPointerEvent, view: MinimalWindow | undefined): boolean {
  if (event.target !== event.currentTarget) return false;
  const selection = typeof view?.getSelection === 'function' ? view.getSelection() : null;
  if (selection !== null && selection !== undefined) {
    if (selection.isCollapsed === false && String(selection.toString?.() ?? '') !== '') return false;
  }
  return true;
}
