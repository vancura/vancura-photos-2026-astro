# Spike: gain-map pipeline parameters (spec spikes 3 and 4)

> The scripts, builds and renders this refers to under `spikes/` were throwaway and were deleted on 2026-12-20. The
> commands are a record, not something to rerun; the production code is in `scripts/process/`.

Date: 2026-12-19. Test photo: `_DSC0169` (Prague, night interior, 3903x5918), exported by Lightroom Classic 10.1 (Camera
Raw 19.1, process 15.4) three ways: HDR 16-bit PNG, SDR 16-bit TIFF, Lightroom's own gain-map JPEG. It has no sky; its
banding-prone area is the smooth dark wall gradient behind the people (fractions x 0.22-0.45, y 0.08-0.35 of the frame),
which is a harsher test than a bright sky for 8-bit quantisation.

Status: all steps done. **Step 5 was signed off by the owner on 2026-12-19: quality 90**, and the fix candidates
(per-photo peak and min boost, plus the 1/64 offsets patch) match Lightroom on a Pro Display XDR. See "Command line"
below and the end of this file.

## Summary for Tasks 3 and 5

**Since 2026-12-26 the quality and gain map size below are only for HDR files wider than 1600 px.** Smaller HDR files
add `-s 2 -q 80 -Q 80`, and SDR files are AVIF at every width: see `docs/decisions.md`, "HDR pipeline".

| What         | Value                                                                                                                                                                                                                                 |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Encoder      | `ultrahdr_app` from libultrahdr v2.0.2 **plus upstream fix 2472ff7a plus `scripts/patches/offsets-1-64.patch`** (offsets 1/64, as Lightroom), built with `-DUHDR_WRITE_XMP=ON` (see Step 1). The Homebrew bottle is not usable as is. |
| HDR source   | PNG, 16-bit RGB, **Display P3 primaries (not Rec. 2020)**, PQ transfer, full range                                                                                                                                                    |
| SDR source   | TIFF, 16-bit RGB, Display P3 ICC (sRGB transfer curve)                                                                                                                                                                                |
| sharp read   | `sharp(f).pipelineColourspace('rgb16').toColourspace('rgb16').keepIccProfile().resize({ width }).raw({ depth: 'ushort' })`                                                                                                            |
| HDR raw      | RGBA1010102 (`-a 5`), PQ (`-t 2`), P3 (`-C 1`), full range (`-R 1`)                                                                                                                                                                   |
| SDR raw      | RGBA8888 (`-b 3`), P3 (`-c 1`), 8-bit with TPDF dither                                                                                                                                                                                |
| Gain map     | full resolution (`-s 1`), multi-channel (`-M 1`), best-quality preset (`-D 1`), gamma 1 (default)                                                                                                                                     |
| Peak / boost | per photo: `-L PEAK -K PEAK/203 -k KMIN` (below), the same for every width of a photo                                                                                                                                                 |
| Quality      | `-q 90 -Q 90` (owner, 2026-12-19)                                                                                                                                                                                                     |

Command line (W x H the resized size; quality 90 for base and gain map):

```
ultrahdr_app -m 0 -p hdr.raw -y sdr.raw -a 5 -b 3 -w W -h H -C 1 -c 1 -t 2 -R 1 -s 1 -M 1 -D 1 -q 90 -Q 90 -k KMIN -K PEAK/203 -L PEAK -z out.jpg
```

Two values per photo, computed once (`scripts/process/scaling.ts`) and reused for every width, so all widths of a photo
share one gain-map scaling:

- `PEAK` = the HDR PNG's `XMP-hdr:CCVMaxLuminanceNits` (PNG iTXt, stored as `hdr_metadata:ccv_max_luminance_nits`); if
  the tag is missing, the measured peak of the full-resolution PNG in nits (silently: that is a normal input). A
  zlib-compressed iTXt chunk is decoded; a chunk that cannot be read (corrupt, unknown compression, a value that is not
  a number, a length past the end of the file) falls back the same way but prints a warning with the photo slug and the
  reason. Clamped to [203, 10000]. Sky photo 5898, night photo 10000. This is what Lightroom does: the capacity is the
  photo's own peak, not 10000.
- `KMIN` = `min(0.25, 0.01% quantile of (hdr + 1/64) / (sdr + 1/64))` over all samples and channels of the encoder's own
  inputs (RGBA1010102 PQ and the dithered RGBA8888) at the largest rendered width (<= 3840), in SDR-white units. Sky
  about 0.043, night 0.25. The sky's red channel goes to zero in the HDR rendition, so it must not be clamped by the old
  fixed 0.25 floor; the night wall needs the floor.
- The patch (`scripts/patches/offsets-1-64.patch`, applied by `scripts/build-ultrahdr.sh`) sets libultrahdr's offsets to
  1/64 in SDR-white units (stock: 1e-7), which bounds those ratios. `assertUltrahdrHealthy()` encodes a tiny image and
  fails if the written `hdrgm:OffsetSDR` is not 0.015625, so an unpatched binary is detected. Spike evidence:
  `docs/spikes/brightness.md`.

## Step 1: tools and build

```
brew install libultrahdr exiftool cmake
```

The libultrahdr 2.0.2 bottle ships `ultrahdr_app` (`/opt/homebrew/bin/ultrahdr_app`, "lib version: v2.0.2"), but it must
not be used for this pipeline:

1. **Colour bug on Apple Silicon with a Display P3 SDR intent.** In v2.0.2 the NEON RGBA8888 -> YCbCr path
   (`lib/src/dsp/arm/gainmapmath_neon.cpp`, `convert_raw_input_to_ycbcr_neon`) has the P3 and BT.2100 coefficient tables
   swapped, so a P3 SDR base is written with BT.2020 luma coefficients while every JPEG decoder reads BT.601. Upstream
   fixed it on 2026-09-09 in commit `2472ff7a` ("Fix ARM NEON wide-gamut color conversion"); no release contains it yet
   (latest tag v2.0.2, 2026-08-13). Evidence, saturated patches encoded at q100 with `-c 1`, base decoded by sharp
   (`node spikes/pipeline/neon-bug.mjs`):

   | Input RGB  | Homebrew 2.0.2 | Patched build |
   | ---------- | -------------- | ------------- |
   | 255,0,0    | 245,0,3        | 254,0,0       |
   | 0,255,0    | 9,255,10       | 0,255,1       |
   | 0,0,255    | 1,0,240        | 0,0,254       |
   | 37,149,233 | 42,147,228     | 37,149,233    |
   | 200,120,60 | 196,121,64     | 200,120,59    |

   On the photo (2560 wide, q90) the Homebrew build shifts the smooth wall by R +0.66, G -0.64, B -1.11 8-bit levels;
   the patched build gives exactly the same decoded base as a plain sharp/libjpeg q90 4:4:4 JPEG of the same RGB (R
   +0.26, G -0.24, B -0.02, which is ordinary JPEG error).

2. **No XMP.** The bottle writes only ISO 21496-1 metadata. Built with `UHDR_WRITE_XMP=ON` it writes both the XMP
   `hdrgm` + `GContainer` packets and the ISO 21496-1 APP2 block, like Lightroom does. That covers Chrome versions that
   read only the XMP form (the spec's "Chrome 116+"), and Task 5's test that looks for `hdrgm` in the file. Cost: XMP
   cannot carry per-channel values, so libultrahdr merges min/max boost across channels (measured fidelity unchanged:
   HDR error in the wall region 0.715 vs 0.746 10-bit codes without XMP).

Build (Apple Silicon, links Homebrew's `jpeg-turbo`, NEON intrinsics on; about one minute):

```
git clone https://github.com/google/libultrahdr.git src
cd src
git checkout v2.0.2            # e5f5a022fe96fc4dc2ee35c19f733a50df807abe
git cherry-pick -n 2472ff7a    # 2472ff7ad1f204f802495980c61b6a8c12fc1df0, applies cleanly
git apply scripts/patches/offsets-1-64.patch   # added 2026-12-19: Lightroom's 1/64 offsets (see Command line)
cd ..
cmake -S src -B out-xmp -G "Unix Makefiles" -DCMAKE_BUILD_TYPE=Release -DUHDR_BUILD_TESTS=OFF \
  -DUHDR_BUILD_EXAMPLES=ON -DUHDR_WRITE_XMP=ON -DCMAKE_PREFIX_PATH="$(brew --prefix jpeg-turbo)"
cmake --build out-xmp -j 8
# binary: out-xmp/ultrahdr_app (statically links libuhdr; dynamic deps: libjpeg.8.dylib, libc++, libSystem)
```

In the spike the binary lives in `spikes/pipeline/build/out-xmp/ultrahdr_app` and was not installed onto `PATH`. To put
it on `PATH` ahead of Homebrew's, e.g. `cmake --install out-xmp --prefix ~/.local` with `~/.local/bin` early in `PATH`,
or point the pipeline at it with an env var. Either way Task 5 should **self-test the binary once per run**: encode a
small pure-red P3 RGBA8888 patch with `-c 1`, decode the base with sharp, and fail with the build hint above if red
comes back below 250 (the buggy build gives 245). This guards against the Homebrew binary being picked up by accident.
When a libultrahdr release after 2.0.2 contains `2472ff7a`, the Homebrew bottle fixes problem 1 but still lacks XMP
(problem 2).

## Step 2: source encodings

`exiftool -a -G1 -s` on the PNG:

```
[PNG]           BitDepth                        : 16
[PNG]           ColorType                       : RGB
[PNG]           ProfileName                     : P3 PQ
[PNG-cICP]      ColorPrimaries                  : SMPTE EG 432-1
[PNG-cICP]      TransferCharacteristics         : SMPTE ST 2084, ITU BT.2100 PQ
[PNG-cICP]      MatrixCoefficients              : Identity matrix
[PNG-cICP]      VideoFullRangeFlag              : 1
[ICC_Profile]   ProfileDescription              : P3 PQ
[XMP-hdr]       CCVMaxLuminanceNits             : 10000.000359
[XMP-crs]       HDREditMode                     : 1
[XMP-crs]       HDRMaxValue                     : +8.00
```

So the HDR export is **Display P3 (P3-D65) primaries with PQ**, cICP (12, 16, 0, 1), not Rec. 2020 as the spec assumed.
This is the better case: HDR and SDR share a gamut, so libultrahdr does no gamut conversion (`useBaseColorSpace 1`). The
pipeline must pass `-C 1`, and should reject an HDR PNG that is not (12, 16, 0, 1) rather than guess. sharp's
`metadata()` does not report cICP, but the embedded ICC v4.2 profile carries a `cicp` tag with the same four bytes;
reading it from `metadata().icc` (tag table at offset 128, tag signature `cicp`, values at tag offset +8) gives
`[12, 16, 0, 1]`.

The TIFF: 16-bit RGB, Adobe Deflate, ICC "Display P3" (Apple, 2015), so sRGB transfer curve with P3 primaries.

sharp 0.35.6 (libvips 8.18.8) reads both files at 16 bits, but **only with the right options**. Compared sample by
sample with an independent decode (`ffmpeg -pix_fmt rgb48le`), 69,293,862 samples (`spikes/pipeline/probe-sharp.mjs`,
`probe-sharp2.mjs`):

| sharp pipeline, then `.raw({ depth: 'ushort' })`                        | differing samples | max diff                                                       |
| ----------------------------------------------------------------------- | ----------------- | -------------------------------------------------------------- |
| default                                                                 | 69,270,571        | 65280 (8-bit values in a 16-bit buffer, ICC-converted to sRGB) |
| `.keepIccProfile()`                                                     | 69,270,571        | 65280 (still 8-bit)                                            |
| `.toColourspace('rgb16')`                                               | 69,270,257        | 16227 (ICC-converted to sRGB, mangles PQ)                      |
| `.pipelineColourspace('rgb16').toColourspace('rgb16')`                  | 69,270,257        | 16227                                                          |
| `.toColourspace('rgb16').keepIccProfile()`                              | 0                 | 0                                                              |
| `.pipelineColourspace('rgb16').toColourspace('rgb16').keepIccProfile()` | 0                 | 0                                                              |

The TIFF behaves the same (max diff 229 when the ICC transform runs, 0 with `keepIccProfile()`). `keepIccProfile()` is
what stops the colour conversion; `toColourspace('rgb16')` is what keeps 16 bits. Use the last row (explicit pipeline
colourspace too). With `.resize({ width: 2560 })` added, the output is identical (0 differing samples) to resizing the
exact raw buffer given to sharp as a `Uint16Array` (raw input has no ICC, so nothing can be converted): resizing does no
colour conversion. The resize runs in the encoded domain (PQ for HDR, sRGB curve for SDR), with sharp's default lanczos3
kernel, the same for both renditions.

The raw output is native-endian 16-bit (little-endian on Apple Silicon), RGB interleaved, rows top to bottom, no
padding: `new Uint16Array(data.buffer, data.byteOffset, data.length / 2)`. (That view needs an even `byteOffset`; it was
even in every run, but copy the buffer if it is ever odd.)

## Step 3: Lightroom's gain-map parameters

`exiftool -XMP-hdrgm:all` on the JPEG itself only shows `Version 1.0`; the parameters are in the gain-map image's XMP:
`exiftool -b -MPImage2 ref.jpg > gm.jpg && exiftool -XMP-hdrgm:all gm.jpg`:

```
BaseRenditionIsHDR : False
HDRCapacityMin     : 0
HDRCapacityMax     : 5.622375
OffsetSDR          : 0.015625
OffsetHDR          : 0.015625
GainMapMin         : -1.646271, -1.027008, -1.012268
GainMapMax         : 5.235992, 6.614105, 6.621704
Gamma              : 0.559411, 0.426004, 0.43343
```

In linear terms (`ultrahdr_app -m 1 -P -j ref.jpg`): max content boost 37.7 / 98.0 / 98.5, min content boost 0.319 /
0.491 / 0.496, hdrCapacityMax 49.2611. Lightroom's JPEG: 4:4:4 chroma, Display P3 ICC, ISO 21496-1 and XMP metadata,
full-resolution 3-channel gain map, 19.2 MB at 3903x5918.

`HDRCapacityMax` 5.622375 stops = 49.2611 = 10000 / 203: Lightroom maps SDR white to 203 nits and the HDR ceiling to
PQ's 10000 nits, which is exactly libultrahdr's convention for PQ input (`kSdrWhiteNits` 203, PQ peak 10000).

## Spike 4: do the exports agree with each other?

`node spikes/pipeline/analyze-ref.mjs`:

- **SDR TIFF vs Lightroom JPEG's SDR base**: mean absolute difference 0.73 / 0.63 / 0.81 8-bit levels (R/G/B), max 7.5,
  2.9% of samples more than 2 levels apart - JPEG error only. The TIFF is the same SDR rendition as Lightroom's gain-map
  base, i.e. it uses the Basic panel's SDR Rendition settings (`SDRBrightness -64`, `SDRContrast -38`,
  `SDRHighlights +100`, ... are in its XMP).
- **HDR PNG vs Lightroom JPEG decoded at full boost** (`ultrahdr_app -m 1 -o 2 -O 5`, PQ): mean absolute difference 2.95
  10-bit PQ codes, 75% of samples within 3 codes; both peak at exactly 10000 nits.

## Step 4: encoding one width by hand

Script: `spikes/pipeline/encode.mjs` (resize with sharp, pack, run `ultrahdr_app`).

### HDR raw: RGBA1010102, PQ, full range

One little-endian `uint32` per pixel, rows top to bottom, no padding (stride = width), `width * height * 4` bytes:

```
bits  0-9   R  (10-bit PQ code, 0..1023)
bits 10-19  G
bits 20-29  B
bits 30-31  A  (3)
v10 = Math.round(v16 * 1023 / 65535)        // full range, no dither
word = (R | G << 10 | B << 20 | 3 * 2 ** 30) >>> 0   // then buf.writeUInt32LE(word, i * 4)
```

Flags: `-a 5 -t 2 -C 1 -R 1`. `-R` is ignored for RGBA1010102 (output md5-identical with `-R 0`, `-R 1` or omitted); it
is passed to state the intent. Why not P010 or half float: P010 is YUV and would need our own matrix and chroma
subsampling; RGBAF16 needs our own PQ-to-linear conversion and a scale convention. 10-bit PQ is not the precision
bottleneck: the 8-bit gain map is (see `-k` below).

### SDR raw: RGBA8888, Display P3, dithered

Bytes R, G, B, A per pixel (A = 255), rows top to bottom, no padding, `width * height * 4` bytes. Flags `-b 3 -c 1`; the
transfer is implicitly sRGB, which is Display P3's curve. 16 to 8 bits:
`v8 = clamp(round(v16 / 257 + (u1 - u2)), 0, 255)`, `u1`, `u2` uniform in [0, 1) from a seeded PRNG (TPDF, +-1 LSB).
libultrahdr converts it to YCbCr 4:4:4 itself (base JPEG is 4:4:4, like Lightroom's).

### Gain map and quality flags

- `-s 1`: gain map at full resolution (spec). `-M 1`: 3-channel gain map, as Lightroom. `-D 1`: best-quality preset; it
  is the two-pass path that derives min/max boost from the data, and the only one where `-k`/`-K` act (the real-time
  preset hardcodes min boost 1 and max boost = peak / 203).
- `-G`: left at 1.0. Lightroom uses about 0.43-0.56, but `-G 0.5` measured worse here (wall-region HDR error 0.838 vs
  0.741 10-bit codes at q90).
- `-q Q -Q Q`: same quality for base and gain map; Q is the owner's choice (Step 5).

### Peak brightness and boost (matching Lightroom)

- (Superseded by "Command line" above: `-L`, `-K` and `-k` are per photo now; the reasoning below holds for a photo
  peaking at 10000.) `-L 10000`: `hdrCapacityMax` = 10000 / 203 = 49.2611, identical to Lightroom's. It is also
  libultrahdr's default for PQ (output md5-identical without it); passing it pins the value. A browser on a display with
  headroom H applies the weight log2(H) / log2(49.26), so with equal capacity values our file and Lightroom's ramp up
  the same way.
- `-k 0.25` (min content boost floor, -2 stops): without it libultrahdr's min boost comes out at 5e-5 / 0.044 / 0.024
  (about -14 stops), because its offsets are 1e-7 and a handful of near-black pixels have huge ratios. That spreads the
  8-bit gain map over about 20 stops (5.5% brightness per code) and measurably hurt the smooth wall in the HDR
  rendition: error 1.18 -> 0.75 10-bit codes at q90 with the floor. Only 0.003% of samples have an HDR/SDR ratio below
  0.25. 0.25 sits just below Lightroom's own minimum for this photo (0.32), so it never clamps where Lightroom would
  not; 0.32 and 0.5 measured the same (0.741, 0.762).
- No `-K`: `-K` can only lower the data-derived maximum. The data gives 43.8 / 49.7 / 49.7, i.e. the PQ ceiling over SDR
  white. Lightroom's 98x is headroom the PNG's pixels never use: Lightroom's own JPEG decodes to the same 10000-nit peak
  as the PNG.

Encoding time with the patched build: about 150 ms at 2560 wide, 350 ms at 3840. Odd sizes work (3903x5918 and 2561x3883
encoded fine).

### Output metadata

Primary image: JFIF, ICC "Display P3 Gamut with sRGB Transfer" (libultrahdr's own profile), MPF, ISO 21496-1 APP2, XMP
with only `hdrgm:Version` and the `GContainer` directory. Gain-map image: XMP `hdrgm` parameters, ISO 21496-1 APP2. No
EXIF, IPTC or GPS: libultrahdr never copies them (nothing is passed with `-x`), so nothing needs stripping.

## Objective banding and fidelity check

`node spikes/pipeline/analyze-candidate.mjs <file>` compares each file with the sources resized to its width, in the
smooth wall region. "SDR low-pass error" is the RMS difference, in 8-bit levels, between a 13x13 box blur of the decoded
SDR base and of the 16-bit SDR source, after removing the region's constant bias: plateaus and steps (banding) show up
there; per-pixel noise does not. "HDR region" is the same on the G channel of the HDR rendition decoded at full boost,
in 10-bit PQ codes. "HDR all" is the per-pixel RMS over the whole image.

| File (2560x3882)                                  | Bytes      | SDR low-pass R / G / B | HDR region | HDR all |
| ------------------------------------------------- | ---------- | ---------------------- | ---------- | ------- |
| Lightroom JPEG resized (sharp `keepGainMap`, q95) | 4,943,693  | 0.30 / 0.33 / 0.49     | 0.49       | 7.83    |
| candidate q85                                     | 2,372,095  | 0.41 / 0.38 / 0.56     | 0.85       | 12.58   |
| candidate q90                                     | 3,330,919  | 0.41 / 0.43 / 0.55     | 0.72       | 11.50   |
| candidate q95                                     | 5,892,767  | 0.30 / 0.34 / 0.43     | 0.52       | 9.57    |
| (q100 with `-k 0.32`, no XMP, for scale)          | 22,373,012 | 0.18 / 0.14 / 0.24     | 0.28       | 5.15    |
| (Lightroom JPEG at full res, for scale)           | 19,231,665 | 0.21 / 0.20 / 0.31     | 0.29       | 5.01    |

Findings:

- The SDR raw after dithering has a low-pass error of 0.04 levels; undithered rounding gives 0.02. This photo's own
  noise already dithers the 16-to-8-bit step, so here **the banding risk is JPEG's DCT quantisation, not the 8-bit
  conversion**. A plain sharp q90 4:4:4 JPEG of the same SDR raw scores exactly the same as the candidate's base. The
  dither is still worth keeping for clean, low-noise gradients (bright skies); it cost about 5% in file size here.
- q95 matches the resized Lightroom reference on the banding measures (SDR low-pass, HDR region) and beats it in
  highlights (bias above 203 nits -0.5 to -0.7 codes vs -2.3 to -3.0). Its per-pixel HDR error is higher (9.6 vs 7.8
  codes), which is fine grain lost to compression, not banding. q90 sits between q85 and q95.
- Brightness: decoded HDR bias against the PQ source stays within about 1 code everywhere from 1 nit to 10000 nits
  (`node spikes/pipeline/hdr-breakdown.mjs <file>`), and the peak matches. Brightness should not be the issue; what the
  eye has to judge is banding and texture.
- This is a noisy night photo, so its files are large. Quality should be judged on more photos than this one, in
  particular a clean sky (spec: "tuned against a test set of the owner's most banding-prone photos").

## Step 5: owner check (signed off 2026-12-19)

**Signed off by the owner on 2026-12-19: quality 90 (`-q 90 -Q 90`). The fix candidates (keys 5 and 6: per-photo peak,
min boost, 1/64 offsets) bring the facade and sky back to match Lightroom's file (key 1) on a Pro Display XDR.**

What was compared. Files in `spikes/pipeline/out/` (gitignored), all 2560 wide:

1. `reference-lightroom-2560.jpg` - Lightroom's own gain-map JPEG, resized with sharp `keepGainMap()` (q95)
2. `candidate-2560-q85.jpg`
3. `candidate-2560-q90.jpg`
4. `candidate-2560-q95.jpg`

How to compare: on the HDR display, open `spikes/pipeline/compare.html` (straight from disk) in Chrome and in Safari,
full screen. Keys 1-4 switch images, left/right cycle, `h` hides the label. Also compare with the photo in Lightroom's
HDR view. Look at:

- brightness of the highlights (the light strip, the lit hands) against the reference and Lightroom;
- the dark wall gradient (upper middle): steps or blotches that are not in the reference;
- grain and texture in the dark areas.

Pick the lowest quality that passes in both browsers. To record: chosen Q (base and gain map), browsers and versions,
display, and the owner's sign-off. If no HDR shows in one browser, report it: the gain-map metadata form is then the
suspect, not quality.
