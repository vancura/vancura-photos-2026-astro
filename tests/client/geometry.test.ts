import { expect, test } from 'vitest';
import { fitRect, pickSource } from '../../src/client/viewer/geometry';

test('pickSource', () => {
    const s = [480, 960, 1600, 2560, 3840].map((w) => ({ w }));

    expect(pickSource(s, 390, 3)).toBe(1600);
    expect(pickSource(s, 2000, 2)).toBe(3840);
    expect(pickSource([...s].reverse(), 400, 1)).toBe(480);
});

test('fitRect fill uses object-position semantics; fit letterboxes a panorama', () => {
    expect(fitRect({ width: 3000, height: 2000 }, { width: 1000, height: 1000 }, 'fill', [1, 0.5])).toEqual({
        x: -500,
        y: 0,
        width: 1500,
        height: 1000,
    });

    expect(fitRect({ width: 10000, height: 1000 }, { width: 1000, height: 800 }, 'fit', [0.5, 0.5])).toEqual({
        x: 0,
        y: 350,
        width: 1000,
        height: 100,
    });
});

test('fit ignores focus and centres', () => {
    expect(fitRect({ width: 1000, height: 1000 }, { width: 2000, height: 1000 }, 'fit', [0, 1])).toEqual({
        x: 500,
        y: 0,
        width: 1000,
        height: 1000,
    });
});
