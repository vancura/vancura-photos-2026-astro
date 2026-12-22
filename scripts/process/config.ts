/** Quality 90, signed off by the owner on 2026-12-19 (docs/spikes/pipeline.md, Step 5). */
export const JPEG_QUALITY = 90;
export const GAINMAP_QUALITY = 90;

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
