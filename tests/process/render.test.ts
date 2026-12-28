import { readFile, writeFile } from 'node:fs/promises';
import exifr from 'exifr';
import sharp from 'sharp';
import { afterAll, beforeAll, expect, test } from 'vitest';
import { readIccCicp } from '../../scripts/process/icc';
import { renderOg } from '../../scripts/process/og';
import { displayP3, renderPhoto } from '../../scripts/process/render';
import { assertUltrahdrHealthy, encodeGainMap } from '../../scripts/process/ultrahdr';
import { ContentError } from '../../src/content/load';
import type { PhotoMeta } from '../../src/content/schema';
import { fixtureHdrPair, fixtureSdrJpgWithGps, iccText, p3PqIcc, removeFixtures } from './fixtures';

const meta = { focus: [0.5, 0.5] } as PhotoMeta;
const hasGainMap = (b: Buffer) => b.includes(Buffer.from('hdrgm'));
const GPS = { gps: true } as const;

beforeAll(async () => {
    await assertUltrahdrHealthy();
});

afterAll(removeFixtures);

test('ultrahdr_app passes the P3 red self-test', async () => {
    const fingerprint = await assertUltrahdrHealthy();

    expect(fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(await assertUltrahdrHealthy()).toBe(fingerprint); // else every run would render every photo
});

test('a missing ultrahdr_app fails fast and points at the build script', async () => {
    const saved = process.env['ULTRAHDR_APP'];

    process.env['ULTRAHDR_APP'] = '/nonexistent/ultrahdr_app';

    try {
        await expect(
            encodeGainMap({
                hdr: Buffer.alloc(4),
                sdr: new Uint8Array(4),
                width: 1,
                height: 1,
                scaling: { peak: 10000, kmin: 0.25 },
            }),
        ).rejects.toThrow(/build-ultrahdr\.sh/);
    } finally {
        if (saved === undefined) {
            delete process.env['ULTRAHDR_APP'];
        } else {
            process.env['ULTRAHDR_APP'] = saved;
        }
    }
});

test('cicp is read from an ICC profile', async () => {
    expect(readIccCicp(await p3PqIcc())).toEqual([12, 16, 0, 1]);
    expect(readIccCicp(undefined)).toBeUndefined();
});

test('hdr source yields every ladder width with a gain map, P3 ICC, no EXIF', async () => {
    const { files, width, height, thumbhash } = await renderPhoto(await fixtureHdrPair(3000, 2000), meta);

    expect([width, height]).toEqual([3000, 2000]);
    expect(thumbhash).toMatch(/^[A-Za-z0-9+/]+=*$/);

    const sizes = files.filter((f) => f.width !== 'og');

    expect(sizes.map((f) => f.width)).toEqual([320, 480, 640, 960, 1600, 2560, 3000]);

    for (const f of sizes) {
        const m = await sharp(f.bytes).metadata();

        expect(m.width).toBe(f.width);
        expect(m.exif).toBeUndefined();
        expect(iccText(m.icc)).toMatch(/Display P3/);
        expect(hasGainMap(f.bytes)).toBe(true);
        expect(f.name).toMatch(new RegExp(`^fixture-${f.width}-[0-9a-f]{8}\\.jpg$`));
    }
}, 60_000);

test('sdr source yields files without gain map, and no GPS survives', async () => {
    const source = await fixtureSdrJpgWithGps(1800, 1200);

    expect((await exifr.parse(await readFile(source.sdr), GPS))?.latitude).toBeTypeOf('number'); // the fixture does carry GPS

    const { files } = await renderPhoto(source, meta);
    const sizes = files.filter((f) => f.width !== 'og');

    expect(sizes.map((f) => f.width)).toEqual([320, 480, 640, 960, 1600, 1800]);

    for (const f of files) {
        const m = await sharp(f.bytes).metadata();

        expect(m.exif).toBeUndefined();
        expect(m.icc).toEqual(await displayP3()); // sharp's compact P3 profile (sRGB transfer), described as "sP3C"
        expect(hasGainMap(f.bytes)).toBe(false);
        expect((await exifr.parse(f.bytes, GPS))?.latitude).toBeUndefined();
    }
}, 60_000);

test('no GPS bytes in hdr outputs either', async () => {
    const { files } = await renderPhoto(await fixtureHdrPair(1000, 700), meta);

    for (const f of files) {
        expect((await exifr.parse(f.bytes, GPS))?.latitude).toBeUndefined();
    }
}, 60_000);

test('og is 1200x630 and has no gain map', async () => {
    const { files } = await renderPhoto(await fixtureHdrPair(2000, 1000), meta);
    const og = files.filter((f) => f.width === 'og');

    expect(og).toHaveLength(1);

    const m = await sharp(og[0]?.bytes).metadata();

    expect([m.width, m.height]).toEqual([1200, 630]);
    expect(hasGainMap(og[0]?.bytes ?? Buffer.alloc(0))).toBe(false);
    expect(og[0]?.name).toMatch(/^fixture-og-[0-9a-f]{8}\.jpg$/);
}, 60_000);

test('og crop follows the focus point', async () => {
    const w = 2000;
    const h = 1000;
    const rgb = new Uint8Array(w * h * 3);

    for (let i = 0; i < w * h; i++) {
        rgb.fill(Math.round(((i % w) / w) * 255), i * 3, i * 3 + 3);
    } // horizontal ramp
    const firstPixel = async (fx: number) =>
        (
            await sharp(await renderOg(rgb, w, h, [fx, 0.5]))
                .raw()
                .toBuffer()
        )[0] ?? 0;

    expect(await firstPixel(1)).toBeGreaterThan((await firstPixel(0)) + 10);
});

test('an hdr.png that is not P3 PQ full range is rejected, naming the slug', async () => {
    const source = await fixtureHdrPair(600, 400, [9, 16, 0, 1]);

    await expect(renderPhoto(source, meta)).rejects.toThrow(ContentError);
    await expect(renderPhoto(source, meta)).rejects.toThrow(/fixture.*12,16,0,1/);
});

test('fixtures are really 16 bit', async () => {
    const s = await fixtureHdrPair(64, 64);

    expect((await sharp(s.hdr).metadata()).depth).toBe('ushort');
    expect((await sharp(s.sdr).metadata()).depth).toBe('ushort');
});

test.each(['none', 'srgb'] as const)(
    'an sdr.jpg that is %s instead of Display P3 is rejected, naming slug and file',
    async (profile) => {
        const source = await fixtureSdrJpgWithGps(600, 400, profile);

        await expect(renderPhoto(source, meta)).rejects.toThrow(ContentError);
        await expect(renderPhoto(source, meta)).rejects.toThrow(/fixture: sdr\.jpg.*Display P3/);
    },
);

test('an sdr.jpg with an EXIF orientation is rendered upright', async () => {
    const source = await fixtureSdrJpgWithGps(1800, 1200);

    // minimal big-endian EXIF APP1 with Orientation = 6 (rotate 90 clockwise), right after SOI
    const exif = Buffer.from('ffe100224578696600004d4d002a00000008000101120003000000010006000000000000', 'hex');
    const jpeg = await readFile(source.sdr);

    await writeFile(source.sdr, Buffer.concat([jpeg.subarray(0, 2), exif, jpeg.subarray(2)]));

    const { files, width, height } = await renderPhoto(source, meta);

    expect([width, height]).toEqual([1200, 1800]);

    const rung = files.find((f) => f.width === 960);
    const out = await sharp(rung?.bytes).metadata();

    expect([out.width, out.height]).toEqual([960, 1440]);
}, 60_000);

/** Pixel width of the gain map: the second JPEG in the file. */
const gainMapWidth = async (b: Buffer) => {
    const second = b.indexOf(Buffer.from([0xff, 0xd9, 0xff, 0xd8])) + 2;

    return (await sharp(b.subarray(second)).metadata()).width;
};

test('sdr source yields 10-bit AVIF at every width, in unshifted colours', async () => {
    const source = await fixtureSdrJpgWithGps(1800, 1200);
    const { files } = await renderPhoto(source, meta);

    expect(files.map((f) => f.name.replace(/-[0-9a-f]{8}\./, '.'))).toEqual([
        'fixture-320.avif',
        'fixture-480.avif',
        'fixture-640.avif',
        'fixture-960.avif',
        'fixture-1600.avif',
        'fixture-1800.avif',
        'fixture-og.jpg',
    ]);

    const avif = files.find((f) => f.width === 960)?.bytes;
    const m = await sharp(avif).metadata();

    expect([m.format, m.bitsPerSample, m.width, m.height]).toEqual(['heif', 10, 960, 640]);

    const means = async (input: Buffer | string | undefined) =>
        (await sharp(await sharp(input).keepIccProfile().png().toBuffer()).stats()).channels.map((c) => c.mean);
    const want = await means(source.sdr);

    (await means(avif)).forEach((v, i) => {
        expect(Math.abs(v - (want[i] ?? 0))).toBeLessThan(1);
    });
}, 60_000);

test('hdr source gets a half-size gain map up to 1600 px and a full-size one above', async () => {
    const { files } = await renderPhoto(await fixtureHdrPair(1800, 1200), meta);
    const widths = await Promise.all(files.filter((f) => f.width !== 'og').map((f) => gainMapWidth(f.bytes)));

    expect(widths).toEqual([160, 240, 320, 480, 800, 1800]);
}, 60_000);

test('hdr source also yields SDR AVIF thumbnails up to 1600 px, an sdr source none', async () => {
    const { thumbs = [] } = await renderPhoto(await fixtureHdrPair(1800, 1200), meta);

    expect(thumbs.map((f) => f.name.replace(/-[0-9a-f]{8}\./, '.'))).toEqual([
        'fixture-320.avif',
        'fixture-480.avif',
        'fixture-640.avif',
        'fixture-960.avif',
        'fixture-1600.avif',
    ]);

    for (const f of thumbs) {
        const m = await sharp(f.bytes).metadata();

        expect([m.format, m.width, m.exif]).toEqual(['heif', f.width, undefined]);
        expect(m.icc).toEqual(await displayP3());
        expect(hasGainMap(f.bytes)).toBe(false);
    }

    expect((await renderPhoto(await fixtureSdrJpgWithGps(600, 400), meta)).thumbs).toBeUndefined();
}, 60_000);

test.each([
    [1800, 1600],
    [600, 600],
])(
    'an sdr source %i px wide also yields one %i px JPEG for the feed',
    async (width, want) => {
        const { feed } = await renderPhoto(await fixtureSdrJpgWithGps(width, 400), meta);
        const m = await sharp(feed?.bytes).metadata();

        expect(feed?.name).toMatch(new RegExp(`^fixture-${want}-[0-9a-f]{8}\\.jpg$`));
        expect([m.format, m.width, m.exif]).toEqual(['jpeg', want, undefined]);
        expect(m.icc).toEqual(await displayP3());
    },
    60_000,
);

test('an hdr source has no JPEG of its own for the feed', async () => {
    expect((await renderPhoto(await fixtureHdrPair(600, 400), meta)).feed).toBeUndefined();
});
