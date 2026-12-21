export const TAP_MAX_PX = 10;
export const TAP_MAX_MS = 500;
export const SWIPE_MIN_FRACTION = 0.2;
export const FLICK_PX_PER_MS = 0.5;
export const EDGE_FRACTION = 0.2;

export type Zone = 'left' | 'centre' | 'right';

export type Intent =
  { kind: 'tap'; zone: Zone } | { kind: 'swipe'; dir: 'left' | 'right' | 'up' | 'down' } | { kind: 'none' };

/** Which tap zone a horizontal position (0 = left edge, 1 = right edge) falls in. */
export const zoneAt = (fraction: number): Zone =>
  fraction < EDGE_FRACTION ? 'left' : fraction > 1 - EDGE_FRACTION ? 'right' : 'centre';

export function classifyGesture(g: {
  startX: number;
  dx: number;
  dy: number;
  dtMs: number;
  width: number;
  height: number;
  pointerType: 'mouse' | 'touch' | 'pen';
}): Intent {
  if (Math.abs(g.dx) < TAP_MAX_PX && Math.abs(g.dy) < TAP_MAX_PX && g.dtMs < TAP_MAX_MS) {
    return { kind: 'tap', zone: zoneAt(g.startX / g.width) };
  }

  const horizontal = Math.abs(g.dx) >= Math.abs(g.dy);

  if (!horizontal && g.pointerType === 'mouse') {
    return { kind: 'none' };
  }

  const d = horizontal ? g.dx : g.dy;
  const far = Math.abs(d) >= SWIPE_MIN_FRACTION * (horizontal ? g.width : g.height);
  const fast = Math.abs(d) / Math.max(g.dtMs, 1) >= FLICK_PX_PER_MS;

  if (!far && !fast) {
    return { kind: 'none' };
  }

  if (horizontal) {
    return { kind: 'swipe', dir: d < 0 ? 'left' : 'right' };
  }

  return { kind: 'swipe', dir: d < 0 ? 'up' : 'down' };
}
