import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import sharp from 'sharp';
import { attachIcc } from '../../scripts/process/icc';
import { displayP3 } from '../../scripts/process/render';
import type { PhotoSource } from '../../scripts/process/scan';

/** Display P3 profile with an appended cicp tag (12, 16, 0, 1) = P3 + PQ, full range. */
export async function p3PqIcc(cicp: readonly number[] = [12, 16, 0, 1]): Promise<Buffer> {
    const base = await displayP3();
    const count = base.readUInt32BE(128);
    const table = Buffer.alloc(4 + (count + 1) * 12);

    table.writeUInt32BE(count + 1, 0);

    for (let i = 0; i < count; i++) {
        base.copy(table, 4 + i * 12, 132 + i * 12, 144 + i * 12);
        table.writeUInt32BE(base.readUInt32BE(136 + i * 12) + 12, 8 + i * 12); // data moved down by one entry
    }

    const data = base.subarray(132 + count * 12);
    const pad = Buffer.alloc((4 - (data.length % 4)) % 4);
    const cicpOffset = 128 + table.length + data.length + pad.length;

    table.write('cicp', 4 + count * 12, 'latin1');
    table.writeUInt32BE(cicpOffset, 8 + count * 12);
    table.writeUInt32BE(12, 12 + count * 12);

    const tag = Buffer.from(['c', 'i', 'c', 'p'].map((c) => c.charCodeAt(0)).concat([0, 0, 0, 0], [...cicp]));
    const out = Buffer.concat([base.subarray(0, 128), table, data, pad, tag]);

    out.writeUInt32BE(out.length, 0);

    return out;
}

function pngWithIcc(png: Buffer, icc: Buffer): Buffer {
    const body = Buffer.concat([Buffer.from('iCCP'), Buffer.from('P3 PQ\0\0', 'latin1'), deflateSync(icc)]);
    const chunk = Buffer.alloc(body.length + 8);

    chunk.writeUInt32BE(body.length - 4, 0);
    body.copy(chunk, 4);
    chunk.writeUInt32BE(crc32(body), chunk.length - 4);

    const at = 8 + 25; // signature + IHDR chunk

    return Buffer.concat([png.subarray(0, at), chunk, png.subarray(at)]);
}

/** Smooth gradient plus fixed pseudo-noise, 16 bit RGB. */
function pixels16(w: number, h: number, gain: number): Uint16Array {
    const out = new Uint16Array(w * h * 3);

    let s = 12345;

    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            s = (Math.imul(s, 1664525) + 1013904223) >>> 0;

            const base = ((x / w) * 0.7 + (y / h) * 0.3) * 60000 * gain + (s >>> 24) * 8;

            for (let c = 0; c < 3; c++) {
                out[(y * w + x) * 3 + c] = Math.min(65535, Math.round(base * (1 - c * 0.1)));
            }
        }
    }

    return out;
}

// sharp's types omit raw-input `depth`, but it works at runtime; a variable avoids the excess-property check
const raw16 = (w: number, h: number, gain: number) => {
    const raw = { width: w, height: h, channels: 3, depth: 'ushort' } as const;

    return sharp(Buffer.from(pixels16(w, h, gain).buffer), { raw });
};

const made: string[] = [];

async function makeDir(): Promise<string> {
    const dir = await mkdtemp(join(tmpdir(), 'render-'));

    made.push(dir);

    return dir;
}

/** Call from afterAll: removes every fixture directory made so far. */
export async function removeFixtures(): Promise<void> {
    await Promise.all(made.splice(0).map((d) => rm(d, { recursive: true, force: true })));
}

export async function fixtureHdrPair(
    w: number,
    h: number,
    cicp?: readonly number[],
): Promise<Extract<PhotoSource, { kind: 'hdr' }>> {
    const dir = await makeDir();
    const png = await raw16(w, h, 0.8).toColourspace('rgb16').png({ compressionLevel: 1 }).toBuffer();

    await writeFile(join(dir, 'hdr.png'), pngWithIcc(png, await p3PqIcc(cicp)));
    await raw16(w, h, 0.6)
        .toColourspace('rgb16')
        .withIccProfile('p3')
        .tiff({ compression: 'deflate' })
        .toFile(join(dir, 'sdr.tif'));

    return { slug: 'fixture', dir, kind: 'hdr', hdr: join(dir, 'hdr.png'), sdr: join(dir, 'sdr.tif') };
}

export async function fixtureSdrJpgWithGps(
    w: number,
    h: number,
    profile: 'p3' | 'srgb' | 'none' = 'p3',
): Promise<Extract<PhotoSource, { kind: 'sdr' }>> {
    const dir = await makeDir();

    const jpg = await raw16(w, h, 0.6)
        .toColourspace('srgb')
        .withExif({
            IFD3: {
                GPSLatitudeRef: 'N',
                GPSLatitude: '50/1 5/1 0/1',
                GPSLongitudeRef: 'E',
                GPSLongitude: '14/1 25/1 0/1',
            },
        })
        .jpeg({ quality: 95 })
        .toBuffer();

    const icc =
        profile === 'p3'
            ? await displayP3()
            : (
                  await sharp({ create: { width: 1, height: 1, channels: 3, background: '#000' } })
                      .withIccProfile('srgb')
                      .jpeg()
                      .toBuffer()
                      .then((b) => sharp(b).metadata())
              ).icc;

    await writeFile(join(dir, 'sdr.jpg'), profile === 'none' || !icc ? jpg : attachIcc(jpg, icc));

    return { slug: 'fixture', dir, kind: 'sdr', sdr: join(dir, 'sdr.jpg') };
}

/** Readable ICC text: UTF-16 description strings have NULs stripped. */
export const iccText = (icc: Buffer | undefined): string => (icc ? icc.toString('latin1').replaceAll('\0', '') : '');
