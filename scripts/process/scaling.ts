import { inflateSync } from 'node:zlib';

import { ULTRAHDR_FLAGS } from './config';

// Per-photo gain-map scaling (docs/spikes/pipeline.md, "Peak and min boost per photo").
/** Brightness of plain SDR white inside the HDR image. */
export const SDR_WHITE_NITS = 203;
export const MIN_PEAK_NITS = SDR_WHITE_NITS;
export const MAX_PEAK_NITS = 10000;
export const KMIN_CEILING = 0.25; // never a lower floor than -2 stops unless the data needs it
export const OFFSET = 1 / 64; // ISO 21496-1 / Lightroom offset, matches the patched encoder (scripts/patches/offsets-1-64.patch)
export const QUANTILE = 1e-4; // 0.01%

/**
 * How far the gain map reaches: `peak` is the brightest HDR value in nits, `kmin` the lowest HDR/SDR brightness ratio
 * it can store (1 = equal, below 1 = the HDR version is darker).
 */
export type GainMapScaling = { peak: number; kmin: number };

/** Keeps a peak between SDR white and the 10000 nits PQ can express. */
export const clampPeak = (nits: number): number => Math.min(MAX_PEAK_NITS, Math.max(MIN_PEAK_NITS, nits));

const M1 = 0.1593017578125;
const M2 = 78.84375;
const C1 = 0.8359375;
const C2 = 18.8515625;
const C3 = 18.6875;

/** ST 2084 EOTF: signal in [0, 1] to nits. */
function pqToNits(e: number): number {
    const p = e ** (1 / M2);

    return 10000 * (Math.max(p - C1, 0) / (C2 - C3 * p)) ** (1 / M1);
}

/** sRGB transfer curve (Display P3 uses the same one): encoded value to linear light, both 0 to 1. */
const srgbToLin = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

const XMP_KEYWORD = 'XML:com.adobe.xmp';
const PEAK_TAG = /(?:ccv_max_luminance_nits|CCVMaxLuminanceNits)\s*(?:=\s*"|>)\s*([^"<\s]+)/i;
const MAX_XMP_BYTES = 4 * 1024 * 1024; // a real XMP packet is a few KB; this only bounds a corrupt zlib stream

/** Text of one iTXt chunk body, or a reason it cannot be read. A chunk that is not the XMP packet gives ''. */
function itxtText(body: Buffer): string | { problem: string } {
    const kEnd = body.indexOf(0);

    if (kEnd < 0 || kEnd + 3 > body.length) {
        return { problem: 'truncated iTXt chunk' };
    }

    if (body.toString('latin1', 0, kEnd) !== XMP_KEYWORD) {
        return '';
    }

    const compressed = body[kEnd + 1];
    const method = body[kEnd + 2];
    const langEnd = body.indexOf(0, kEnd + 3);
    const transEnd = langEnd < 0 ? -1 : body.indexOf(0, langEnd + 1);

    if (transEnd < 0) {
        return { problem: 'truncated iTXt chunk' };
    }

    const data = body.subarray(transEnd + 1);

    if (compressed !== 1) {
        return data.toString('utf8');
    }

    if (method !== 0) {
        return { problem: `unknown iTXt compression method ${method}` };
    }

    try {
        return inflateSync(data, { maxOutputLength: MAX_XMP_BYTES }).toString('utf8');
    } catch (e) {
        return { problem: `cannot decompress iTXt chunk (${e instanceof Error ? e.message : String(e)})` };
    }
}

/**
 * The PNG's `XMP-hdr:CCVMaxLuminanceNits` (stored as hdr_metadata:ccv_max_luminance_nits), or undefined. A PNG without
 * the tag is normal and silent. A chunk that may carry it but cannot be read (corrupt or truncated, unknown
 * compression, a value that is not a positive number) is reported through `onProblem`, and the caller falls back.
 */
export function peakFromXmp(png: Buffer, onProblem?: (reason: string) => void): number | undefined {
    let at = 8; // PNG signature

    while (at + 12 <= png.length) {
        const len = png.readUInt32BE(at);
        const type = png.toString('latin1', at + 4, at + 8);

        if (type === 'iTXt' || type === 'tEXt') {
            if (at + 8 + len > png.length) {
                onProblem?.(`${type} chunk length ${len} runs past the end of the file`);
                return undefined;
            }

            const body = png.subarray(at + 8, at + 8 + len);
            const text = type === 'iTXt' ? itxtText(body) : body.toString('latin1');

            if (typeof text !== 'string') {
                onProblem?.(text.problem);

                return undefined;
            }

            const m = PEAK_TAG.exec(text);

            if (m) {
                const nits = Number(m[1]);

                if (Number.isFinite(nits) && nits > 0) {
                    return nits;
                }

                onProblem?.(`peak value "${m[1]}" is not a positive number`);

                return undefined;
            }
        }

        if (type === 'IDAT') {
            break;
        } // metadata chunks of interest come before the pixel data

        at += 12 + len;
    }

    return undefined;
}

/** Brightest sample of a 16-bit PQ buffer, in nits. */
export function measurePeakNits(rgb16: Uint16Array): number {
    let max = 0;

    for (const v of rgb16) {
        if (v > max) {
            max = v;
        }
    }

    return pqToNits(max / 65535);
}

/** PEAK: the XMP value if present, else the measured full-resolution peak; clamped to [203, 10000]. */
export async function resolvePeak(
    xmpNits: number | undefined,
    measured: () => number | Promise<number>,
): Promise<number> {
    return clampPeak(xmpNits ?? (await measured()));
}

/**
 * 0.01% quantile of the per-sample HDR/SDR ratio with 1/64 offsets, over all samples and channels of the encoder's
 * own inputs (RGBA1010102 PQ and RGBA8888, both Display P3). Counts (hdr code, sdr code) pairs instead of sorting
 * every sample, so it is exact and cheap at 3840 wide.
 */
export function ratioQuantile(hdrRaw: Buffer, sdrRgba: Uint8Array): number {
    const pixels = sdrRgba.length / 4;

    if (hdrRaw.length !== sdrRgba.length) {
        throw new Error(`ratioQuantile: hdr ${hdrRaw.length} bytes vs sdr ${sdrRgba.length} bytes`);
    }

    const counts = new Uint32Array(1024 * 256);

    for (let i = 0; i < pixels; i++) {
        const w = hdrRaw.readUInt32LE(i * 4);

        for (let c = 0; c < 3; c++) {
            const k = ((w >>> (10 * c)) & 0x3ff) * 256 + (sdrRgba[i * 4 + c] ?? 0);

            counts[k] = (counts[k] ?? 0) + 1;
        }
    }

    const hdrLin = Float64Array.from({ length: 1024 }, (_, c) => pqToNits(c / 1023) / SDR_WHITE_NITS);
    const sdrLin = Float64Array.from({ length: 256 }, (_, c) => srgbToLin(c / 255));
    const used: { ratio: number; n: number }[] = [];

    for (let k = 0; k < counts.length; k++) {
        const n = counts[k] ?? 0;

        if (n) {
            used.push({
                ratio: ((hdrLin[k >> 8] ?? 0) + OFFSET) / ((sdrLin[k & 255] ?? 0) + OFFSET),
                n,
            });
        }
    }

    used.sort((a, b) => a.ratio - b.ratio);

    const index = Math.floor(pixels * 3 * QUANTILE);

    let seen = 0;

    for (const { ratio, n } of used) {
        seen += n;

        if (seen > index) {
            return ratio;
        }
    }

    throw new Error('ratioQuantile: no samples');
}

/** KMIN = min(0.25, the 0.01% ratio quantile). */
export const minBoost = (quantile: number): number => Math.min(KMIN_CEILING, quantile);

/** Encoder flags for one photo: the fixed ones plus `-L PEAK -K PEAK/203 -k KMIN`. */
export function encoderFlags({ peak, kmin }: GainMapScaling): string[] {
    return [...ULTRAHDR_FLAGS, '-k', String(kmin), '-K', String(peak / SDR_WHITE_NITS), '-L', String(peak)];
}
