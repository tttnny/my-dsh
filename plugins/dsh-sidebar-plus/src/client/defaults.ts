export const DEFAULT_HOVER_OPEN_DELAY_MS = 80;
export const DEFAULT_HOVER_CLOSE_DELAY_MS = 220;
export const MAX_HOVER_DELAY_MS = 1000;

export function hoverDelay(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(MAX_HOVER_DELAY_MS, Math.max(0, Math.round(value)));
}

export interface HoverDelays {
  open: number;
  close: number;
}

export function hoverDelays(value: { hoverOpenDelayMs?: number; hoverCloseDelayMs?: number } | undefined): HoverDelays {
  return {
    open: hoverDelay(value?.hoverOpenDelayMs, DEFAULT_HOVER_OPEN_DELAY_MS),
    close: hoverDelay(value?.hoverCloseDelayMs, DEFAULT_HOVER_CLOSE_DELAY_MS),
  };
}
