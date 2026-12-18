export {
  DEFAULT_HOVER_CLOSE_DELAY_MS,
  DEFAULT_HOVER_OPEN_DELAY_MS,
  MAX_HOVER_DELAY_MS,
  hoverDelay,
} from '../../shared/config.ts';
import { DEFAULT_HOVER_CLOSE_DELAY_MS, DEFAULT_HOVER_OPEN_DELAY_MS, hoverDelay } from '../../shared/config.ts';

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
