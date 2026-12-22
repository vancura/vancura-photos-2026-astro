import type { Rect } from './geometry';

export const FIT_TOGGLE_MS = 300;

/** Positions an element at `r` through its inline styles. */
export function setRect(el: HTMLElement, r: Rect): void {
    Object.assign(el.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.width}px`, height: `${r.height}px` });
}

/**
 * Moves `el` (laid out at `from`) to `to`: a transform animation first, then the real geometry.
 * Resolves without touching the geometry if the animation is cancelled; whoever cancelled it owns the layout.
 */
export async function toggleFit(el: HTMLElement, from: Rect, to: Rect, durationMs: 300 | 0): Promise<void> {
    const transform = `translate(${to.x - from.x}px, ${to.y - from.y}px) scale(${to.width / from.width}, ${to.height / from.height})`;

    const anim =
        durationMs > 0
            ? el.animate(
                  [
                      { transformOrigin: '0 0', transform: 'none' },
                      { transformOrigin: '0 0', transform },
                  ],
                  { duration: durationMs, easing: 'ease-in-out', fill: 'forwards' },
              )
            : null;
    try {
        await anim?.finished;
    } catch (e: unknown) {
        if (e instanceof DOMException && e.name === 'AbortError') {
            return;
        }

        throw e;
    }

    setRect(el, to);

    anim?.cancel(); // drop the held end frame only once the geometry matches it
}
