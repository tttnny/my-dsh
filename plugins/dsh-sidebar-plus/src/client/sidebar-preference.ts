import { AUTO_COLLAPSE_WIDTH } from './preview.ts';

export function persistSidebar(doc: Document, key: string, toggleSidebar: () => void) {
  const view = doc.defaultView;
  let storage: Storage | undefined;
  let saved: string | null = null;
  try {
    storage = view?.localStorage;
    saved = storage?.getItem(key) ?? null;
  } catch {
    storage = undefined;
  }
  if (view === null || storage === undefined) return { dispose() {}, pin() {} };

  const collapsedAttribute = 'data-sidebar-collapsed';
  let frame: HTMLElement | null = null;
  let restoreCollapse = saved === 'true';
  const isWide = () => frame !== null && frame.getBoundingClientRect().width >= AUTO_COLLAPSE_WIDTH;
  function save(collapsed: boolean): void {
    const value = String(collapsed);
    if (saved === value) return;
    saved = value;
    try {
      storage?.setItem(key, value);
    } catch {}
  }

  const observer = new view.MutationObserver(() => {
    if (frame === null) {
      connect();
      return;
    }
    if (!isWide() || frame.hasAttribute('data-sbp-preview') || !frame.querySelector('[data-sidebar-toggle]')) return;
    const collapsed = frame.hasAttribute(collapsedAttribute);
    if (restoreCollapse) {
      restoreCollapse = false;
      if (!collapsed) toggleSidebar();
    } else {
      save(collapsed);
    }
  });

  function connect(): void {
    const candidate = doc.querySelector<HTMLElement>('[data-shell-overlay]')?.parentElement;
    if (!candidate?.querySelector('[data-sidebar-toggle]')) return;
    frame = candidate;
    observer.disconnect();
    observer.observe(frame, { attributes: true, attributeFilter: [collapsedAttribute] });
    if (restoreCollapse && isWide()) {
      restoreCollapse = false;
      if (!frame.hasAttribute(collapsedAttribute)) toggleSidebar();
    }
  }

  observer.observe(doc, { childList: true, subtree: true });
  connect();
  return {
    dispose: () => observer.disconnect(),
    pin: () => { if (isWide()) save(false); },
  };
}
