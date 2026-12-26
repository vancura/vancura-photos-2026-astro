import type { Box } from './layout';

export type ArrowKey = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown';

const centre = (b: Box): number => b.left + b.width / 2;

/** Left/right in reading order; up/down to the nearest horizontal centre in the next row; unchanged at the edges. */
export function nextIndex(boxes: Box[], from: number, key: ArrowKey): number {
    const at = boxes[from];

    if (!at) {
        return from;
    }

    if (key === 'ArrowLeft') {
        return Math.max(0, from - 1);
    }

    if (key === 'ArrowRight') {
        return Math.min(boxes.length - 1, from + 1);
    }

    // At the edge this is an infinity, which matches no tile.
    const tops = boxes.map((b) => b.top);
    const row =
        key === 'ArrowUp' ? Math.max(...tops.filter((t) => t < at.top)) : Math.min(...tops.filter((t) => t > at.top));

    let best = from;
    let distance = Infinity;

    boxes.forEach((b, i) => {
        const d = Math.abs(centre(b) - centre(at));

        if (b.top === row && d < distance) {
            [best, distance] = [i, d];
        }
    });

    return best;
}
