import { expect, test } from 'vitest';
import { nextIndex } from '../../src/client/grid/keys';
import type { Box } from '../../src/client/grid/layout';

const b = (top: number, left: number, width: number): Box => ({ top, left, width, height: 240 });

test('ArrowUp picks the nearest centre in the row above, and stays on the first row', () => {
    const boxes = [b(0, 0, 300), b(0, 304, 300), b(244, 0, 500), b(244, 504, 100), b(488, 0, 900)];

    expect(nextIndex(boxes, 3, 'ArrowUp')).toBe(1);
    expect(nextIndex(boxes, 2, 'ArrowUp')).toBe(0);
    expect(nextIndex(boxes, 4, 'ArrowUp')).toBe(3); // centre 450 -> 554 beats 250; 454 in row 0 is not adjacent
    expect(nextIndex(boxes, 1, 'ArrowUp')).toBe(1);
});

test('ArrowDown picks the nearest centre in the row below, and stays on the last row', () => {
    const boxes = [b(0, 0, 300), b(0, 304, 300), b(244, 0, 200), b(244, 204, 500), b(488, 0, 900)];

    expect(nextIndex(boxes, 0, 'ArrowDown')).toBe(2);
    expect(nextIndex(boxes, 1, 'ArrowDown')).toBe(3);
    expect(nextIndex(boxes, 2, 'ArrowDown')).toBe(4);
    expect(nextIndex(boxes, 4, 'ArrowDown')).toBe(4);
});

test('left and right follow reading order across rows and clamp at the ends', () => {
    const boxes = [b(0, 0, 300), b(0, 304, 300), b(244, 0, 500)];

    expect(nextIndex(boxes, 1, 'ArrowRight')).toBe(2);
    expect(nextIndex(boxes, 2, 'ArrowLeft')).toBe(1);
    expect(nextIndex(boxes, 0, 'ArrowLeft')).toBe(0);
    expect(nextIndex(boxes, 2, 'ArrowRight')).toBe(2);
});
