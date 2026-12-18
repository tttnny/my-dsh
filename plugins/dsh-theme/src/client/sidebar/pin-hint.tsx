import { useLayoutEffect, useRef, useSyncExternalStore } from 'react';

export interface PinHint {
  show(anchor: HTMLElement, text: string): void;
  hide(): void;
  setText(text: string): void;
}

type Hint = { anchor: HTMLElement; text: string };
const GAP = 8;
const MARGIN = 8;

function clampToViewport(position: number, size: number, viewportSize: number): number {
  return Math.max(MARGIN, Math.min(position, viewportSize - MARGIN - size));
}

function Tooltip({ anchor, text }: Hint) {
  const ref = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const element = ref.current;
    const doc = anchor.ownerDocument;
    const view = doc.defaultView;
    if (!element || element.ownerDocument !== doc || !view) return;

    const position = () => {
      if (!anchor.isConnected) {
        element.style.visibility = 'hidden';
        return;
      }

      const { clientWidth, clientHeight } = doc.documentElement;
      const bounds = anchor.getBoundingClientRect();
      const { width, height } = element.getBoundingClientRect();
      const below = bounds.bottom + GAP;
      const above = bounds.top - GAP - height;
      const preferredTop = below + height <= clientHeight - MARGIN ? below : above;
      const top = `${clampToViewport(preferredTop, height, clientHeight)}px`;
      const left = `${clampToViewport(bounds.right - width, width, clientWidth)}px`;
      if (element.style.top !== top) element.style.top = top;
      if (element.style.left !== left) element.style.left = left;
      element.style.visibility = 'visible';
    };

    const onMotionEnd = (event: Event) => {
      if (event.target instanceof view.Element && event.target.contains(anchor)) position();
    };
    const size = new view.ResizeObserver(position);
    size.observe(anchor);
    size.observe(element);
    view.addEventListener('resize', position);
    view.addEventListener('scroll', position, true);
    doc.addEventListener('animationend', onMotionEnd, true);
    doc.addEventListener('transitionend', onMotionEnd, true);
    position();
    return () => {
      size.disconnect();
      view.removeEventListener('resize', position);
      view.removeEventListener('scroll', position, true);
      doc.removeEventListener('animationend', onMotionEnd, true);
      doc.removeEventListener('transitionend', onMotionEnd, true);
    };
  }, [anchor, text]);

  return <span ref={ref} data-sbp-pin-hint="" role="tooltip">{text}</span>;
}

export function createPinHint(): { hint: PinHint; Overlay: () => React.JSX.Element | null } {
  let current: Hint | null = null;
  const listeners = new Set<() => void>();
  const getSnapshot = () => current;
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  };
  const update = (next: Hint | null) => {
    if (current?.anchor === next?.anchor && current?.text === next?.text) return;
    current = next;
    for (const listener of listeners) listener();
  };

  return {
    hint: {
      show: (anchor, text) => update({ anchor, text }),
      hide: () => update(null),
      setText: text => { if (current) update({ anchor: current.anchor, text }); },
    },
    Overlay() {
      const visible = useSyncExternalStore(subscribe, getSnapshot);
      return visible && <Tooltip {...visible} />;
    },
  };
}
