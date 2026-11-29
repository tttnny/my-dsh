/**
 * Bridge the Host's own model menu: the model cell opens a short list, its
 * trailing button opens the all-provider picker, and the effort cell carries
 * the reasoning-level slider.
 *
 * The Host owns the root menu's model and effort cells and opens a submenu for each.
 * While the root pane is open, this entry redirects the first cell to a detail
 * pane and mounts the slider in the second cell.
 *
 * Only the model menu's own direct buttons with the expected label, value and
 * chevron are recognized. The options slot output sits in its own wrapper,
 * so other plugins' rows never join that list.
 *
 * Clicking the cell's label switches to the provider default, which is a state
 * rather than a detent: the slider shows it as an empty track under a hollow
 * knob, so it never reads as the weakest level.
 */
import { useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { IconChevronRightOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives';
import type { ModelSelectInjected } from '@deepseek-ai/dsh-client-ui-model-selection/client';
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots';
import { EffortSlider } from './EffortSlider.tsx';
import { QUICK_MODELS_PANE } from './QuickModels.tsx';
import type { PickerStore } from './picker-state.ts';
import { effortChoices, liveReasoning, planEffortCommit, selectionOf, type Selection } from './selection.ts';
import css from './ModelOptions.module.css';

const cellLabel = ':scope > span[class*="cellLabel"]';
const cellValue = ':scope > span[class*="cellValue"]';
const cellChevron = ':scope > svg[class*="cellChevron"]';

/** Match only the host-owned buttons in the root model menu. */
function hostCell(surface: HTMLElement, index: number): HTMLButtonElement | null {
  const button = surface.querySelectorAll<HTMLButtonElement>(':scope > button[role="menuitem"]')[index];
  if (!button?.querySelector(cellLabel) || !button.querySelector(cellValue) || !button.querySelector(cellChevron)) return null;
  return button;
}

/** Props of the bridge: menu state, the owning session, and the seat's injected face. */
export type ModelMenuBridgeProps = PropsRuntime<'conversation.input.model.options'>
  & PropsLocale<'modelSubmenu'>
  & Pick<ModelSelectInjected, 'available' | 'directory' | 'select'>
  & {
    /** Session whose catalog and picker this menu drives. */
    readonly sessionId: string;
    /** Carries the open request to the overlay view. */
    readonly picker: PickerStore;
  }

/**
 * Render the marker, redirect the model cell, and mount the effort slider.
 * @param props - menu state, session, catalog face, and localized copy.
 * @returns an inert marker plus the slider while the effort cell is present.
 */
export function ModelMenuBridge({
  sessionId, picker, locked, dismiss, openPane, reportFailure, available, directory, select, t,
}: ModelMenuBridgeProps) {
  const markerRef = useRef<HTMLSpanElement | null>(null);
  const sliderRef = useRef<HTMLDivElement | null>(null);
  const [surface, setSurface] = useState<HTMLElement | null>(null);
  const [modelRow, setModelRow] = useState<HTMLButtonElement | null>(null);
  const [browseMount, setBrowseMount] = useState<HTMLElement | null>(null);
  const [effortRow, setEffortRow] = useState<HTMLElement | null>(null);
  const [rowLabel, setRowLabel] = useState<string | null>(null);

  const state = useSyncExternalStore(
    (listener) => directory.subscribe(listener),
    () => directory.getSnapshot(),
  );
  const current = state.current;
  const reasoning = liveReasoning(state);
  const levels = useMemo(() => effortChoices(reasoning), [reasoning]);
  const declared = levels.findIndex((level) => level.effort === reasoning?.defaultEffort);
  const chosen = current?.reasoningEffort === undefined
    ? -1
    : levels.findIndex((level) => level.effort === current.reasoningEffort);
  // The provider default is a state, not a detent: it is in force whenever the
  // session carries no explicit level.
  const defaultActive = current !== null && current.reasoningEffort === undefined;
  const currentIndex = chosen >= 0 ? chosen : declared >= 0 ? declared : 0;
  const defaultIndex = declared >= 0 ? declared : 0;
  const busy = locked || state.pending !== null;
  const canDefault = !busy && !defaultActive;
  const showQuickModels = available && modelRow !== null && browseMount !== null;
  // One detent is not a choice: leave the Host's row exactly as it is.
  const showSlider = available && levels.length >= 2 && effortRow !== null;

  // The Host rebuilds its cells on every render, so the surface and the effort
  // cell are re-read after each one; the identity guards keep that from looping.
  useLayoutEffect(() => {
    const nextSurface = markerRef.current?.closest<HTMLElement>('[data-model-menu][role="menu"]') ?? null;
    if (nextSurface !== surface) setSurface(nextSurface);
    const nextRow = nextSurface === null ? null : hostCell(nextSurface, 1);
    if (nextRow !== effortRow) setEffortRow(nextRow);
    const nextLabel = nextRow?.querySelector(cellLabel)?.textContent?.trim() ?? '';
    if (nextLabel !== (rowLabel ?? '')) setRowLabel(nextLabel);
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
    // Set this before the Host's return-focus effect runs on a pane switch.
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

  const submit = (selection: Selection | null): void => {
    if (selection === null || busy || directory.getSnapshot().pending !== null) return;
    void select(selection).then((result) => {
      if (result === undefined || result.ok) return;
      reportFailure(result.error.code === 'session/writer-held'
        ? t('error.sessionInUse')
        : t('error.action', { message: `${result.error.code}: ${result.error.message}` }));
    });
  };
  const commit = (index: number): void => {
    const live = selectionOf(state);
    const level = levels[index];
    if (live === null || level === undefined) return;
    submit(planEffortCommit(live, level.effort));
  };
  const commitDefault = (): void => {
    const live = selectionOf(state);
    if (live === null) return;
    submit(planEffortCommit(live, undefined));
  };

  // The listener reads current controls without reinstalling on every render.
  const openQuickModels = () => openPane({ key: QUICK_MODELS_PANE, title: t('picker.quick') });
  const latest = useRef({ modelRow, showQuickModels, openQuickModels, busy, showSlider, effortRow, canDefault, commitDefault });
  useLayoutEffect(() => {
    latest.current = { modelRow, showQuickModels, openQuickModels, busy, showSlider, effortRow, canDefault, commitDefault };
  });

  useLayoutEffect(() => {
    if (surface === null) return;
    const redirect = (event: MouseEvent): void => {
      const target = event.target;
      const request = latest.current;
      if (!(target instanceof Node) || event.defaultPrevented) return;
      if (request.showQuickModels && request.modelRow?.contains(target)) {
        // Capture on the surface runs before the React root's bubble listener, so
        // stopping here keeps the cell's own drill handler from ever running.
        event.preventDefault();
        event.stopPropagation();
        if (!request.busy) request.openQuickModels();
        return;
      }
      const row = request.effortRow;
      if (row === null || !surface.contains(row) || !row.contains(target) || !request.showSlider) return;
      event.preventDefault();
      event.stopPropagation();
      if (request.busy || sliderRef.current?.contains(target)) return;
      if (request.canDefault && row.querySelector(cellLabel)?.contains(target)) {
        request.commitDefault();
        return;
      }
      sliderRef.current?.querySelector<HTMLElement>('[role="slider"]')?.focus();
    };
    surface.addEventListener('click', redirect, true);
    return () => {
      surface.removeEventListener('click', redirect, true);
    };
  }, [surface]);

  // The slider takes the whole slack beside the label: the value and the
  // chevron go, because the level is already written under the composer and the
  // row no longer drills anywhere. Every write is recorded and put back.
  useLayoutEffect(() => {
    if (effortRow === null || !showSlider) return;
    const label = effortRow.querySelector<HTMLElement>(cellLabel);
    const value = effortRow.querySelector<HTMLElement>(cellValue);
    const chevron = effortRow.querySelector<SVGElement>(cellChevron);
    const saved = {
      value: value?.style.display ?? '',
      chevron: chevron?.style.display ?? '',
      cursor: label?.style.cursor ?? '',
      title: label?.getAttribute('title') ?? null,
    };
    if (value !== null) value.style.display = 'none';
    if (chevron !== null) chevron.style.display = 'none';
    if (label !== null && canDefault) {
      label.style.cursor = 'pointer';
      label.title = t('effort.useDefault');
    }
    return () => {
      if (value !== null) value.style.display = saved.value;
      if (chevron !== null) chevron.style.display = saved.chevron;
      if (label !== null) {
        label.style.cursor = saved.cursor;
        if (saved.title === null) label.removeAttribute('title');
        else label.title = saved.title;
      }
    };
  }, [effortRow, showSlider, canDefault, t]);

  return <>
    <span ref={markerRef} hidden />
    {showQuickModels && createPortal(
      <button
        className={css.modelBrowse}
        type="button"
        role="menuitem"
        aria-haspopup="dialog"
        aria-label={t('picker.browseAll')}
        title={t('picker.browseAll')}
        disabled={busy}
        onClick={() => {
          if (directory.getSnapshot().pending !== null) return;
          dismiss();
          picker.open(sessionId);
        }}
      >
        <IconChevronRightOutlineRegular size={12} />
      </button>,
      browseMount,
    )}
    {showSlider && effortRow !== null && createPortal(
      <div ref={sliderRef} className={css.sliderCell}>
        <EffortSlider
          key={JSON.stringify([current?.provider, current?.model])}
          steps={levels}
          current={currentIndex}
          defaultActive={defaultActive}
          defaultIndex={defaultIndex}
          defaultLabel={t('effort.providerDefault')}
          busy={busy}
          label={rowLabel !== null && rowLabel !== '' ? rowLabel : t('effort.label')}
          onCommit={commit}
        />
      </div>,
      effortRow,
    )}
  </>;
}
