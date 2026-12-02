import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { IconChevronRightOutlineRegular, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives';
import type { ModelSelectInjected } from '@deepseek-ai/dsh-client-ui-model-selection/client';
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots';
import { QUICK_MODELS_PANE } from './QuickModels.tsx';
import type { PickerStore } from './picker-state.ts';
import css from './ModelOptions.module.css';

const cellLabel = ':scope > span[class*="cellLabel"]';
const cellValue = ':scope > span[class*="cellValue"]';
const cellChevron = ':scope > svg[class*="cellChevron"]';

function hostModelRow(surface: HTMLElement): HTMLButtonElement | null {
  const button = surface.querySelector<HTMLButtonElement>(':scope > button[role="menuitem"]');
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
  const [modelRow, setModelRow] = useState<HTMLButtonElement | null>(null);
  const [browseMount, setBrowseMount] = useState<HTMLElement | null>(null);

  const state = useSyncExternalStore(
    (listener) => directory.subscribe(listener),
    () => directory.getSnapshot(),
  );
  const busy = locked || state.pending !== null;
  const showQuickModels = available && modelRow !== null && browseMount !== null;

  useLayoutEffect(() => {
    const menu = markerRef.current?.closest<HTMLElement>('[data-model-menu][role="menu"]');
    const row = available && menu ? hostModelRow(menu) : null;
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
    if (!showQuickModels) return;
    const redirect = (event: MouseEvent): void => {
      if (event.defaultPrevented) return;
      event.preventDefault();
      event.stopPropagation();
      if (!busy) openPane({ key: QUICK_MODELS_PANE, title: t('picker.quick') });
    };
    modelRow.addEventListener('click', redirect, true);
    return () => modelRow.removeEventListener('click', redirect, true);
  }, [modelRow, showQuickModels, busy, openPane, t]);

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
