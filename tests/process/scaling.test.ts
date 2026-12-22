import { crc32 } from 'node:zlib';
import { expect, test, vi } from 'vitest';
import {
    KMIN_CEILING,
    clampPeak,
    encoderFlags,
    measurePeakNits,
    minBoost,
    peakFromXmp,
    ratioQuantile,
    resolvePeak,
} from '../../scripts/process/scaling';

function chunk(type: string, data: Buffer): Buffer {
    const out = Buffer.alloc(data.length + 12);

    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, 'latin1');
    data.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);

    return out;
}

function pngWithXmp(xml: string | undefined): Buffer {
    const itxt = Buffer.concat([Buffer.from('XML:com.adobe.xmp\0\0\0\0\0', 'latin1'), Buffer.from(xml ?? '', 'utf8')]);

    return Buffer.concat([
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk('IHDR', Buffer.alloc(13)),
        ...(xml === undefined ? [] : [chunk('iTXt', itxt)]),
        chunk('IDAT', Buffer.alloc(5)),
        chunk('IEND', Buffer.alloc(0)),
    ]);
}

const xmp = (nits: string) =>
    `<x:xmpmeta><rdf:Description hdr_metadata:ccv_max_luminance_nits="${nits}" hdr_metadata:ccv_min_luminance_nits="0.02"/></x:xmpmeta>`;

test('peak is read from the hdr metadata XMP in the PNG', () => {
    expect(peakFromXmp(pngWithXmp(xmp('5898.121309')))).toBeCloseTo(5898.121309, 6);
});

test('peak is undefined when the PNG has no XMP or no such tag', () => {
    expect(peakFromXmp(pngWithXmp(undefined))).toBeUndefined();
    expect(peakFromXmp(pngWithXmp('<x:xmpmeta><rdf:Description a="1"/></x:xmpmeta>'))).toBeUndefined();
    expect(peakFromXmp(pngWithXmp(xmp('not-a-number')))).toBeUndefined();
});

test('an XMP peak wins and the measured peak is not computed', async () => {
    const measured = vi.fn(() => 1234);

    await expect(resolvePeak(5898, measured)).resolves.toBe(5898);

    expect(measured).not.toHaveBeenCalled();
});

test('without an XMP peak the measured full-resolution peak is used', async () => {
    await expect(resolvePeak(undefined, async () => 6137)).resolves.toBe(6137);
});

test('peak is clamped to [203, 10000] at both ends', async () => {
    expect(clampPeak(50)).toBe(203);
    expect(clampPeak(20000)).toBe(10000);

    await expect(resolvePeak(100, () => 5000)).resolves.toBe(203);
    await expect(resolvePeak(undefined, () => 12000)).resolves.toBe(10000);
});

test('measured peak converts the brightest PQ code to nits', () => {
    const rgb16 = new Uint16Array([0, 100, 200, 65535, 3, 4]);

    expect(measurePeakNits(rgb16)).toBeCloseTo(10000, 3);
    expect(measurePeakNits(new Uint16Array([0, 0, 0]))).toBe(0);
});

const word = (code: number) => ((code & 0x3ff) | (code << 10) | (code << 20) | (3 * 2 ** 30)) >>> 0;

function rawPair(pixels: number, sdrFor: (i: number) => number): { hdr: Buffer; sdr: Uint8Array } {
    const hdr = Buffer.alloc(pixels * 4);
    const sdr = new Uint8Array(pixels * 4);

    for (let i = 0; i < pixels; i++) {
        hdr.writeUInt32LE(word(0), i * 4); // HDR black
        sdr.set([sdrFor(i), sdrFor(i), sdrFor(i), 255], i * 4);
    }

    return { hdr, sdr };
}

test('ratio quantile finds the 0.01% sample on a synthetic pair', () => {
    // 4000 px = 12000 samples; 3 white-SDR/black-HDR pixels = 9 samples with ratio (1/64)/(1+1/64) = 1/65; the rest 1
    const { hdr, sdr } = rawPair(4000, (i) => (i < 3 ? 255 : 0));

    expect(ratioQuantile(hdr, sdr)).toBeCloseTo(1 / 65, 9);
});

test('ratio quantile ignores outliers rarer than 0.01%', () => {
    // 1 pixel (3 samples) in 40000 px = 120000 samples: index 12 lies past the 3 low samples
    const { hdr, sdr } = rawPair(40000, (i) => (i === 0 ? 255 : 0));

    expect(ratioQuantile(hdr, sdr)).toBeCloseTo(1, 9);
});

test('min boost is min(0.25, quantile)', () => {
    expect(KMIN_CEILING).toBe(0.25);
    expect(minBoost(0.885)).toBe(0.25);
    expect(minBoost(0.043)).toBe(0.043);
});

test('encoder flags carry the per-photo peak, max boost and min boost and keep the fixed flags', () => {
    const flags = encoderFlags({ peak: 5898, kmin: 0.043 });
    const at = (f: string) => flags[flags.indexOf(f) + 1];

    expect(at('-L')).toBe('5898');
    expect(Number(at('-K'))).toBeCloseTo(5898 / 203, 9);
    expect(at('-k')).toBe('0.043');
    expect(flags.filter((f) => f === '-L' || f === '-K' || f === '-k')).toHaveLength(3);
    expect(flags).toEqual(
        expect.arrayContaining([
            '-m',
            '0',
            '-a',
            '5',
            '-b',
            '3',
            '-s',
            '1',
            '-M',
            '1',
            '-D',
            '1',
            '-q',
            '90',
            '-Q',
            '90',
        ]),
    );
});

test('the real encoder writes hdrCapacityMax = log2(PEAK/203) and the 1/64 offsets', async () => {
    const { encodeGainMap } = await import('../../scripts/process/ultrahdr');
    const size = 64;
    const hdr = Buffer.alloc(size * size * 4);
    const sdr = new Uint8Array(size * size * 4);

    for (let i = 0; i < size * size; i++) {
        hdr.writeUInt32LE(word(300 + (i % 200)), i * 4);
        sdr.set([100, 100, 100, 255], i * 4);
    }

    const jpg = await encodeGainMap({ hdr, sdr, width: size, height: size, scaling: { peak: 5898, kmin: 0.043 } });
    const xmp = jpg.toString('latin1');

    expect(Number(/hdrgm:HDRCapacityMax="([^"]+)"/.exec(xmp)?.[1])).toBeCloseTo(Math.log2(5898 / 203), 3);
    expect(Number(/hdrgm:OffsetHDR="([^"]+)"/.exec(xmp)?.[1])).toBeCloseTo(1 / 64, 6);
});
