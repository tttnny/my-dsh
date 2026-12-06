
export interface HintPointer {
  readonly clientX: number;
  readonly clientY: number;
}

export interface HintViewport {
  readonly width: number;
  readonly height: number;
}

export const HINT_GAP = 12;

const EDGE_MARGIN = 12;

export function hintPlacement(
  pointer: HintPointer,
  size: { readonly width: number; readonly height: number },
  viewport: HintViewport
): { readonly left: number; readonly top: number; readonly side: 'left' | 'right' } {
  const right = pointer.clientX + HINT_GAP;
  const side = right + size.width <= viewport.width - EDGE_MARGIN ? 'right' : 'left';
  const half = size.height / 2;
  const bottomMost = Math.max(EDGE_MARGIN + half, viewport.height - EDGE_MARGIN - half);
  const top = Math.min(Math.max(pointer.clientY, EDGE_MARGIN + half), bottomMost);
  return { left: side === 'right' ? right : pointer.clientX - HINT_GAP, top, side };
}

export function placeHintBubble(bubble: HTMLElement, pointer: HintPointer, viewport: HintViewport): void {
  const placement = hintPlacement(pointer, { width: bubble.offsetWidth, height: bubble.offsetHeight }, viewport);
  bubble.style.left = `${placement.left}px`;
  bubble.style.top = `${placement.top}px`;
  bubble.dataset.side = placement.side;
  bubble.dataset.visible = 'true';
}

export function hideHintBubble(bubble: HTMLElement | null): void {
  if (bubble === null) return;
  delete bubble.dataset.visible;
}
