import { expect, test } from 'vitest';
import { quantize16To8 } from '../../scripts/process/dither';

test('dithering keeps local means on a slow ramp (rounding does not)', () => {
    const n = 4096;
    const ramp = Uint16Array.from({ length: n }, (_, i) => Math.round(256 * 100 + (i / n) * 256 * 4)); // 4 levels
    const out = quantize16To8(ramp, 1);

    for (let s = 0; s + 64 <= n; s += 64) {
        const ideal = ramp.slice(s, s + 64).reduce((a, v) => a + v / 257, 0) / 64;
        const got = out.slice(s, s + 64).reduce((a, v) => a + v, 0) / 64;

        expect(Math.abs(got - ideal)).toBeLessThan(0.2);
    }
});

test('dithering is deterministic per seed', () => {
    const d = Uint16Array.from({ length: 256 }, (_, i) => i * 200);

    expect(quantize16To8(d, 7)).toEqual(quantize16To8(d, 7));
});

test('dithering stays within 0..255 at the extremes', () => {
    const out = quantize16To8(
        Uint16Array.from({ length: 1000 }, (_, i) => (i % 2 ? 65535 : 0)),
        3,
    );

    expect(Math.min(...out)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...out)).toBeLessThanOrEqual(255);
    expect(out[0]).toBeLessThanOrEqual(1);
    expect(out[1]).toBeGreaterThanOrEqual(254);
});
