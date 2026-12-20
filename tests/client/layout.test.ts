import { expect, test } from 'vitest';
import { layoutGrid } from '../../src/client/grid/layout';

test('no row is wider than the container, even with a 10:1 panorama', () => {
  const { boxes } = layoutGrid([1.5, 10, 0.33, 1.5, 1.5], 1200, 1200);
  for (const b of boxes) expect(b.left + b.width).toBeLessThanOrEqual(1200.5);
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
