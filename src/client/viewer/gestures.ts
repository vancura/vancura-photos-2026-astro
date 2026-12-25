/** A press that moves less than this, and is shorter than TAP_MAX_MS, is a tap. */
export const TAP_MAX_PX = 10;
export const TAP_MAX_MS = 500;

/** A drag over at least this part of the screen is a swipe, however slow. */
export const SWIPE_MIN_FRACTION = 0.2;

/** A drag at least this fast on average is a swipe, however short. */
export const FLICK_PX_PER_MS = 0.5;

/** Width of the left and right tap zones, as a part of the screen. */
export const EDGE_FRACTION = 0.2;

export type Zone = 'left' | 'centre' | 'right';

type SwipeDir = 'left' | 'right' | 'up' | 'down';

export type PointerKind = 'mouse' | 'touch' | 'pen';

/** What the visitor meant by a gesture; `none` when it was too unclear to act on. */
export type Intent = { kind: 'tap'; zone: Zone } | { kind: 'swipe'; dir: SwipeDir } | { kind: 'none' };

/** Which tap zone a horizontal position (0 = left edge, 1 = right edge) falls in. */
export const zoneAt = (fraction: number): Zone =>
    fraction < EDGE_FRACTION ? 'left' : fraction > 1 - EDGE_FRACTION ? 'right' : 'centre';

/**
 * Decides what a finished press was, from its start, its travel (`dx`, `dy`) and its duration. The longer axis gives a
 * swipe its direction. A mouse swipes only sideways.
 */
export function classifyGesture(g: {
    startX: number;
    dx: number;
    dy: number;
    dtMs: number;
    width: number;
    height: number;
    pointerType: PointerKind;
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
