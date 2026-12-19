// Quality 95 is provisional pending the owner's visual sign-off (docs/spikes/pipeline.md, Step 5).
export const JPEG_QUALITY = 95;
export const GAINMAP_QUALITY = 95;

// Peak and boost, recorded in docs/spikes/pipeline.md ("Peak brightness and boost").
export const PEAK_NITS = 10000; // hdrCapacityMax 49.2611, same as Lightroom's own gain-map JPEGs
export const MIN_CONTENT_BOOST = 0.25; // floor keeps the 8-bit gain map from spreading over ~20 stops

export const OG_SIZE = { width: 1200, height: 630 } as const;
export const THUMBHASH_BOX = 100;

/** ultrahdr_app flags for the recorded command line; `-w`, `-h`, `-p`, `-y` and `-z` are added per call. */
export const ULTRAHDR_FLAGS = [
  '-m', '0',
  '-a', '5', // HDR raw: RGBA1010102
  '-b', '3', // SDR raw: RGBA8888
  '-C', '1', // HDR gamut: Display P3
  '-c', '1', // SDR gamut: Display P3
  '-t', '2', // HDR transfer: PQ
  '-R', '1', // full range
  '-s', '1', // full-resolution gain map
  '-M', '1', // multi-channel gain map
  '-D', '1', // best-quality preset
  '-q', String(JPEG_QUALITY),
  '-Q', String(GAINMAP_QUALITY),
  '-k', String(MIN_CONTENT_BOOST),
  '-L', String(PEAK_NITS),
] as const;
