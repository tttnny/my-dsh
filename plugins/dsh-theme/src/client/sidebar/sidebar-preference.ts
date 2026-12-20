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
  const win = view;

  const collapsedAttribute = 'data-sidebar-collapsed';
  const previewAttribute = 'data-sbp-preview';
  let frame: HTMLElement | null = null;
  let resizeObserver: ResizeObserver | undefined;
  let restoreCollapse = saved === 'true';
  const isWide = () => frame !== null && frame.getBoundingClientRect().width >= AUTO_COLLAPSE_WIDTH;

  function save(collapsed: boolean): void {
    const value = String(collapsed);
    if (saved === value) return;
    saved = value;
    try { storage?.setItem(key, value); } catch {}
  }

  function check(): void {
    if (frame === null) {
      connect();
      return;
    }
    if (!isWide() || frame.hasAttribute(previewAttribute) || !frame.querySelector('[data-sidebar-toggle]')) return;
    if (restoreCollapse) {
      restoreCollapse = false;
      if (!frame.hasAttribute(collapsedAttribute)) toggleSidebar();
      return;
    }
    save(frame.hasAttribute(collapsedAttribute));
  }

  const observer = new win.MutationObserver(check);

  function connect(): void {
    const candidate = doc.querySelector<HTMLElement>('[data-shell-overlay]')?.parentElement;
    if (!candidate?.querySelector('[data-sidebar-toggle]')) return;
    frame = candidate;
    observer.disconnect();
    observer.observe(frame, { attributes: true, attributeFilter: [collapsedAttribute, previewAttribute] });
    if (typeof win.ResizeObserver === 'function') {
      resizeObserver = new win.ResizeObserver(check);
      resizeObserver.observe(frame);
    }
    win.addEventListener('resize', check);
    if (restoreCollapse && isWide()) {
      restoreCollapse = false;
      if (!frame.hasAttribute(collapsedAttribute)) toggleSidebar();
    }
  }

  observer.observe(doc, { childList: true, subtree: true });
  connect();
  return {
    dispose: () => {
      observer.disconnect();
      resizeObserver?.disconnect();
      resizeObserver = undefined;
      win.removeEventListener('resize', check);
    },
    pin: () => { if (isWide()) save(false); },
  };
}
