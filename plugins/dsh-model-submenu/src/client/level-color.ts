
const NEUTRAL = 'var(--dsw-alias-label-dimmed)';

const LOW = [77, 147, 248] as const;

const HIGH = [147, 51, 234] as const;

function ramp(t: number): string {
  const mix = (from: number, to: number): number => Math.round(from + (to - from) * t);
  return `rgb(${mix(LOW[0], HIGH[0])}, ${mix(LOW[1], HIGH[1])}, ${mix(LOW[2], HIGH[2])})`;
}

export function levelColor(index: number, count: number): string {
  if (index <= 0) return NEUTRAL;
  if (isTopLevel(index, count)) return ramp(1);
  const span = Math.max(1, count - 2);
  return ramp(Math.min(Math.max((index - 1) / span, 0), 1));
}

export function isTopLevel(index: number, count: number): boolean {
  return count > 1 && index === count - 1;
}

export const LEVEL_GRADIENT = `linear-gradient(90deg, ${ramp(0)}, ${ramp(1)})`;
