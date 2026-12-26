import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
import { ContentError } from '../../src/content/load';
import type { PhotoMeta } from '../../src/content/schema';
import { AVIF_OPTIONS, FEED_JPEG_QUALITY, OG_SIZE, SMALL_MAX_WIDTH } from './config';
import { quantize16To8 } from './dither';
import { attachIcc, readIccCicp, readIccColorants } from './icc';
import { ladderFor } from './ladder';
import { outputName } from './names';
import { renderOg } from './og';
import { packHdrRaw } from './pack';
import { type GainMapScaling, measurePeakNits, minBoost, peakFromXmp, ratioQuantile, resolvePeak } from './scaling';
import type { PhotoSource } from './scan';
import { thumbhashOf } from './thumbhash';
import { encodeGainMap } from './ultrahdr';

/** One finished image, ready to upload; `width` is in pixels, or `og` for the link preview image. */
export type RenderedFile = { name: string; width: number | 'og'; bytes: Buffer };

/** All files of one photo, and what the manifest says about it; `thumbs` only for an HDR photo, `feed` only for SDR. */
export type RenderedPhoto = {
    files: RenderedFile[];
    thumbs?: RenderedFile[];
    feed?: RenderedFile;
    width: number;
    height: number;
    thumbhash: string;
};

/** A photo at one step of the width ladder: 16-bit RGB samples and the size. */
type Rung = { rgb16: Uint16Array; width: number; height: number };

// Display P3 profile for plain JPEGs; sharp would colour-convert a raw input if asked to tag it, so it is attached by hand.
let p3Icc: Promise<Buffer> | undefined;

/** The Display P3 colour profile that ships with sharp, extracted once and then reused. */
export const displayP3 = (): Promise<Buffer> =>
    (p3Icc ??= sharp({ create: { width: 1, height: 1, channels: 3, background: '#000' } })
        .withIccProfile('p3')
        .jpeg()
        .toBuffer()
        .then(async (b) => {
            const { icc } = await sharp(b).metadata();

            if (!icc) {
                throw new Error('sharp built-in p3 profile missing');
            }

            return icc;
        }));

/** Untouched 16-bit read + resize (no colour conversion), per docs/spikes/pipeline.md Step 2. */
const resized = (file: string, width: number) =>
    sharp(file)
        .pipelineColourspace('rgb16')
        .toColourspace('rgb16')
        .keepIccProfile()
        .rotate() // apply the EXIF orientation: EXIF is stripped from the output, so it must not be left unapplied
        .removeAlpha()
        .resize({ width, withoutEnlargement: true });

/** The samples of `resized`. */
async function read16(file: string, width: number): Promise<Rung> {
    const { data, info } = await resized(file, width).raw({ depth: 'ushort' }).toBuffer({ resolveWithObject: true });

    if (info.channels !== 3) {
        throw new Error(`${file}: expected 3 channels, got ${info.channels}`);
    }

    const copy = new Uint8Array(data).buffer; // copy: Buffer byteOffset may be odd

    return { rgb16: new Uint16Array(copy), width: info.width, height: info.height };
}

/** The SDR file must already be Display P3: it is tagged as such without conversion, so anything else would ship wrong colours. */
async function checkSdr(slug: string, file: string, p3: Buffer): Promise<void> {
    const { icc } = await sharp(file).metadata();
    const have = readIccColorants(icc);
    const want = readIccColorants(p3);

    if (!have || !want || have.some((v, i) => Math.abs(v - (want[i] ?? 0)) > 0.002)) {
        const name = file.split('/').at(-1);

        throw new ContentError(
            `${slug}: ${name} is not tagged Display P3 (${have ? 'different primaries' : 'no usable ICC profile'}); export it as Display P3`,
        );
    }
}

/** Pixel size after the EXIF orientation is applied (orientations 5-8 swap the axes). */
async function orientedSize(file: string): Promise<{ width: number; height: number }> {
    const { width = 0, height = 0, orientation = 1 } = await sharp(file).metadata();

    return orientation >= 5 ? { width: height, height: width } : { width, height };
}

/** The HDR file must be Display P3 with the PQ curve, full range; the encoder is told so without checking. */
async function checkHdr(source: Extract<PhotoSource, { kind: 'hdr' }>): Promise<void> {
    const { icc } = await sharp(source.hdr).metadata();
    const cicp = readIccCicp(icc)?.join(',');

    if (cicp !== '12,16,0,1') {
        throw new ContentError(
            `${source.slug}: hdr.png must be Display P3 + PQ, full range (cICP 12,16,0,1); found ${cicp ?? 'no cICP tag'}`,
        );
    }
}

/** Adds an opaque alpha channel to 8-bit RGB, the layout the encoder expects. */
const toRgba = (rgb8: Uint8Array, pixels: number): Uint8Array => {
    const rgba = new Uint8Array(pixels * 4);

    // plain writes: a subarray per pixel is 15 times slower
    for (let from = 0, to = 0; to < rgba.length; from += 3, to += 4) {
        rgba[to] = rgb8[from] ?? 0;
        rgba[to + 1] = rgb8[from + 1] ?? 0;
        rgba[to + 2] = rgb8[from + 2] ?? 0;
        rgba[to + 3] = 255;
    }

    return rgba;
};

/**
 * -L / -K / -k for one photo, shared by every width so all of them scale the gain map alike. PEAK is the PNG's own
 * content peak (else measured at full resolution); KMIN comes from the inputs the encoder gets at the largest rung.
 */
async function gainMapScaling(
    source: Extract<PhotoSource, { kind: 'hdr' }>,
    srcWidth: number,
    top: number,
): Promise<GainMapScaling> {
    try {
        const xmpPeak = peakFromXmp(await readFile(source.hdr), (reason) =>
            console.warn(`${source.slug}: unreadable HDR peak metadata (${reason}), using the measured peak instead`),
        );

        const peak = await resolvePeak(xmpPeak, async () =>
            measurePeakNits((await read16(source.hdr, srcWidth)).rgb16),
        );
        const [hdr, sdr] = await Promise.all([read16(source.hdr, top), read16(source.sdr, top)]);
        const rgba = toRgba(quantize16To8(sdr.rgb16, top), sdr.width * sdr.height);
        return { peak, kmin: minBoost(ratioQuantile(packHdrRaw(hdr.rgb16, hdr.width, hdr.height), rgba)) };
    } catch (e) {
        throw new ContentError(
            `${source.slug}: cannot derive gain-map scaling (${e instanceof Error ? e.message : String(e)})`,
            { cause: e },
        );
    }
}

/**
 * Renders all files of one photo: an image per ladder width, the OG image and the thumbhash. With an hdr.png every width
 * is a gain-map JPEG, and `thumbs` holds SDR AVIFs up to SMALL_MAX_WIDTH for the grid; without one every width is an AVIF,
 * which the grid uses too, and `feed` is one JPEG for the RSS feed. Writes nothing to disk or R2 itself.
 *
 * The returned width and height are those of the source. Throws a ContentError if a source has the wrong colour space,
 * or if hdr.png and the SDR file differ in size.
 */
export async function renderPhoto(source: PhotoSource, meta: PhotoMeta): Promise<RenderedPhoto> {
    const icc = await displayP3();

    await checkSdr(source.slug, source.sdr, icc);

    if (source.kind === 'hdr') {
        await checkHdr(source);
    }

    const { width: srcWidth, height: srcHeight } = await orientedSize(source.sdr);

    if (source.kind === 'hdr') {
        const hm = await orientedSize(source.hdr);

        if (hm.width !== srcWidth || hm.height !== srcHeight) {
            throw new ContentError(
                `${source.slug}: hdr.png is ${hm.width}x${hm.height} but the sdr file is ${srcWidth}x${srcHeight}`,
            );
        }
    }

    const files: RenderedFile[] = [];
    const thumbs: RenderedFile[] = [];

    let feed: RenderedFile | undefined;
    let thumbhash = '';
    let ogSource: { rgb8: Uint8Array; width: number; height: number } | undefined;

    const ladder = ladderFor(srcWidth);
    const feedWidth = Math.min(SMALL_MAX_WIDTH, srcWidth);
    const scaling =
        source.kind === 'hdr' ? await gainMapScaling(source, srcWidth, ladder.at(-1) ?? srcWidth) : undefined;

    for (const w of ladder) {
        const sdr = await read16(source.sdr, w);
        const sdr8 = quantize16To8(sdr.rgb16, w);

        const small = w <= SMALL_MAX_WIDTH;

        // from 16 bits straight to 10, so it needs no dither
        const avif = () => resized(source.sdr, w).avif(AVIF_OPTIONS).toBuffer();

        let bytes: Buffer;

        if (source.kind === 'hdr' && scaling) {
            const hdr = await read16(source.hdr, w);

            if (hdr.width !== sdr.width || hdr.height !== sdr.height) {
                throw new Error(`${source.slug}: size mismatch at ${w}`);
            }

            bytes = await encodeGainMap({
                hdr: packHdrRaw(hdr.rgb16, hdr.width, hdr.height),
                sdr: toRgba(sdr8, sdr.width * sdr.height),
                width: sdr.width,
                height: sdr.height,
                scaling,
                small,
            });

            if (small) {
                const thumb = await avif();

                thumbs.push({ name: outputName(source.slug, w, thumb, 'avif'), width: w, bytes: thumb });
            }
        } else {
            bytes = await avif();

            if (w === feedWidth) {
                const plain = await sharp(sdr8, { raw: { width: sdr.width, height: sdr.height, channels: 3 } })
                    .jpeg({ quality: FEED_JPEG_QUALITY, chromaSubsampling: '4:4:4' })
                    .toBuffer();
                const jpeg = attachIcc(plain, icc);

                feed = { name: outputName(source.slug, w, jpeg), width: w, bytes: jpeg };
            }
        }

        files.push({
            name: outputName(source.slug, w, bytes, source.kind === 'hdr' ? 'jpg' : 'avif'),
            width: w,
            bytes,
        });

        if (!thumbhash) {
            thumbhash = await thumbhashOf(sdr8, sdr.width, sdr.height);
        }

        // OG comes from the first rung that covers 1200x630, else the largest
        if (!ogSource && ((sdr.width >= OG_SIZE.width && sdr.height >= OG_SIZE.height) || w === ladder.at(-1))) {
            ogSource = { rgb8: sdr8, width: sdr.width, height: sdr.height };
        }
    }

    if (!ogSource) {
        throw new Error(`${source.slug}: no rendition to build the OG image from`);
    }

    const ogPlain = await renderOg(ogSource.rgb8, ogSource.width, ogSource.height, meta.focus);
    const og = attachIcc(ogPlain, icc);

    files.push({ name: outputName(source.slug, 'og', og), width: 'og', bytes: og });

    return {
        files,
        ...(thumbs.length && { thumbs }),
        ...(feed && { feed }),
        width: srcWidth,
        height: srcHeight,
        thumbhash,
    };
}
