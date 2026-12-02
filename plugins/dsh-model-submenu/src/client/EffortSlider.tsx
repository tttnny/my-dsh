import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { EffortChoice } from './selection.ts';
import { LEVEL_GRADIENT, isTopLevel, levelColor } from './level-color.ts';
import { detentAt, fillWidth, fractionAt, knobOffset, offsetOf } from './slider.ts';
import css from './ModelOptions.module.css';

export interface EffortSliderProps {
  readonly steps: readonly EffortChoice[];
  readonly current: number;
  readonly defaultActive: boolean;
  readonly defaultIndex: number;
  readonly defaultLabel: string;
  readonly busy: boolean;
  readonly label: string;
  readonly onCommit: (index: number) => void;
}

export function EffortSlider({
  steps, current, defaultActive, defaultIndex, defaultLabel, busy, label, onCommit,
}: EffortSliderProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<number | null>(null);
  const pointerRef = useRef<number | null>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const [hold, setHold] = useState<number | null>(null);
  const dragging = drag !== null;
  const resting = defaultActive ? defaultIndex : current;
  const active = dragging ? detentAt(drag, steps.length) : resting;
  const knobFraction = drag ?? hold ?? offsetOf(resting, steps.length);
  const shown = dragging || hold !== null ? detentAt(knobFraction, steps.length) : resting;
  const beginDrag = (fraction: number | null): void => {
    dragRef.current = fraction;
    setDrag(fraction);
  };

  useEffect(() => {
    if (!busy) {
      setHold(null);
      return;
    }
    pointerRef.current = null;
    dragRef.current = null;
    setDrag(null);
  }, [busy]);
  useEffect(() => {
    setHold(null);
  }, [current, defaultActive]);

  const fractionAtPointer = (clientX: number): number => {
    const track = trackRef.current;
    if (track === null) return dragRef.current ?? knobFraction;
    const rect = track.getBoundingClientRect();
    return fractionAt(clientX, rect.left, rect.width);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (busy || event.button !== 0 || pointerRef.current !== null) return;
    event.preventDefault();
    event.stopPropagation();
    setHold(null);
    pointerRef.current = event.pointerId;
    beginDrag(fractionAtPointer(event.clientX));
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
    }
    event.currentTarget.focus();
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    if (pointerRef.current !== event.pointerId || busy) return;
    beginDrag(fractionAtPointer(event.clientX));
  };

  const settle = (event: PointerEvent<HTMLDivElement>, commit: boolean): void => {
    if (pointerRef.current !== event.pointerId) return;
    pointerRef.current = null;
    beginDrag(null);
    if (!commit || busy) return;
    const next = detentAt(fractionAtPointer(event.clientX), steps.length);
    if (next !== current || defaultActive) {
      setHold(offsetOf(next, steps.length));
      onCommit(next);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.nativeEvent.isComposing) return;
    const last = steps.length - 1;
    const next = event.key === 'ArrowRight' || event.key === 'ArrowUp'
      ? Math.min(active + 1, last)
      : event.key === 'ArrowLeft' || event.key === 'ArrowDown'
        ? Math.max(active - 1, 0)
        : event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? last
            : null;
    if (next === null) return;
    event.preventDefault();
    event.stopPropagation();
    if (!busy && (next !== current || defaultActive)) onCommit(next);
  };

  const offset = knobOffset(knobFraction);
  const idle = defaultActive && !dragging && hold === null;
  const filled = idle ? 0 : knobFraction;
  const fill = isTopLevel(shown, steps.length) ? LEVEL_GRADIENT : levelColor(shown, steps.length);
  return <div
    ref={trackRef}
    className={css.slider}
    role="slider"
    tabIndex={0}
    aria-label={label}
    aria-valuemin={0}
    aria-valuemax={Math.max(0, steps.length - 1)}
    aria-valuenow={active}
    aria-valuetext={defaultActive && !dragging ? defaultLabel : steps[active]?.label}
    aria-disabled={busy || undefined}
    data-busy={busy ? '' : undefined}
    data-dragging={dragging ? '' : undefined}
    data-default={idle ? '' : undefined}
    onPointerDown={onPointerDown}
    onPointerMove={onPointerMove}
    onPointerUp={(event) => { settle(event, true); }}
    onPointerCancel={(event) => { settle(event, false); }}
    onLostPointerCapture={(event) => { settle(event, false); }}
    onKeyDown={onKeyDown}
    onClick={(event) => { event.stopPropagation(); }}
  >
    <div className={css.sliderTrack} aria-hidden="true">
      <div className={css.sliderFill} style={{ width: fillWidth(filled), background: fill }} />
      {steps.map((step, index) => <span
        key={step.key}
        className={css.sliderTick}
        data-on={index <= shown && !idle ? '' : undefined}
        style={{ left: knobOffset(offsetOf(index, steps.length)) }}
      />)}
      <div className={css.sliderKnob} style={{ left: offset }} />
    </div>
  </div>;
}
