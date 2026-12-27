import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import exifr from 'exifr';
import sharp from 'sharp';
import { afterEach, expect, test, vi } from 'vitest';
import { parse } from 'yaml';
import { readExifDefaults } from '../../scripts/process/exif';
import { ensureSidecar, sidecarYaml } from '../../scripts/process/sidecar';
import { PhotoMetaSchema } from '../../src/content/schema';

const made: string[] = [];

afterEach(async () => {
    await Promise.all(made.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

const tmp = async () => {
    const d = await mkdtemp(join(tmpdir(), 'sidecar-'));

    made.push(d);

    return d;
};

async function exifJpeg(file: string): Promise<void> {
    await sharp({ create: { width: 8, height: 8, channels: 3, background: '#888' } })
        .withExif({
            IFD0: { Make: 'FUJIFILM', Model: 'GFX100 II' },
            IFD3: {
                GPSLatitudeRef: 'N',
                GPSLatitude: '50/1 5/1 0/1',
                GPSLongitudeRef: 'E',
                GPSLongitude: '14/1 25/1 0/1',
            },
        })
        .jpeg()
        .toFile(file);
}

test('sidecar never contains GPS and parses', () => {
    const y = sidecarYaml('x', { camera: 'GFX100 II', shutter: '1/250', aperture: 5.6, iso: 100, date: '2024-03-02' });

    expect(y).not.toMatch(/gps|latitude|longitude/i);
    expect(PhotoMetaSchema.parse(parse(y)).alt).toBe('');
});

test('sidecar without exif has no date taken and parses', () => {
    const m = PhotoMetaSchema.parse(parse(sidecarYaml('a-b', {})));

    expect(m.title).toBe('a-b');
    expect(m.date).toBeUndefined();
    expect(m.draft).toBe(false);
});

test('readExifDefaults reads camera', async () => {
    const f = join(await tmp(), 'a.jpg');

    await exifJpeg(f);

    const e = await readExifDefaults(f);

    expect(e.camera).toBe('FUJIFILM GFX100 II');
    expect(JSON.stringify(e)).not.toMatch(/gps|latitude|longitude/i);
});

test('readExifDefaults replaces a product code with the camera name', async () => {
    const f = join(await tmp(), 'a.jpg');

    await sharp({ create: { width: 8, height: 8, channels: 3, background: '#888' } })
        .withExif({ IFD0: { Make: 'SONY', Model: 'ILCE-7M3' } })
        .jpeg()
        .toFile(f);

    expect((await readExifDefaults(f)).camera).toBe('Sony α7 III');
});

test.each([
    ['FE 16-35mm F2.8 GM', 'Sony FE 16-35mm f/2.8 GM'],
    ['FE 70-300mm F4.5-5.6 G OSS', 'Sony FE 70-300mm F4.5-5.6 G OSS'],
    ['GF45mmF2.8 R WR', 'GF45mmF2.8 R WR'],
])('readExifDefaults reads lens %s as %s', async (model, name) => {
    const f = join(await tmp(), 'a.jpg');

    await sharp({ create: { width: 8, height: 8, channels: 3, background: '#888' } })
        .withExif({ IFD2: { LensModel: model } })
        .jpeg()
        .toFile(f);

    expect((await readExifDefaults(f)).lens).toBe(name);
});

test('readExifDefaults leaves out the lens of an iPhone, but not its exposure', async () => {
    const f = join(await tmp(), 'a.jpg');

    await sharp({ create: { width: 8, height: 8, channels: 3, background: '#888' } })
        .withExif({
            IFD0: { Make: 'Apple', Model: 'iPhone 18 Pro Max' },
            IFD2: { LensModel: 'iPhone 18 Pro Max back triple camera 6.93mm f/1.48', FocalLength: '69/10' },
        })
        .jpeg()
        .toFile(f);

    expect(await readExifDefaults(f)).toEqual({ camera: 'Apple iPhone 18 Pro Max', focal_length: 6.9 });
});

test.each([
    ['16/1', 16],
    ['6765/1000', 6.8],
    ['0/1', undefined],
])('readExifDefaults reads focal length %s as %s', async (raw, mm) => {
    const f = join(await tmp(), 'a.jpg');

    await sharp({ create: { width: 8, height: 8, channels: 3, background: '#888' } })
        .withExif({ IFD0: { Make: 'SONY' }, IFD2: { FocalLength: raw } })
        .jpeg()
        .toFile(f);

    expect((await readExifDefaults(f)).focal_length).toBe(mm);
});

test.each([
    ['-13841203/4194304', -3.3],
    ['1/3', 0.3],
    ['-2/3', -0.7],
    ['0/1', 0],
])('readExifDefaults reads exposure compensation %s as %s', async (raw, ev) => {
    const f = join(await tmp(), 'a.jpg');

    await sharp({ create: { width: 8, height: 8, channels: 3, background: '#888' } })
        .withExif({ IFD0: { Make: 'SONY' }, IFD2: { ExposureBiasValue: raw } })
        .jpeg()
        .toFile(f);

    expect((await readExifDefaults(f)).exposure_comp).toBe(ev);
});

test.each([
    ['8/1', 8],
    ['28/10', 2.8],
    ['17799999/10000000', 1.8],
    ['0/1', undefined],
])('readExifDefaults reads aperture %s as %s', async (raw, fNumber) => {
    const f = join(await tmp(), 'a.jpg');

    await sharp({ create: { width: 8, height: 8, channels: 3, background: '#888' } })
        .withExif({ IFD0: { Make: 'SONY' }, IFD2: { FNumber: raw } })
        .jpeg()
        .toFile(f);

    expect((await readExifDefaults(f)).aperture).toBe(fNumber);
});

test('existing photo.yaml is never overwritten', async () => {
    const dir = await tmp();

    await writeFile(join(dir, 'sdr.jpg'), 'x');
    await writeFile(join(dir, 'photo.yaml'), 'custom: yes\n');

    expect(await ensureSidecar({ slug: 's', dir, kind: 'sdr', sdr: join(dir, 'sdr.jpg') })).toBe('kept');
    expect(await readFile(join(dir, 'photo.yaml'), 'utf8')).toBe('custom: yes\n');
});

test('missing photo.yaml is created from exif, tolerating unreadable exif', async () => {
    const dir = await tmp();
    const sdr = join(dir, 'sdr.jpg');

    await exifJpeg(sdr);

    expect(await ensureSidecar({ slug: 's', dir, kind: 'sdr', sdr })).toBe('created');
    expect(PhotoMetaSchema.parse(parse(await readFile(join(dir, 'photo.yaml'), 'utf8'))).camera).toBe(
        'FUJIFILM GFX100 II',
    );
});

test('unparseable file writes defaults and warns naming slug and file', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    try {
        const dir = await tmp();
        const sdr = join(dir, 'sdr.jpg');

        await writeFile(sdr, 'not an image');

        expect(await ensureSidecar({ slug: 't', dir, kind: 'sdr', sdr })).toBe('created');
        expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^t: .*sdr\.jpg/));
    } finally {
        warn.mockRestore();
    }
});

test('valid image without any EXIF writes defaults and warns naming slug and file', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    try {
        const dir = await tmp();
        const sdr = join(dir, 'sdr.jpg');

        await sharp({ create: { width: 8, height: 8, channels: 3, background: '#888' } })
            .jpeg()
            .toFile(sdr);

        expect(await ensureSidecar({ slug: 'plain', dir, kind: 'sdr', sdr })).toBe('created');
        expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^plain: no EXIF found in .*sdr\.jpg/));
        expect(PhotoMetaSchema.parse(parse(await readFile(join(dir, 'photo.yaml'), 'utf8'))).title).toBe('plain');
    } finally {
        warn.mockRestore();
    }
});

test('GPS in the source never reaches the written photo.yaml', async () => {
    const dir = await tmp();
    const sdr = join(dir, 'sdr.jpg');

    await exifJpeg(sdr);

    const raw = await exifr.parse(await readFile(sdr), { gps: true });

    expect(raw.latitude).toBeCloseTo(50.083, 2); // fixture really carries GPS

    await ensureSidecar({ slug: 'geo', dir, kind: 'sdr', sdr });

    const text = await readFile(join(dir, 'photo.yaml'), 'utf8');

    expect(text).toContain('FUJIFILM GFX100 II'); // EXIF was read, so the absence below is meaningful
    expect(text).not.toMatch(/50\.08|14\.41|gps|latitude|longitude/i);
});

test('unreadable source throws naming slug and file and writes nothing', async () => {
    const dir = await tmp();
    const sdr = join(dir, 'missing.jpg');

    await expect(ensureSidecar({ slug: 'gone', dir, kind: 'sdr', sdr })).rejects.toThrow(
        /gone: cannot read .*missing\.jpg/,
    );

    await expect(readFile(join(dir, 'photo.yaml'))).rejects.toThrow();
});

test('published is the day the photo.yaml was created, not the day taken', () => {
    vi.useFakeTimers({ now: new Date('2026-12-26T12:00:00Z') });

    try {
        const m = PhotoMetaSchema.parse(parse(sidecarYaml('x', { date: '2018-08-03' })));

        expect([m.date, m.published]).toEqual(['2018-08-03', '2026-12-26']);
    } finally {
        vi.useRealTimers();
    }
});

test('published is the local day, also just after midnight', () => {
    vi.stubEnv('TZ', 'Europe/Prague');
    vi.useFakeTimers({ now: new Date('2026-12-26T23:30:00Z') }); // 00:30 on the 27th in Prague

    try {
        expect(PhotoMetaSchema.parse(parse(sidecarYaml('x', {}))).published).toBe('2026-12-27');
    } finally {
        vi.useRealTimers();
        vi.unstubAllEnvs();
    }
});
