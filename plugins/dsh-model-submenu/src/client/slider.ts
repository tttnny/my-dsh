
export const TRACK_HEIGHT = 16;

export const KNOB_SIZE = 20;

const KNOB_RADIUS = KNOB_SIZE / 2;

export function offsetOf(index: number, count: number): number {
  if (count <= 1) return 0;
  const clamped = Math.min(Math.max(index, 0), count - 1);
  return clamped / (count - 1);
}

export function fractionAt(clientX: number, left: number, width: number): number {
  const usable = width - KNOB_SIZE;
  if (usable <= 0) return 0;
  const fraction = (clientX - left - KNOB_RADIUS) / usable;
  return Math.min(Math.max(fraction, 0), 1);
}

export function detentAt(fraction: number, count: number): number {
  if (count <= 1) return 0;
  const clamped = Math.min(Math.max(fraction, 0), 1);
  return Math.round(clamped * (count - 1));
}

export function stepAt(clientX: number, left: number, width: number, count: number): number {
  if (count <= 1) return 0;
  return detentAt(fractionAt(clientX, left, width), count);
}

export function knobOffset(fraction: number): string {
  const clamped = Math.min(Math.max(fraction, 0), 1);
  return `calc(${KNOB_RADIUS}px + ${clamped} * (100% - ${KNOB_SIZE}px))`;
}

export function fillWidth(fraction: number): string {
  const clamped = Math.min(Math.max(fraction, 0), 1);
  return `calc(${TRACK_HEIGHT}px + ${clamped} * (100% - ${TRACK_HEIGHT}px))`;
}
