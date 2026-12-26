import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import sharp from 'sharp';
import type { Manifest, ManifestEntry, PhotoMeta } from '../../src/content/schema';
import {
    AVIF_OPTIONS,
    FEED_JPEG_QUALITY,
    JPEG_QUALITY,
    OG_SIZE,
    SMALL_MAX_WIDTH,
    SMALL_ULTRAHDR_FLAGS,
    THUMBHASH_BOX,
    ULTRAHDR_FLAGS,
} from './config';
import { WIDTH_LADDER } from './ladder';
import type { RenderedFile, RenderedPhoto } from './render';
import { KMIN_CEILING, MAX_PEAK_NITS, MIN_PEAK_NITS, OFFSET, QUANTILE, SDR_WHITE_NITS } from './scaling';
import type { PhotoSource } from './scan';

/** Bump when render code changes the output; renderKey already covers the constants, sharp and the encoder. */
export const PIPELINE_VERSION = 5; // 5: SDR photos are AVIF at every width, plus a JPEG for the feed

/** The public address of the R2 bucket, with a trailing slash. */
export const DEFAULT_IMAGE_ORIGIN = 'https://img.vancura.photos/';

/** IMAGE_ORIGIN overrides the default for local previews only (index.ts refuses it together with an upload). */
export function resolveImageOrigin(env: Record<string, string | undefined>): string {
    const v = env['IMAGE_ORIGIN'];

    if (v === undefined) {
        return DEFAULT_IMAGE_ORIGIN;
    }

    let url: URL;

    try {
        url = new URL(v);
    } catch {
        throw new Error(`IMAGE_ORIGIN "${v}" is not a valid URL`);
    }

    if ((url.protocol !== 'http:' && url.protocol !== 'https:') || !v.endsWith('/')) {
        throw new Error(`IMAGE_ORIGIN "${v}" must be an http(s) URL ending in "/"`);
    }

    return v;
}

export const IMAGE_ORIGIN = resolveImageOrigin(process.env);

/** Everything besides the photo that changes its output; `encoder` is the fingerprint from assertUltrahdrHealthy. */
export const renderKey = (encoder: string): string =>
    JSON.stringify({
        PIPELINE_VERSION,
        encoder,
        sharp: sharp.versions,
        ULTRAHDR_FLAGS,
        JPEG_QUALITY,
        SMALL_MAX_WIDTH,
        SMALL_ULTRAHDR_FLAGS,
        AVIF_OPTIONS,
        FEED_JPEG_QUALITY,
        OG_SIZE,
        THUMBHASH_BOX,
        WIDTH_LADDER,
        SDR_WHITE_NITS,
        MIN_PEAK_NITS,
        MAX_PEAK_NITS,
        KMIN_CEILING,
        OFFSET,
        QUANTILE,
    });

/**
 * Fingerprint of what decides how a photo renders: the source files, the focus point and `key` (see renderKey). The
 * rest of photo.yaml is left out, so editing a title does not render the photo again.
 */
export async function inputHash(source: PhotoSource, meta: PhotoMeta, key: string): Promise<string> {
    const h = createHash('sha256');

    for (const file of source.kind === 'hdr' ? [source.hdr, source.sdr] : [source.sdr]) {
        h.update(await readFile(file));
    }

    return h.update(JSON.stringify(meta.focus)).update(key).digest('hex');
}

/** The widths and URLs of rendered files, narrowest first, without the OG image. */
const toSources = (files: RenderedFile[]): ManifestEntry['sources'] =>
    files
        .flatMap((f) => (f.width === 'og' ? [] : [{ w: f.width, url: IMAGE_ORIGIN + f.name }]))
        .sort((a, b) => a.w - b.w);

/** The manifest entry for a freshly rendered photo. */
export function toEntry(slug: string, rendered: RenderedPhoto, hash: string, hdr: boolean): ManifestEntry {
    const og = rendered.files.find((f) => f.width === 'og');

    if (!og) {
        throw new Error(`${slug}: rendering produced no OG image`);
    }

    return {
        slug,
        width: rendered.width,
        height: rendered.height,
        hdr,
        thumbhash: rendered.thumbhash,
        sources: toSources(rendered.files),
        ...(rendered.thumbs && { thumbs: toSources(rendered.thumbs) }),
        ...(rendered.feed && { feed: IMAGE_ORIGIN + rendered.feed.name }),
        og: IMAGE_ORIGIN + og.name,
        inputHash: hash,
    };
}

/** The names of all of a photo's files in R2, grid thumbnails, feed and OG image included. */
export const entryNames = (e: ManifestEntry): string[] =>
    [...[...e.sources, ...(e.thumbs ?? [])].map((s) => s.url), ...(e.feed ? [e.feed] : []), e.og].map((u) =>
        u.slice(u.lastIndexOf('/') + 1),
    );

/** Every file name referenced in prev and not in next. */
export function staleNames(prev: Manifest, next: Manifest): string[] {
    const keep = new Set(next.photos.flatMap(entryNames));

    return prev.photos.flatMap(entryNames).filter((n) => !keep.has(n));
}
