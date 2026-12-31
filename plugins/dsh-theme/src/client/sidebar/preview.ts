import type { PinHint } from './pin-hint.tsx';

const OPEN_DELAY_MS = 80;
const CLOSE_DELAY_MS = 220;

const TOGGLE = 'button[data-sidebar-toggle]';
const OPENER = `${TOGGLE}, button[data-sidebar-opener]`;
const COLLAPSED = 'data-sidebar-collapsed';
const DRAWER = 'data-sidebar-drawer';
const CLOSED_FRAME = `[${COLLAPSED}]`;
const PREVIEW = 'data-sbp-preview';
const COLUMN = 'data-sbp-column';
const HOVER_OPENER = 'data-sbp-hover-opener';
const POPUP = '[role="menu"], [role="listbox"], [role="dialog"], [data-shortcut-modal]';
const DEFAULT_SIDEBAR_WIDTH = 280;
export const AUTO_COLLAPSE_WIDTH = 1024;

type Preview = {
  frame: HTMLElement;
  column: HTMLElement;
  guard: HTMLElement;
  opener: HTMLElement;
  clickGuard: DOMRect | null;
  openerRect: DOMRect;
  mode: 'rail' | 'drawer';
};

export function watchSidebarPreview(doc: Document, toggleSidebar: () => void, label: {
  getSnapshot(): string;
  subscribe(listener: () => void): () => void;
}, hint: PinHint, onPin?: () => void, onPreviewWidth?: (width: number | null) => void, railAvailable?: () => boolean): () => void {
  if (doc.defaultView === null) return () => {};
  const view = doc.defaultView;

  let openTimer: number | undefined;
  let hoverOpener: HTMLElement | undefined;
  let closeTimer: number | undefined;
  let preview: Preview | undefined;
  let pin: HTMLButtonElement | undefined;
  let dismissedOpener: HTMLElement | undefined;
  let dismissedRect: DOMRect | undefined;
  let pointer: { x: number; y: number } | undefined;
  const observer = new view.MutationObserver(sync);
  let frameSize: ResizeObserver | undefined;

  function clear(): void {
    const closingPreview = preview;
    const returnFocus = closingPreview !== undefined && closingPreview.frame.hasAttribute(COLLAPSED) &&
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
    if (mode === 'rail') onPreviewWidth?.(null);
    if (mode === 'drawer' && frame.hasAttribute(COLLAPSED)) column.inert = true;
    frame.removeAttribute(PREVIEW);
    column.removeAttribute(COLUMN);
    column.style.removeProperty('--sbp-preview-width');
    guard.remove();
    if (returnFocus && opener.isConnected) opener.focus({ preventScroll: true });
  }

  function close(): void {
    if (preview === undefined) return;
    clear();
  }

  function sync(): void {
    if (preview === undefined) return;
    const { frame, column, mode } = preview;
    if (!frame.isConnected || !column.isConnected || frame.hasAttribute(DRAWER) !== (mode === 'drawer') ||
        (mode === 'rail' && railAvailable?.() !== true)) {
      clear();
      return;
    }
    if (!frame.hasAttribute(COLLAPSED)) {
      clear();
      return;
    }
    const bounds = column.getBoundingClientRect();
    preview.guard.style.left = `${Math.max(0, bounds.left)}px`;
    preview.guard.style.top = `${bounds.top}px`;
    preview.guard.style.width = `${bounds.width}px`;
    preview.guard.style.height = `${bounds.height}px`;
    const nativeToggle = column.querySelector<HTMLButtonElement>(TOGGLE);
    if (nativeToggle === null) {
      close();
      return;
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
      toggleSidebar();
      if (mode === 'rail') {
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






  function dismissHostTooltip(trigger: HTMLElement): void {
    const init: PointerEventInit = { bubbles: true, pointerType: 'mouse', relatedTarget: doc.body };
    const pointerEvent = typeof view.PointerEvent === 'function';
    const event = pointerEvent
      ? new view.PointerEvent('pointerout', init)
      : new view.MouseEvent('pointerout', init);
    if (!pointerEvent) Object.assign(event, { pointerType: 'mouse' });
    trigger.dispatchEvent(event);
  }

  function previewGeometry(trigger: HTMLElement) {
    const frame = trigger.closest<HTMLElement>(CLOSED_FRAME);
    if (frame === null || frame.querySelector(':scope > [data-shell-overlay]') === null) return;
    const toggleParent = frame.querySelector(TOGGLE)?.parentElement;
    if (toggleParent == null) return;
    const column = Array.from(frame.children).find(child => child.contains(toggleParent));
    const mode = frame.hasAttribute(DRAWER) ? 'drawer' : 'rail';
    if (!(column instanceof view.HTMLElement) || (mode === 'rail' && railAvailable?.() !== true)) return;
    const frameWidth = frame.getBoundingClientRect().width;
    const width = Math.min(DEFAULT_SIDEBAR_WIDTH, Math.max(0, frameWidth - 48));
    return { frame, column, mode, frameWidth, width } as const;
  }

  function open(trigger: HTMLElement, keyboard = false): boolean {
    cancelOpen();
    dismissedOpener = undefined;
    dismissedRect = undefined;
    const focused = keyboard && doc.activeElement === trigger;
    if (!trigger.isConnected || (!focused && !trigger.matches(':hover'))) return false;
    const geometry = previewGeometry(trigger);
    if (geometry === undefined) return false;
    const { frame, column, mode, frameWidth, width } = geometry;
    const guard = doc.createElement('div');
    guard.dataset.sbpDragGuard = '';
    const bounds = column.getBoundingClientRect();
    guard.style.left = `${Math.max(0, bounds.left)}px`;
    guard.style.top = `${bounds.top}px`;
    guard.style.width = `${width}px`;
    guard.style.height = `${bounds.height}px`;
    guard.style.pointerEvents = 'none';
    doc.body.append(guard);
    const openerRect = trigger.getBoundingClientRect();
    preview = { frame, column, guard, opener: trigger, clickGuard: openerRect, openerRect, mode };
    dismissHostTooltip(trigger);
    if (mode === 'rail') {
      column.style.setProperty('--sbp-preview-width', `${width}px`);
      onPreviewWidth?.(width);
    }
    frame.setAttribute(PREVIEW, mode);
    column.setAttribute(COLUMN, '');
    observer.observe(frame, { attributes: true, attributeFilter: [COLLAPSED, DRAWER], childList: true });
    observer.observe(column, { childList: true, subtree: true });
    frameSize = new view.ResizeObserver(() => {
      if (frame.getBoundingClientRect().width !== frameWidth) close();
    });
    frameSize.observe(frame);
    if (mode === 'drawer') column.inert = false;
    sync();
    if (preview !== undefined && focused) {
      const target = pin ?? column.querySelector<HTMLElement>('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
      if (target != null) target.focus({ preventScroll: true });
      else {
        column.tabIndex = -1;
        column.focus({ preventScroll: true });
      }
    }
    return preview !== undefined;
  }

  function isPointOver(x: number, y: number, rect: DOMRect): boolean {
    return x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom;
  }

  function isOverOpener(event: MouseEvent, rect: DOMRect): boolean {
    return isPointOver(event.clientX, event.clientY, rect);
  }

  function trackPointer(event: PointerEvent): void {
    if (event.pointerType !== 'mouse') return;
    pointer = { x: event.clientX, y: event.clientY };
    const target = event.target instanceof view.Element ? event.target : null;
    if (preview === undefined) {
      const trigger = target?.closest<HTMLElement>(OPENER) ?? undefined;
      if (dismissedOpener !== undefined && dismissedRect !== undefined && pointer !== undefined
          && isPointOver(pointer.x, pointer.y, dismissedRect)) {
        if (trigger !== hoverOpener) {
          cancelOpen();
          hoverOpener = trigger;
        }
        return;
      }
      dismissedOpener = undefined;
      dismissedRect = undefined;
      if (trigger !== hoverOpener) {
        cancelOpen();
        hoverOpener = trigger;
        if (trigger != null && event.buttons === 0
            && view.matchMedia('(any-hover: hover)').matches && previewGeometry(trigger)) {
          trigger.setAttribute(HOVER_OPENER, '');
          openTimer = view.setTimeout(() => { open(trigger); }, OPEN_DELAY_MS);
        }
      }
      return;
    }
    if (preview.clickGuard && !isOverOpener(event, preview.clickGuard)) preview.clickGuard = null;
    if (preview.column.contains(target) || target?.closest(POPUP) != null) {
      view.clearTimeout(closeTimer);
      closeTimer = undefined;
    } else {
      closeTimer ??= view.setTimeout(close, CLOSE_DELAY_MS);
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
    pointer = undefined;
    dismissedOpener = undefined;
    dismissedRect = undefined;
    cancelOpen();
    if (preview !== undefined) closeTimer ??= view.setTimeout(close, CLOSE_DELAY_MS);
  }

  function onKey(event: KeyboardEvent): void {
    if (event.key === 'ArrowDown' && event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey
        && event.isComposing !== true && !event.defaultPrevented && preview === undefined) {
      const active = doc.activeElement;
      const trigger = active instanceof view.Element ? active.closest<HTMLElement>(OPENER) : null;
      if (trigger == null || active !== trigger || !trigger.isConnected) return;
      if (open(trigger, true)) {
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    }
    if (preview === undefined || event.key !== 'Escape') return;
    const popup = doc.activeElement?.closest(POPUP);
    if ((popup == null || popup.matches('[data-shortcut-modal="sidebar"]')) && !doc.querySelector('[aria-modal="true"]')) {
      if (pointer !== undefined && isPointOver(pointer.x, pointer.y, preview.openerRect)) {
        dismissedOpener = preview.opener;
        dismissedRect = preview.openerRect;
      }
      close();
    }
  }

  function cancelOpen(): void {
    view.clearTimeout(openTimer);
    openTimer = undefined;
    hoverOpener?.removeAttribute(HOVER_OPENER);
    hoverOpener = undefined;
  }

  function cancelPreview(): void {
    pointer = undefined;
    dismissedOpener = undefined;
    dismissedRect = undefined;
    cancelOpen();
    close();
  }

  function onPointerDown(): void {
    dismissedOpener = undefined;
    dismissedRect = undefined;
    cancelOpen();
  }

  const stopLabel = label.subscribe(updateLabel);
  doc.addEventListener('pointerover', trackPointer);
  doc.addEventListener('pointermove', trackPointer);
  doc.addEventListener('pointerdown', onPointerDown, true);
  doc.addEventListener('click', guardOpenerClick, true);
  doc.addEventListener('pointerout', leaveWindow);
  doc.addEventListener('keydown', onKey);
  view.addEventListener('blur', cancelPreview);
  view.addEventListener('resize', cancelPreview);
  return () => {
    doc.removeEventListener('pointerover', trackPointer);
    doc.removeEventListener('pointermove', trackPointer);
    doc.removeEventListener('pointerdown', onPointerDown, true);
    doc.removeEventListener('click', guardOpenerClick, true);
    doc.removeEventListener('pointerout', leaveWindow);
    doc.removeEventListener('keydown', onKey);
    view.removeEventListener('blur', cancelPreview);
    view.removeEventListener('resize', cancelPreview);
    cancelOpen();
    stopLabel();
    clear();
  };
}
