import { expect, test } from 'vitest';
import { layoutGrid } from '../../src/client/grid/layout';

test('no row is wider than the container, even with a 10:1 panorama', () => {
    const { boxes } = layoutGrid([1.5, 10, 0.33, 1.5, 1.5], 1200, 1200);

    for (const b of boxes) {
        expect(b.left + b.width).toBeLessThanOrEqual(1200.5);
    }
});

test('row height targets 160 below 640 px', () => {
    const { boxes } = layoutGrid([1.5, 1.5, 1.5, 1.5], 400, 400);

    expect(Math.abs((boxes[0]?.height ?? 0) - 160)).toBeLessThan(60);
});

test('row height targets 240 from 640 px, with 4 px gaps and no padding', () => {
    const { boxes, height } = layoutGrid([1.5, 1.5, 1.5, 1.5, 1.5, 1.5], 1200, 1200);
    const [a, b] = boxes;

    expect(Math.abs((a?.height ?? 0) - 240)).toBeLessThan(60);
    expect(a?.left).toBe(0);
    expect(a?.top).toBe(0);
    expect((b?.left ?? 0) - ((a?.left ?? 0) + (a?.width ?? 0))).toBeCloseTo(4);

    const last = boxes.at(-1);

    expect(height).toBeCloseTo((last?.top ?? 0) + (last?.height ?? 0));
});

const ratioOf = (b: { width: number; height: number } | undefined) => (b ? b.width / b.height : 0);

test('a lone 10:1 panorama on a 390 px phone keeps its ratio (no min-height clamp crop)', () => {
    const { boxes, height } = layoutGrid([10], 390, 390);

    expect(Math.abs(ratioOf(boxes[0]) / 10 - 1)).toBeLessThan(0.01);
    expect(boxes[0]?.width).toBeCloseTo(390);
    expect(height).toBeCloseTo(39);
});

test('a 3:2 photo alone before a panorama keeps 3:2 (no max-height clamp crop), later rows move up', () => {
    const { boxes, height } = layoutGrid([1.5, 10, 2 / 3], 1280, 1280);
    const [a, b, c] = boxes;

    expect(ratioOf(a)).toBeCloseTo(1.5);
    expect(a?.left).toBe(0); // ragged: the row stays narrower than the container
    expect(ratioOf(b)).toBeCloseTo(10);
    expect(ratioOf(c)).toBeCloseTo(2 / 3);
    expect(b?.top).toBeCloseTo((a?.top ?? 0) + (a?.height ?? 0) + 4);
    expect(c?.top).toBeCloseTo((b?.top ?? 0) + (b?.height ?? 0) + 4);
    expect(height).toBeCloseTo((c?.top ?? 0) + (c?.height ?? 0));
});
