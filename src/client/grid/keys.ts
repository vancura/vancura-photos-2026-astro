import type { Box } from './layout';

export type ArrowKey = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp';

const centre = (b: Box): number => b.left + b.width / 2;

/** Left/right in reading order; up to the nearest horizontal centre in the row above; unchanged at the edges. */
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

    const tops = boxes.map((b) => b.top).filter((t) => t < at.top);

    if (tops.length === 0) {
        return from;
    }

    const row = Math.max(...tops);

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
