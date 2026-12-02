import { useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { ModelSelectInjected } from '@deepseek-ai/dsh-client-ui-model-selection/client';
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots';
import { EffortSlider } from './EffortSlider.tsx';
import { effortChoices, liveReasoning, planEffortCommit, selectionOf } from './selection.ts';
import css from './ModelOptions.module.css';

export const EFFORT_PANE = 'lynn-effort';

type EffortPaneProps = PropsRuntime<'conversation.input.model.pane'>
  & PropsLocale<'modelSubmenu'>
  & Pick<ModelSelectInjected, 'directory' | 'select'>;

export function EffortPane({ locked, reportFailure, directory, select, t }: EffortPaneProps) {
  const slider = useRef<HTMLDivElement>(null);
  const reset = useRef<HTMLButtonElement>(null);
  const state = useSyncExternalStore(
    (listener) => directory.subscribe(listener),
    () => directory.getSnapshot(),
  );
  const current = state.current;
  const reasoning = liveReasoning(state);
  const steps = useMemo(() => effortChoices(reasoning), [reasoning]);
  const canAdjust = steps.length >= 2;
  const busy = locked || state.pending !== null;
  const defaultActive = current !== null && current.reasoningEffort === undefined;
  const defaultIndex = Math.max(0, steps.findIndex((step) => step.effort === reasoning?.defaultEffort));
  const chosen = steps.findIndex((step) => step.effort === current?.reasoningEffort);
  const modelKey = JSON.stringify([current?.provider, current?.model]);

  useLayoutEffect(() => { slider.current?.focus(); }, [canAdjust, modelKey]);

  if (!canAdjust) return null;

  const commit = (effort: string | undefined): void => {
    const live = selectionOf(state);
    if (live === null || busy || directory.getSnapshot().pending !== null) return;
    const selection = planEffortCommit(live, effort);
    if (selection === null) return;
    void select(selection).then((result) => {
      if (result === undefined || result.ok) return;
      reportFailure(result.error.code === 'session/writer-held'
        ? t('error.sessionInUse')
        : t('error.action', { message: `${result.error.code}: ${result.error.message}` }));
    });
  };

  return <div className={css.effortPane} onKeyDown={(event) => {
    if (event.key !== 'Tab' || event.nativeEvent.isComposing) return;
    const next = event.shiftKey && event.target === reset.current
      ? slider.current
      : !event.shiftKey && event.target === slider.current ? reset.current : null;
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    next.focus();
  }}>
    <EffortSlider
      key={modelKey}
      sliderRef={slider}
      steps={steps}
      current={chosen >= 0 ? chosen : defaultIndex}
      defaultActive={defaultActive}
      defaultIndex={defaultIndex}
      defaultLabel={t('effort.providerDefault')}
      busy={busy}
      label={t('effort.label')}
      onCommit={(index) => {
        const step = steps[index];
        if (step !== undefined) commit(step.effort);
      }}
    />
    <button
      ref={reset}
      type="button"
      className={css.quickOption}
      aria-disabled={busy || defaultActive}
      onClick={() => { if (!defaultActive) commit(undefined); }}
    >
      {t('effort.useDefault')}
    </button>
  </div>;
}
