import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { IconChevronRightOutlineRegular, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives';
import type { ModelSelectInjected } from '@deepseek-ai/dsh-client-ui-model-selection/client';
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots';
import { EFFORT_PANE } from './EffortPane.tsx';
import { QUICK_MODELS_PANE } from './QuickModels.tsx';
import type { PickerStore } from './picker-state.ts';
import { liveReasoning } from './selection.ts';
import css from './ModelOptions.module.css';

const cellLabel = ':scope > span[class*="cellLabel"]';
const cellValue = ':scope > span[class*="cellValue"]';
const cellChevron = ':scope > svg[class*="cellChevron"]';

function hostCell(surface: HTMLElement, index: number): HTMLButtonElement | null {
  const button = surface.querySelectorAll<HTMLButtonElement>(':scope > button[role="menuitem"]')[index];
  if (!button?.querySelector(cellLabel) || !button.querySelector(cellValue) || !button.querySelector(cellChevron)) return null;
  return button;
}

export type ModelMenuBridgeProps = PropsRuntime<'conversation.input.model.options'>
  & PropsLocale<'modelSubmenu'>
  & Pick<ModelSelectInjected, 'available' | 'directory'>
  & {
    readonly sessionId: string;
    readonly picker: PickerStore;
  }

export function ModelMenuBridge({
  sessionId, picker, locked, dismiss, openPane, available, directory, t,
}: ModelMenuBridgeProps) {
  const markerRef = useRef<HTMLSpanElement | null>(null);
  const [surface, setSurface] = useState<HTMLElement | null>(null);
  const [modelRow, setModelRow] = useState<HTMLButtonElement | null>(null);
  const [browseMount, setBrowseMount] = useState<HTMLElement | null>(null);

  const state = useSyncExternalStore(
    (listener) => directory.subscribe(listener),
    () => directory.getSnapshot(),
  );
  const busy = locked || state.pending !== null;
  const showQuickModels = available && modelRow !== null && browseMount !== null;
  const showEffortPane = available && (liveReasoning(state)?.efforts.length ?? 0) >= 2;

  useLayoutEffect(() => {
    const nextSurface = markerRef.current?.closest<HTMLElement>('[data-model-menu][role="menu"]') ?? null;
    if (nextSurface !== surface) setSurface(nextSurface);
  });

  useLayoutEffect(() => {
    const menu = markerRef.current?.closest<HTMLElement>('[data-model-menu][role="menu"]');
    const row = available && menu ? hostCell(menu, 0) : null;
    if (row === null) {
      setModelRow(null);
      setBrowseMount(null);
      return;
    }
    const mount = row.ownerDocument.createElement('span');
    mount.style.display = 'contents';
    row.after(mount);
    const previousPane = row.dataset.modelMenuPane;
    const previousPopup = row.getAttribute('aria-haspopup');
    row.dataset.modelMenuPane = QUICK_MODELS_PANE;
    row.setAttribute('aria-haspopup', 'menu');
    row.classList.add(css.modelCell!);
    setModelRow(row);
    setBrowseMount(mount);
    return () => {
      mount.remove();
      row.classList.remove(css.modelCell!);
      if (previousPane === undefined) delete row.dataset.modelMenuPane;
      else row.dataset.modelMenuPane = previousPane;
      if (previousPopup === null) row.removeAttribute('aria-haspopup');
      else row.setAttribute('aria-haspopup', previousPopup);
    };
  }, [available]);

  useLayoutEffect(() => {
    const menu = markerRef.current?.closest<HTMLElement>('[data-model-menu][role="menu"]');
    const row = showEffortPane && menu ? hostCell(menu, 1) : null;
    if (row === null) return;
    const previousPane = row.dataset.modelMenuPane;
    row.dataset.modelMenuPane = EFFORT_PANE;
    return () => {
      if (previousPane === undefined) delete row.dataset.modelMenuPane;
      else row.dataset.modelMenuPane = previousPane;
    };
  });

  const latest = useRef({ modelRow, showQuickModels, busy, openPane, t });
  useLayoutEffect(() => {
    latest.current = { modelRow, showQuickModels, busy, openPane, t };
  });

  useLayoutEffect(() => {
    if (surface === null) return;
    const redirect = (event: MouseEvent): void => {
      const target = event.target;
      const request = latest.current;
      if (!(target instanceof Node) || event.defaultPrevented) return;
      if (request.showQuickModels && request.modelRow?.contains(target)) {
        event.preventDefault();
        event.stopPropagation();
        if (!request.busy) request.openPane({ key: QUICK_MODELS_PANE, title: request.t('picker.quick') });
        return;
      }
      const effortRow = hostCell(surface, 1);
      if (effortRow?.dataset.modelMenuPane !== EFFORT_PANE || !effortRow.contains(target)) return;
      event.preventDefault();
      event.stopPropagation();
      if (!request.busy) request.openPane({ key: EFFORT_PANE, title: request.t('effort.label') });
    };
    surface.addEventListener('click', redirect, true);
    return () => {
      surface.removeEventListener('click', redirect, true);
    };
  }, [surface]);

  return <>
    <span ref={markerRef} hidden />
    {showQuickModels && createPortal(
      <Tooltip label={t('picker.browseAll')} delayMs={300} disabled={busy} portal>
        <button
          className={css.modelBrowse}
          type="button"
          role="menuitem"
          aria-haspopup="dialog"
          aria-label={t('picker.browseAll')}
          disabled={busy}
          onClick={() => {
            if (directory.getSnapshot().pending !== null) return;
            dismiss();
            picker.open(sessionId);
          }}
        >
          <IconChevronRightOutlineRegular size={12} />
        </button>
      </Tooltip>,
      browseMount,
    )}
  </>;
}
