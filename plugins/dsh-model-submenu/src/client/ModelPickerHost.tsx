import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Button, IconWarningOutlineRegular, Toast } from '@deepseek-ai/dsh-client-ui-primitives';
import type { ModelSelectInjected } from '@deepseek-ai/dsh-client-ui-model-selection/client';
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots';
import { ModelPicker } from './ModelPicker.tsx';
import type { FactsSource } from './facts-source.ts';
import {
  readFavorites,
  storageOf,
  toggleFavorite,
  type FavoriteModel,
} from './favorites.ts';
import {
  effortFor,
  readEfforts,
  rememberEffort,
  type RememberedEffort,
} from './effort-memory.ts';
import { currentCatalogModel, selectionOf, type Selection } from './selection.ts';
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
    if (open) loadRef.current();
  }, [open]);

  const current = state.current;
  const rememberedRef = useRef<string | null>(null);
  useEffect(() => {
    if (current === null) return;
    const key = `${current.provider}/${current.model}/${current.reasoningEffort ?? ''}`;
    if (rememberedRef.current === key) return;
    rememberedRef.current = key;
    setMemory(rememberEffort(storageOf(), current.provider, current.model, current.reasoningEffort));
  }, [current]);

  if (!available) return null;

  const raiseToast = (text: string): void => {
    toastSeq.current += 1;
    setToast({ seq: toastSeq.current, text });
  };
  const submit = (selection: Selection): void => {
    if (directory.getSnapshot().pending !== null) return;
    void select(selection).then((result) => {
      if (result?.ok) {
        setMemory(rememberEffort(storageOf(), selection.provider, selection.model, selection.reasoningEffort));
        if (picker.getSnapshot() === request) picker.close();
        return;
      }
      if (result === undefined || picker.getSnapshot() !== request) return;
      raiseToast(result.error.code === 'session/writer-held'
        ? t('error.sessionInUse')
        : t('error.action', { message: `${result.error.code}: ${result.error.message}` }));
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
      rememberedOf={(provider, model) => effortFor(memory, provider, model)}
      onPick={submit}
      onToggleFavorite={(provider, model) => {
        setFavorites(toggleFavorite(storageOf(), provider, model));
      }}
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
