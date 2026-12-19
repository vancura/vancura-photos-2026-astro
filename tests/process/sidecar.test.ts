import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterEach, expect, test } from 'vitest';
import { parse } from 'yaml';
import { PhotoMetaSchema } from '../../src/content/schema';
import { readExifDefaults } from '../../scripts/process/exif';
import { ensureSidecar, sidecarYaml } from '../../scripts/process/sidecar';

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
      IFD2: { GPSLatitudeRef: 'N', GPSLatitude: '50/1 5/1 0/1', GPSLongitudeRef: 'E', GPSLongitude: '14/1 25/1 0/1' },
    })
    .jpeg()
    .toFile(file);
}

test('sidecar never contains GPS and parses', () => {
  const y = sidecarYaml('x', { camera: 'GFX100 II', shutter: '1/250', aperture: 5.6, iso: 100, date: '2024-03-02' });
  expect(y).not.toMatch(/gps|latitude|longitude/i);
  expect(PhotoMetaSchema.parse(parse(y)).alt).toBe('');
});

test('sidecar without exif uses today and parses', () => {
  const m = PhotoMetaSchema.parse(parse(sidecarYaml('a-b', {})));
  expect(m.title).toBe('a-b');
  expect(m.draft).toBe(false);
});

test('readExifDefaults reads camera and never GPS', async () => {
  const f = join(await tmp(), 'a.jpg');
  await exifJpeg(f);
  const e = await readExifDefaults(f);
  expect(e.camera).toBe('FUJIFILM GFX100 II');
  expect(JSON.stringify(e)).not.toMatch(/gps|latitude|longitude/i);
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
  expect(PhotoMetaSchema.parse(parse(await readFile(join(dir, 'photo.yaml'), 'utf8'))).camera).toBe('FUJIFILM GFX100 II');
  const dir2 = await tmp();
  await writeFile(join(dir2, 'sdr.jpg'), 'not an image');
  expect(await ensureSidecar({ slug: 't', dir: dir2, kind: 'sdr', sdr: join(dir2, 'sdr.jpg') })).toBe('created');
});
