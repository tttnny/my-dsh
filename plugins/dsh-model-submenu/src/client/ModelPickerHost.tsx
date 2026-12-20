import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Button, IconWarningOutlineRegular, Toast } from '@deepseek-ai/dsh-client-ui-primitives';
import type { ModelSelectInjected } from '@deepseek-ai/dsh-client-ui-model-selection/client';
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots';
import { ModelPicker } from './ModelPicker.tsx';
import type { FactsSource } from './facts-source.ts';
import {
  FAVORITES_KEY,
  keepKnownFavorites,
  readFavorites,
  toggleFavorite,
  writeFavorites,
  type FavoriteModel,
} from './favorites.ts';
import {
  EFFORTS_KEY,
  keepKnownEfforts,
  readEfforts,
  rememberEffort,
  writeEfforts,
  type RememberedEffort,
} from './effort-memory.ts';
import {
  RECENT_KEY,
  keepKnownRecent,
  readRecent,
  writeRecent,
  type RecentModel,
} from './recent.ts';
import { storageOf } from './safe-storage.ts';
import { modelKey, reasoningOf } from './rows.ts';
import { commitSelection, currentCatalogModel, selectionOf } from './selection.ts';
import type { PickerStore } from './picker-state.ts';
import css from './ModelOptions.module.css';

export type ModelPickerHostProps = PropsLocale<'modelSubmenu'>
  & ModelSelectInjected
  & {
    readonly sessionId: string;
    readonly picker: PickerStore;
    readonly factsSource: FactsSource;
  }

export function ModelPickerHost({
  sessionId, picker, available, directory, load, select, resolveText, factsSource, t,
}: ModelPickerHostProps) {
  const request = useSyncExternalStore(picker.subscribe, picker.getSnapshot);
  const state = useSyncExternalStore((listener) => directory.subscribe(listener), () => directory.getSnapshot());
  const [favorites, setFavorites] = useState<readonly FavoriteModel[]>(() => readFavorites(storageOf()));
  const [memory, setMemory] = useState<readonly RememberedEffort[]>(() => readEfforts(storageOf()));
  const [recent, setRecent] = useState<readonly RecentModel[]>(() => readRecent(storageOf()));
  const [toast, setToast] = useState<{ seq: number; text: string } | null>(null);
  const toastSeq = useRef(0);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const busy = state.pending !== null;
  const live = useMemo(() => selectionOf(state), [state]);
  const facts = useSyncExternalStore((listener) => factsSource.subscribe(listener), () => factsSource.getSnapshot());
  const open = available && request.sessionId === sessionId;
  useEffect(() => {
    const trigger = request.returnFocus;
    if (!open || trigger === undefined) return;
    return () => {
      if (picker.getSnapshot().sessionId === null && trigger.isConnected && !trigger.closest('[inert], [hidden]')) {
        trigger.focus({ preventScroll: true });
      }
    };
  }, [open, picker, request]);
  const loadRef = useRef(load);
  loadRef.current = load;

  useEffect(() => {
    if (!open) return;
    loadRef.current();
    const storage = storageOf();
    setFavorites(readFavorites(storage));
    setMemory(readEfforts(storage));
    setRecent(readRecent(storage));
  }, [open]);

  useEffect(() => {
    const onStorage = (event: StorageEvent): void => {
      if (event.key !== null && event.key !== FAVORITES_KEY && event.key !== EFFORTS_KEY && event.key !== RECENT_KEY) return;
      const storage = storageOf();
      if (event.key === null || event.key === FAVORITES_KEY) setFavorites(readFavorites(storage));
      if (event.key === null || event.key === EFFORTS_KEY) setMemory(readEfforts(storage));
      if (event.key === null || event.key === RECENT_KEY) setRecent(readRecent(storage));
    };
    window.addEventListener('storage', onStorage);
    return () => { window.removeEventListener('storage', onStorage); };
  }, []);

  const current = state.current;
  const previousCurrent = useRef<{ provider: string; model: string; effort: string | undefined } | null>(null);
  useEffect(() => {
    if (current === null) return;
    const previous = previousCurrent.current;
    previousCurrent.current = {
      provider: current.provider,
      model: current.model,
      effort: current.reasoningEffort,
    };
    if (previous === null) return;
    if (previous.provider !== current.provider || previous.model !== current.model) return;
    if (previous.effort === current.reasoningEffort) return;
    setMemory(rememberEffort(storageOf(), current.provider, current.model, current.reasoningEffort));
  }, [current]);

  if (!available) return null;

  const raiseToast = (text: string): void => {
    toastSeq.current += 1;
    setToast({ seq: toastSeq.current, text });
  };
  const isKnown = useMemo(() => {
    const known = new Set<string>();
    for (const group of state.groups) {
      for (const model of group.models) known.add(modelKey(group.id, model.id));
    }
    return (provider: string, model: string): boolean => known.has(modelKey(provider, model));
  }, [state.groups]);
  const canCleanup = state.status === 'ready' && state.error === null && state.failures.length === 0;
  const staleCount = canCleanup
    ? favorites.length - keepKnownFavorites(favorites, isKnown).length
      + memory.length - keepKnownEfforts(memory, isKnown).length
      + recent.length - keepKnownRecent(recent, isKnown).length
    : 0;
  const cleanupStale = (): void => {
    const storage = storageOf();
    const nextFavorites = keepKnownFavorites(readFavorites(storage), isKnown);
    const nextMemory = keepKnownEfforts(readEfforts(storage), isKnown);
    const nextRecent = keepKnownRecent(readRecent(storage), isKnown);
    writeFavorites(storage, nextFavorites);
    writeEfforts(storage, nextMemory);
    writeRecent(storage, nextRecent);
    setFavorites(nextFavorites);
    setMemory(nextMemory);
    setRecent(nextRecent);
  };
  const submit = (provider: string, model: string): void => {
    void commitSelection({
      live,
      provider,
      model,
      reasoningOf: reasoningOf(state.groups),
      isPending: () => directory.getSnapshot().pending !== null,
      active: () => picker.getSnapshot() === request,
      select,
      close: () => { picker.close(); },
      reportFailure: raiseToast,
      t,
    });
  };

  return <div ref={rootRef} className={css.pickerHost}>
    <ModelPicker
      open={open}
      resolveText={resolveText}
      state={state}
      live={live}
      facts={facts}
      favorites={favorites}
      busy={busy}
      t={t}
      staleCount={staleCount}
      onPick={submit}
      onToggleFavorite={(provider, model) => {
        setFavorites(toggleFavorite(storageOf(), provider, model));
      }}
      onCleanupStale={cleanupStale}
      onReload={load}
      onClose={() => {
        picker.close();
      }}
    />
    {toast !== null && <Toast
      key={toast.seq}
      text={toast.text}
      icon={<IconWarningOutlineRegular />}
      anchor={rootRef.current?.closest('[data-composer-card]') ?? null}
      onDone={() => {
        setToast(null);
      }}
    />}
  </div>;
}

export function ModelPickerFallback({ sessionId, picker, available, directory, t }: Pick<
  ModelPickerHostProps, 'sessionId' | 'picker' | 'available' | 'directory' | 't'
>) {
  const state = useSyncExternalStore((listener) => directory.subscribe(listener), () => directory.getSnapshot());
  if (!available || currentCatalogModel(state) !== undefined) return null;

  return <Button variant="toolbar" size="sm" aria-haspopup="dialog" disabled={state.pending !== null} onClick={(event) => {
    if (directory.getSnapshot().pending === null) picker.open(sessionId, event.currentTarget);
  }}>
    {t('picker.browse')}
  </Button>;
}
