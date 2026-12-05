const TOGGLE = 'button[data-sidebar-toggle]';
const OPENER = `${TOGGLE}, button[data-sidebar-opener]`;
const COLLAPSED = 'data-sidebar-collapsed';
const DRAWER = 'data-sidebar-drawer';
const CLOSED_FRAME = `[${COLLAPSED}]`;
const PREVIEW = 'data-sbp-preview';
const COLUMN = 'data-sbp-column';
const POPUP = '[role="menu"], [role="listbox"], [role="dialog"], [data-shortcut-modal]';
const OPEN_DELAY = 180;
const CLOSE_DELAY = 220;
const TRACK_WIDTH = /^\d+(?:\.\d+)?px(?= )/;
const CENTER_MIN_WIDTH = 400;
const DEFAULT_SIDEBAR_WIDTH = 280;
const MAX_SIDEBAR_WIDTH = 420;
const AUTO_COLLAPSE_WIDTH = 1024;

type Preview = {
  frame: HTMLElement;
  column: HTMLElement;
  opener: HTMLElement;
  mode: 'rail' | 'drawer';
  phase: 'opening' | 'visible' | 'closing';
};

export function watchSidebarPreview(doc: Document, toggleSidebar: () => void, label: {
  getSnapshot(): string;
  subscribe(listener: () => void): () => void;
}): () => void {
  if (doc.defaultView === null) return () => {};
  const view = doc.defaultView;

  let openTimer: number | undefined;
  let closeTimer: number | undefined;
  let preview: Preview | undefined;
  let pin: HTMLButtonElement | undefined;
  const observer = new view.MutationObserver(sync);
  let frameSize: ResizeObserver | undefined;

  function clear(): void {
    const closingPreview = preview;
    const returnFocus = closingPreview?.mode === 'drawer' && closingPreview.frame.hasAttribute(COLLAPSED) &&
      closingPreview.column.contains(doc.activeElement);
    observer.disconnect();
    frameSize?.disconnect();
    frameSize = undefined;
    view.clearTimeout(closeTimer);
    closeTimer = undefined;
    pin?.remove();
    pin = undefined;
    if (closingPreview === undefined) return;
    const { frame, column, opener, mode } = closingPreview;
    preview = undefined;
    if (mode === 'drawer' && frame.hasAttribute(COLLAPSED)) column.inert = true;
    frame.removeAttribute(PREVIEW);
    frame.style.removeProperty('--sbp-preview-tracks');
    column.removeAttribute(COLUMN);
    column.style.removeProperty('--sbp-preview-width');
    if (returnFocus && opener.isConnected) opener.focus({ preventScroll: true });
  }

  function close(): void {
    if (preview === undefined || preview.phase === 'closing') return;
    if (preview.mode === 'drawer' || preview.frame.hasAttribute(COLLAPSED)) {
      clear();
      return;
    }
    preview.phase = 'closing';
    toggleSidebar();
  }

  function sync(): void {
    if (preview === undefined) return;
    const { frame, column, mode } = preview;
    if (!frame.isConnected || !column.isConnected || frame.hasAttribute(DRAWER) !== (mode === 'drawer')) {
      clear();
      return;
    }
    const collapsed = frame.hasAttribute(COLLAPSED);
    if (mode === 'drawer' && !collapsed) { clear(); return; }
    if (mode === 'rail' && collapsed) {
      if (preview.phase !== 'opening') clear();
      return;
    }
    if (preview.phase === 'closing') return;
    preview.phase = 'visible';
    const nativeToggle = column.querySelector<HTMLButtonElement>(TOGGLE);
    if (nativeToggle === null) {
      close();
      return;
    }
    if (mode === 'rail') {
      const width = frame.style.gridTemplateColumns.match(TRACK_WIDTH)?.[0];
      if (width === undefined) { close(); return; }
      if (column.style.getPropertyValue('--sbp-preview-width') !== width) {
        column.style.setProperty('--sbp-preview-width', width);
      }
    }
    if (nativeToggle.nextElementSibling === pin) return;
    pin?.remove();
    pin = doc.createElement('button');
    pin.type = 'button';
    pin.className = nativeToggle.className;
    pin.dataset.sbpPin = '';
    pin.append(doc.createElement('span'));
    updateLabel();
    pin.addEventListener('click', () => {
      const hadFocus = doc.activeElement === pin;
      clear();
      if (mode === 'drawer') toggleSidebar();
      else if (hadFocus) nativeToggle.focus({ preventScroll: true });
    });
    nativeToggle.after(pin);
  }

  function updateLabel(): void {
    if (pin === undefined) return;
    const text = label.getSnapshot();
    pin.setAttribute('aria-label', text);
    pin.title = text;
  }

  function open(trigger: HTMLElement): void {
    openTimer = undefined;
    if (!trigger.isConnected || !trigger.matches(':hover')) return;
    const frame = trigger.closest<HTMLElement>(CLOSED_FRAME);
    if (frame === null || frame.querySelector(':scope > [data-shell-overlay]') === null) return;
    const toggleParent = frame.querySelector(TOGGLE)?.parentElement;
    if (toggleParent == null) return;
    const column = Array.from(frame.children).find(child => child.contains(toggleParent));
    const tracks = frame.style.gridTemplateColumns;
    const mode = frame.hasAttribute(DRAWER) ? 'drawer' : 'rail';
    if (!(column instanceof view.HTMLElement) || (mode === 'rail' && !tracks.match(TRACK_WIDTH))) return;
    const frameWidth = frame.getBoundingClientRect().width;
    if (mode === 'rail' && !frame.hasAttribute('data-rightbar-collapsed')) {
      const rightWidth = Number.parseFloat(view.getComputedStyle(frame).gridTemplateColumns.split(' ')[2] ?? '');
      const leftWidth = frameWidth < AUTO_COLLAPSE_WIDTH ? MAX_SIDEBAR_WIDTH : DEFAULT_SIDEBAR_WIDTH;
      if (!Number.isFinite(rightWidth) || frameWidth < leftWidth + CENTER_MIN_WIDTH + rightWidth) return;
    }
    preview = { frame, column, opener: trigger, mode, phase: 'opening' };
    if (mode === 'rail') frame.style.setProperty('--sbp-preview-tracks', tracks);
    frame.setAttribute(PREVIEW, mode);
    column.setAttribute(COLUMN, '');
    observer.observe(frame, { attributes: true, attributeFilter: [COLLAPSED, DRAWER, 'style'], childList: true });
    observer.observe(toggleParent, { childList: true });
    frameSize = new view.ResizeObserver(() => {
      if (frame.getBoundingClientRect().width !== frameWidth) close();
    });
    frameSize.observe(frame);
    if (mode === 'drawer') {
      column.inert = false;
      sync();
    } else toggleSidebar();
  }

  function trackPointer(event: PointerEvent): void {
    if (event.pointerType !== 'mouse') return;
    const target = event.target instanceof view.Element ? event.target : null;
    if (preview === undefined) {
      const trigger = target?.closest<HTMLElement>(OPENER);
      if (trigger?.closest(CLOSED_FRAME) != null && event.buttons === 0) {
        openTimer ??= view.setTimeout(() => open(trigger), OPEN_DELAY);
      } else {
        cancelOpen();
      }
      return;
    }
    if (preview.column.contains(target) || target?.closest(POPUP) != null) {
      view.clearTimeout(closeTimer);
      closeTimer = undefined;
    } else {
      closeTimer ??= view.setTimeout(close, CLOSE_DELAY);
    }
  }

  function leaveWindow(event: PointerEvent): void {
    if (event.pointerType !== 'mouse' || event.relatedTarget !== null) return;
    cancelOpen();
    if (preview !== undefined) closeTimer ??= view.setTimeout(close, CLOSE_DELAY);
  }

  function onKey(event: KeyboardEvent): void {
    if (preview === undefined || event.key !== 'Escape') return;
    const popup = doc.activeElement?.closest(POPUP);
    if ((popup == null || popup.matches('[data-shortcut-modal="sidebar"]')) && !doc.querySelector('[aria-modal="true"]')) close();
  }

  function cancelOpen(): void {
    view.clearTimeout(openTimer);
    openTimer = undefined;
  }

  function cancelPreview(): void {
    cancelOpen();
    close();
  }

  const stopLabel = label.subscribe(updateLabel);
  doc.addEventListener('pointerover', trackPointer);
  doc.addEventListener('pointermove', trackPointer);
  doc.addEventListener('pointerdown', cancelOpen, true);
  doc.addEventListener('pointerout', leaveWindow);
  doc.addEventListener('keydown', onKey);
  view.addEventListener('blur', cancelPreview);
  view.addEventListener('resize', cancelPreview);
  return () => {
    doc.removeEventListener('pointerover', trackPointer);
    doc.removeEventListener('pointermove', trackPointer);
    doc.removeEventListener('pointerdown', cancelOpen, true);
    doc.removeEventListener('pointerout', leaveWindow);
    doc.removeEventListener('keydown', onKey);
    view.removeEventListener('blur', cancelPreview);
    view.removeEventListener('resize', cancelPreview);
    cancelOpen();
    stopLabel();
    if (preview?.mode === 'rail' && preview.frame.isConnected && preview.phase !== 'closing' &&
      (preview.phase === 'opening' || !preview.frame.hasAttribute(COLLAPSED))) toggleSidebar();
    clear();
  };
}
