/**
 * For HDR files wider than SMALL_MAX_WIDTH; JPEG_QUALITY also for every link preview image. Signed off by the owner on
 * 2026-12-19 (docs/spikes/pipeline.md, Step 5).
 */
export const JPEG_QUALITY = 90;
export const GAINMAP_QUALITY = 90;

/** HDR files up to this width use SMALL_ULTRAHDR_FLAGS. Also the widest grid thumbnail and feed image. */
export const SMALL_MAX_WIDTH = 1600;

/** SDR files of every width, HDR photos' grid thumbnails included: 10-bit, half the size of an equal quality 90 JPEG. */
export const AVIF_OPTIONS = { quality: 70, bitdepth: 10, chromaSubsampling: '4:4:4' } as const;

/** The RSS feed's image of an SDR photo: a JPEG, because some feed readers cannot show AVIF. */
export const FEED_JPEG_QUALITY = 80;

/** Small files of HDR photos: added after ULTRAHDR_FLAGS, where the last value of a flag wins. Half-size gain map. */
export const SMALL_ULTRAHDR_FLAGS = ['-s', '2', '-q', '80', '-Q', '80'] as const;

/** Size of the image for link previews (Open Graph). */
export const OG_SIZE = { width: 1200, height: 630 } as const;

/** A photo is shrunk to fit this many pixels each way before its thumbhash is computed. */
export const THUMBHASH_BOX = 100;

/** Fixed ultrahdr_app flags; `-L`, `-K`, `-k` come per photo from scaling.ts, `-w`, `-h`, `-p`, `-y` and `-z` per call. */
export const ULTRAHDR_FLAGS = [
    '-m',
    '0',
    '-a',
    '5', // HDR raw: RGBA1010102
    '-b',
    '3', // SDR raw: RGBA8888
    '-C',
    '1', // HDR gamut: Display P3
    '-c',
    '1', // SDR gamut: Display P3
    '-t',
    '2', // HDR transfer: PQ
    '-R',
    '1', // full range
    '-s',
    '1', // full-resolution gain map
    '-M',
    '1', // multi-channel gain map
    '-D',
    '1', // best-quality preset
    '-q',
    String(JPEG_QUALITY),
    '-Q',
    String(GAINMAP_QUALITY),
] as const;
