import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ModelSelectInjected } from '@deepseek-ai/dsh-client-ui-model-selection/client';
import { levelColor } from './level-color.ts';
import { effortChoices, liveReasoning } from './selection.ts';

export type EffortTintProps = Pick<ModelSelectInjected, 'available' | 'directory'>;

export function EffortTint({ available, directory }: EffortTintProps) {
  const markerRef = useRef<HTMLSpanElement | null>(null);
  const [caption, setCaption] = useState<HTMLElement | null>(null);
  const state = useSyncExternalStore(
    (listener) => directory.subscribe(listener),
    () => directory.getSnapshot(),
  );
  const levels = effortChoices(liveReasoning(state));
  const effort = state.current?.reasoningEffort;
  const chosen = effort === undefined ? -1 : levels.findIndex((level) => level.effort === effort);
  const color = available && chosen >= 0 && levels.length >= 2
    ? levelColor(chosen, levels.length)
    : null;

  useLayoutEffect(() => {
    const card = markerRef.current?.closest('[data-composer-card]');
    const next = card?.querySelector<HTMLElement>(
      '[data-slot="conversation.input.model"] button[aria-haspopup="menu"] span[class*="triggerEffort"]',
    ) ?? null;
    if (next !== caption) setCaption(next);
  });

  useLayoutEffect(() => {
    if (caption === null || color === null) return;
    const saved = caption.style.color;
    caption.style.color = color;
    return () => {
      caption.style.color = saved;
    };
  }, [caption, color]);

  return <span ref={markerRef} hidden />;
}
