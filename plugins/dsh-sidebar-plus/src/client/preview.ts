import type { PinHint } from './pin-hint.tsx';

const TOGGLE = 'button[data-sidebar-toggle]';
const OPENER = `${TOGGLE}, button[data-sidebar-opener]`;
const COLLAPSED = 'data-sidebar-collapsed';
const DRAWER = 'data-sidebar-drawer';
const CLOSED_FRAME = `[${COLLAPSED}]`;
const PREVIEW = 'data-sbp-preview';
const COLUMN = 'data-sbp-column';
const HOVER_OPENER = 'data-sbp-hover-opener';
const POPUP = '[role="menu"], [role="listbox"], [role="dialog"], [data-shortcut-modal]';
const OPEN_DELAY = 80;
const CLOSE_DELAY = 220;
const TRACK_WIDTH = /^\d+(?:\.\d+)?px(?= )/;
const CENTER_MIN_WIDTH = 400;
const DEFAULT_SIDEBAR_WIDTH = 280;
const MAX_SIDEBAR_WIDTH = 420;
export const AUTO_COLLAPSE_WIDTH = 1024;

type Preview = {
  frame: HTMLElement;
  column: HTMLElement;
  guard: HTMLElement;
  opener: HTMLElement;
  clickGuard: DOMRect | null;
  mode: 'rail' | 'drawer';
  phase: 'opening' | 'visible' | 'closing';
};

export function watchSidebarPreview(doc: Document, toggleSidebar: () => void, label: {
  getSnapshot(): string;
  subscribe(listener: () => void): () => void;
}, hint: PinHint, onPin?: () => void): () => void {
  if (doc.defaultView === null) return () => {};
  const view = doc.defaultView;

  let openTimer: number | undefined;
  let hoverOpener: HTMLElement | undefined;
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
    removePin();
    if (closingPreview === undefined) return;
    const { frame, column, guard, opener, mode } = closingPreview;
    preview = undefined;
    if (mode === 'drawer' && frame.hasAttribute(COLLAPSED)) column.inert = true;
    frame.removeAttribute(PREVIEW);
    frame.style.removeProperty('--sbp-preview-tracks');
    column.removeAttribute(COLUMN);
    column.style.removeProperty('--sbp-preview-width');
    guard.remove();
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
    const bounds = column.getBoundingClientRect();
    preview.guard.style.left = `${bounds.left}px`;
    preview.guard.style.top = `${bounds.top}px`;
    preview.guard.style.width = `${bounds.width}px`;
    preview.guard.style.height = `${bounds.height}px`;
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
    removePin();
    const button = doc.createElement('button');
    pin = button;
    button.type = 'button';
    button.className = nativeToggle.className;
    button.dataset.sbpPin = '';
    button.append(doc.createElement('span'));
    updateLabel();
    button.addEventListener('pointerenter', event => {
      if (event.pointerType !== 'touch' && view.matchMedia('(any-hover: hover)').matches) {
        hint.show(button, label.getSnapshot());
      }
    });
    button.addEventListener('pointerleave', () => {
      if (!button.matches(':focus-visible')) hint.hide();
    });
    button.addEventListener('focus', () => {
      if (button.matches(':focus-visible')) hint.show(button, label.getSnapshot());
    });
    button.addEventListener('blur', () => {
      if (!button.matches(':hover')) hint.hide();
    });
    button.addEventListener('click', () => {
      const hadFocus = doc.activeElement === button;
      clear();
      if (mode === 'drawer') toggleSidebar();
      else {
        onPin?.();
        if (hadFocus) nativeToggle.focus({ preventScroll: true });
      }
    });
    nativeToggle.after(button);
  }

  function removePin(): void {
    hint.hide();
    pin?.remove();
    pin = undefined;
  }

  function updateLabel(): void {
    if (pin === undefined) return;
    const text = label.getSnapshot();
    pin.setAttribute('aria-label', text);
    hint.setText(text);
  }

  function previewGeometry(trigger: HTMLElement) {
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
    return { frame, column, toggleParent, tracks, mode, frameWidth } as const;
  }

  function open(trigger: HTMLElement): void {
    cancelOpen();
    if (!trigger.isConnected || !trigger.matches(':hover')) return;
    const geometry = previewGeometry(trigger);
    if (geometry === undefined) return;
    const { frame, column, toggleParent, tracks, mode, frameWidth } = geometry;
    const guard = doc.createElement('div');
    guard.dataset.sbpDragGuard = '';
    const bounds = column.getBoundingClientRect();
    const width = Number.parseFloat(tracks.match(TRACK_WIDTH)?.[0] ?? '') || bounds.width;
    guard.style.left = `${bounds.left}px`;
    guard.style.top = `${bounds.top}px`;
    guard.style.width = `${width}px`;
    guard.style.height = `${bounds.height}px`;
    guard.style.pointerEvents = 'none';
    doc.body.append(guard);
    preview = { frame, column, guard, opener: trigger, clickGuard: trigger.getBoundingClientRect(), mode, phase: 'opening' };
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

  function isOverOpener(event: MouseEvent, rect: DOMRect): boolean {
    return event.clientX >= rect.left && event.clientX < rect.right && event.clientY >= rect.top && event.clientY < rect.bottom;
  }

  function trackPointer(event: PointerEvent): void {
    if (event.pointerType !== 'mouse') return;
    const target = event.target instanceof view.Element ? event.target : null;
    if (preview === undefined) {
      const trigger = target?.closest<HTMLElement>(OPENER) ?? undefined;
      if (trigger !== hoverOpener) {
        cancelOpen();
        hoverOpener = trigger;
        if (trigger != null && event.buttons === 0 && view.matchMedia('(any-hover: hover)').matches && previewGeometry(trigger)) {
          trigger.setAttribute(HOVER_OPENER, '');
          openTimer = view.setTimeout(() => open(trigger), OPEN_DELAY);
        }
      }
      return;
    }
    if (preview.clickGuard && !isOverOpener(event, preview.clickGuard)) preview.clickGuard = null;
    if (preview.column.contains(target) || target?.closest(POPUP) != null) {
      view.clearTimeout(closeTimer);
      closeTimer = undefined;
    } else {
      closeTimer ??= view.setTimeout(close, CLOSE_DELAY);
    }
  }

  function guardOpenerClick(event: MouseEvent): void {
    const rect = preview?.clickGuard;
    const target = event.target instanceof view.Element ? event.target : null;
    if (!rect || !preview?.column.contains(target) || event.detail === 0 ||
      target?.closest('[data-sbp-pin]') != null || !isOverOpener(event, rect)) return;
    event.preventDefault();
    event.stopPropagation();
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
    hoverOpener?.removeAttribute(HOVER_OPENER);
    hoverOpener = undefined;
  }

  function cancelPreview(): void {
    cancelOpen();
    close();
  }

  const stopLabel = label.subscribe(updateLabel);
  doc.addEventListener('pointerover', trackPointer);
  doc.addEventListener('pointermove', trackPointer);
  doc.addEventListener('pointerdown', cancelOpen, true);
  doc.addEventListener('click', guardOpenerClick, true);
  doc.addEventListener('pointerout', leaveWindow);
  doc.addEventListener('keydown', onKey);
  view.addEventListener('blur', cancelPreview);
  view.addEventListener('resize', cancelPreview);
  return () => {
    doc.removeEventListener('pointerover', trackPointer);
    doc.removeEventListener('pointermove', trackPointer);
    doc.removeEventListener('pointerdown', cancelOpen, true);
    doc.removeEventListener('click', guardOpenerClick, true);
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
