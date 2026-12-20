# HDR brightness cap and colour vs Lightroom - findings

> The scripts, builds and renders this refers to under `spikes/` were throwaway and were deleted on 2026-12-20. The
> commands are a record, not something to rerun; the production code is in `scripts/process/`. The offsets patch now
> lives at `scripts/patches/offsets-1-64.patch`.

Date: 2026-12-19. Photos: `_DSC2453` (sky, lit wrapped facade on the left) and `_DSC0169` (night interior).

Units: linear light in units of SDR white, printed as "nits@203" (x 203, the doc's SDR white). On a real display SDR
white is the display's SDR level (about 500 nits on a Pro Display XDR at full brightness), so read the numbers as
ratios. PQ source decoded to nits with the ST 2084 EOTF (`lib.mjs pqToNits`).

## Tool

`spikes/pipeline/render-sim.mjs` decodes a gain-map JPEG (base via its ICC, gain map from `MPImage2`, metadata from
`ultrahdr_app -P`) and renders it the way Chrome and Safari do (ISO 21496-1 / Adobe formula): weight
`w = clamp(log2(H) / log2(hdrCapacityMax), 0, 1)`,
`out = (base + offSdr) * 2^(w * lerp(min, max, code^(1/gamma))) - offHdr`, then clips at the display headroom H. It
reports mean luminance, median, mean of the brightest 0.1%, R/G and B/G (linear mean), CIE xy of the mean and per-pixel
mean CIELAB a*/b* (a* < 0 is greener), per region. H = 3.2 is the Pro Display XDR at maximum brightness (1600 nits peak
/ about 500 nits SDR white); H = 8 a dimmer setting; "full" = H at or above the file's capacity.

```
H=3.2,8,full node render-sim.mjs '_DSC2453-DxO_DeepPRIME XD2s' 'input/_DSC2453-DxO_DeepPRIME XD2s.jpg' out/candidate-2560-q95-sky.jpg out/candidate-2560-q95-sky-fix.jpg ...
```

Regions: sky photo facade x 0.05-0.30, y 0.44-0.66; sky x 0.2-0.8, y 0.05-0.30. Night photo wall x 0.22-0.45, y
0.08-0.35 (the doc's region).

`lib.mjs` now takes `PHOTO` and `REGION` env vars (defaults unchanged), so `analyze-candidate.mjs` and
`hdr-breakdown.mjs` work on the sky photo too.

## 1. Metadata: Lightroom vs ours (sky photo)

`exiftool -b -MPImage2 f.jpg | exiftool -XMP-hdrgm:all -` and `ultrahdr_app -m 1 -P -j f.jpg`:

|                                 | Lightroom original       | ours (current q95)                 | ours (fix q95)  |
| ------------------------------- | ------------------------ | ---------------------------------- | --------------- |
| HDRCapacityMax (stops / linear) | **4.848 / 28.80**        | **5.622 / 49.26**                  | 4.861 / 29.05   |
| GainMapMax (stops, R/G/B)       | 4.774 / 4.799 / 4.838    | 6.436 (merged)                     | 4.860 (merged)  |
| GainMapMin (stops, R/G/B)       | -4.000 / -0.717 / -0.703 | -2.000 (merged, the -k 0.25 floor) | -4.540 (merged) |
| Gamma                           | 0.856 / 0.543 / 0.674    | 1                                  | 1               |
| OffsetSDR / OffsetHDR           | 0.015625                 | 1e-7                               | 0.015625        |

Our maximum boost is not lower: it is higher (86.6x vs 27-29x). What differs is HDRCapacityMax. Lightroom sets it to
this photo's own peak (28.80 x 203 = 5847 nits; the PNG's `XMP-hdr:CCVMaxLuminanceNits` is 5898, the measured
full-resolution peak 6137). We pass `-L 10000`, which always gives 49.26. For the night photo the source peaks at 10000
nits, so there the two agree (49.26), and that is why the doc's measurement found no difference.

## 2. Cause of the brightness cap

Browsers scale the gain by `w = log2(H) / log2(hdrCapacityMax)`. With the same H, our larger capacity value gives a
smaller weight: at H = 3.2, w = 0.298 (ours) vs 0.346 (Lightroom); at H = 8, 0.534 vs 0.619. Every highlight gets about
14% fewer stops of boost. At full headroom the two files are the same (the gain map holds the full boost). Nothing clips
the boost: not -k, -K, the 8-bit range, gain-map gamma, downscaling (`-s 1`) or multichannel.

Sky photo, facade region, rendered (nits@203):

|                           | H = 3.2: mean / top 0.1%   | H = 8: mean / top 0.1%       | full: mean / top 0.1% |
| ------------------------- | -------------------------- | ---------------------------- | --------------------- |
| source PNG (clipped at H) | 391 / 650                  | 588 / 1624                   | 663 / 4559            |
| Lightroom original        | 216 / 583                  | 337 / 1332                   | 663 / 4233            |
| ours current q95          | **200 / 508** (-7% / -13%) | **293 / 1050** (-13% / -21%) | 667 / 4456            |
| ours fix q95              | 216 / 588                  | 337 / 1355                   | 667 / 4398            |
| ours fix q90              | 216 / 586                  | 337 / 1350                   | 666 / 4376            |

The whole frame behaves the same way (brightest 0.1% at H = 3.2: Lightroom 550, current 479, fix 550).

Point 4 of the brief: the source PNG clipped at H is brighter than both files (391 vs 216 at H = 3.2), but that is how
gain maps adapt to headroom. They interpolate in log space; they do not clip. Lightroom's own file does the same. At
full headroom, Lightroom, the source and our gain map all reconstruct about 663 nits@203 on the facade. So no ISO/Ultra
HDR limit applies at our settings: the only difference was the capacity value.

`-L` alone changes nothing but metadata. `-L 5898` with the old flags gives a byte-identical size (4,442,783) and fixes
the facade by itself (216 / 585 at H = 3.2).

## 3. The "green cast"

Measured as mean colour, separately for the SDR base and for the HDR rendering:

- **SDR base**: identical. Ours vs Lightroom's base, sky photo: facade xy 0.3231,0.3415 vs 0.3231,0.3413, sky a*/b*
  -7.09/-42.30 vs -7.11/-42.31. Night wall a* -3.70 vs -3.89. That is JPEG error only; our base is the same SDR
  rendition.
- **ICC profile**: ruled out. libultrahdr's "Display P3 Gamut with sRGB Transfer" and Apple's "Display P3" have the same
  primaries to 3e-4 (red 0.51511/0.24118 vs 0.51512/0.2412, and so on) and the same white.
- **HDR rendering, sky photo**: the only real colour difference is in the deep-blue sky. The HDR PNG's sky sits on the
  P3 gamut edge with red = 0 (R/G 0.0085), while the SDR sky has R/G 0.38. 41% of the image's red samples have an
  HDR/SDR ratio below 0.25 (`gain-stats`-style count). Our `-k 0.25` floor, with libultrahdr's 1e-7 offsets, clamps all
  of them, so our HDR sky carries 6x too much red (R/G 0.0517 at full, Lightroom and the source 0.0086). At H = 3.2 the
  sky is a*/b* -9.38/-55.86 (ours) vs -12.50/-58.94 (Lightroom): about 4 dE less cyan and less blue, a slightly greyer,
  more violet sky. The lower capacity weight adds to it. Facade and night photo differ by 0.2-0.3 dE at most.
- **No mean green shift was measured anywhere.** Ours is slightly less green than Lightroom, not more: sky photo, whole
  frame at H = 3.2, a* -5.67 vs -7.13; night photo, whole frame, -2.84 vs -3.02.
- **The compare page's key 1 is not Lightroom's file.** `out/reference-lightroom-2560-sky.jpg` carries an "sRGB Gamut
  with sRGB Transfer" ICC. The resize converted the base to sRGB and clipped the P3 sky: SDR sky a*/b* -8.91/-39.63 vs
  the original's -7.11/-42.31, xy y +0.006. That is greener and less blue than the real Lightroom file. Its gain map was
  kept unchanged but is now applied in the wrong colour space (HDR "all" error 15.25 codes vs about 7.8 for the night
  reference). The night reference kept Display P3. If the cast was judged against key 1 on the sky page, the reference
  itself is off. Regenerate it with the ICC kept (`keepIccProfile()`) before judging colour there.

So the colour difference we can measure (sky saturation) has a different cause from the brightness cap: the `-k` floor
combined with libultrahdr's near-zero offsets. The fix below addresses both.

## 4. Fix

### Encoder patch: Lightroom's offsets (1/64)

libultrahdr computes gains in nits with offsets of 1e-7 and writes 1e-7 to the metadata. So a channel that goes to zero
in the HDR rendition (the sky's red) needs an extreme minimum boost. The `-k` floor that keeps near-black outliers from
wasting the 8-bit range then clamps that channel. ISO 21496-1 and Lightroom use offsets of 1/64 (in SDR-white units),
which keep these ratios bounded. Patch: `spikes/pipeline/offsets-1-64.patch` (2 lines, applies on top of v2.0.2 +
2472ff7a; dry-run checked). It sets `kHdrOffset = kSdrOffset = 1/64` and scales them by `kSdrWhiteNits` in
`computeGain`, because that function receives nits while the metadata offsets are in SDR-white units. The decoder
already reads the offsets from the metadata. Spike binary: `spikes/pipeline/build/out-off64/ultrahdr_app` (source copy
in `build/src-off64`).

### Flags

Old (all photos):

```
ultrahdr_app -m 0 -p hdr.raw -y sdr.raw -a 5 -b 3 -w W -h H -C 1 -c 1 -t 2 -R 1 -s 1 -M 1 -D 1 -q Q -Q Q -k 0.25 -L 10000 -z out.jpg
```

New (patched binary, per photo values):

```
ultrahdr_app -m 0 -p hdr.raw -y sdr.raw -a 5 -b 3 -w W -h H -C 1 -c 1 -t 2 -R 1 -s 1 -M 1 -D 1 -q Q -Q Q -k KMIN -K PEAK/203 -L PEAK -z out.jpg
```

- `PEAK` = the source's content peak in nits, clamped to [203, 10000]: the PNG's `XMP-hdr:CCVMaxLuminanceNits`, or the
  measured full-resolution peak if that tag is missing. This is what Lightroom does. Sky 5898, night 10000.
- `-K PEAK/203`: maximum boost = capacity, as in Lightroom's file (27-29x). It keeps the merged 8-bit range from being
  spent on boosts the capacity never shows. Sky 29.05 (the data gave 41.0); night 49.26 (no effect, the data gave 48.9).
- `KMIN = min(0.25, 0.01th percentile of (hdr + 1/64) / (sdr + 1/64))` over all samples and channels, computed on the
  resized linear inputs (`spikes/pipeline/ratio-quantile.mjs`). Sky 0.043, night 0.25 (its percentile is 0.885, so the
  old floor stays). The night wall needs the floor; the sky's red channel must not get it.

Exact commands used:

```
UHDR=build/out-off64/ultrahdr_app PHOTO='_DSC2453-DxO_DeepPRIME XD2s' TAG=-sky-fix node encode.mjs 2560 95 95 -k 0.043 -K 29.05 -L 5898
UHDR=build/out-off64/ultrahdr_app PHOTO='_DSC2453-DxO_DeepPRIME XD2s' TAG=-sky-fix node encode.mjs 2560 90 90 -k 0.043 -K 29.05 -L 5898
UHDR=build/out-off64/ultrahdr_app TAG=-fix node encode.mjs 2560 95 95 -k 0.25 -K 49.26 -L 10000
```

Metadata form is unchanged: XMP `hdrgm` (OffsetSDR/HDR 0.015625, HDRCapacityMax 4.86067) plus the ISO 21496-1 block,
Display P3 ICC, so the Chrome/Safari compatibility the spike established still holds.

## 5. Before / after

### Sky photo (2560x3364). Banding region = sky x 0.2-0.8, y 0.05-0.30

`PHOTO='_DSC2453-DxO_DeepPRIME XD2s' REGION='{"x0":0.2,"x1":0.8,"y0":0.05,"y1":0.3}' node analyze-candidate.mjs f`

| File                                     | Bytes         | SDR low-pass R/G/B    | HDR all (10-bit PQ RMS) | HDR sky region G |
| ---------------------------------------- | ------------- | --------------------- | ----------------------- | ---------------- |
| Lightroom resized ref (sRGB base, see 3) | 4,959,877     | 0.887 / 0.232 / 0.154 | 15.25                   | 0.475            |
| current q90                              | 2,879,848     | 0.493 / 0.291 / 0.377 | 109.48                  | 1.029            |
| **fix q90**                              | **2,806,722** | 0.493 / 0.291 / 0.377 | **10.38**               | 1.109            |
| current q95                              | 4,442,783     | 0.342 / 0.209 / 0.260 | 109.41                  | 0.897            |
| **fix q95**                              | **4,365,646** | 0.342 / 0.209 / 0.260 | **9.58**                | 0.882            |

The SDR base is bit-identical. "HDR all" fell from 109 to under 10: the 109 was the sky's red channel. Colour vs
Lightroom original:

| sky region a* / b* | H = 3.2         | H = 8          | full           |
| ------------------ | --------------- | -------------- | -------------- |
| Lightroom original | -12.50 / -58.94 | -9.98 / -72.06 | -0.99 / -92.09 |
| current q95        | -9.38 / -55.86  | -7.94 / -67.07 | 1.36 / -91.78  |
| fix q95            | -12.47 / -58.89 | -9.97 / -71.97 | -0.94 / -92.07 |

### Night photo (2560x3882), wall region

| File                  | Bytes                | SDR low-pass R/G/B    | HDR all  | HDR wall G (bias) |
| --------------------- | -------------------- | --------------------- | -------- | ----------------- |
| Lightroom resized ref | 4,943,693            | 0.295 / 0.333 / 0.487 | 7.83     | 0.493 (-0.42)     |
| current q95           | 5,892,767            | 0.297 / 0.335 / 0.426 | 9.57     | 0.517 (-0.52)     |
| **fix q95**           | **5,004,922** (-15%) | 0.297 / 0.335 / 0.426 | **7.83** | **0.474** (-0.39) |

`hdr-breakdown.mjs`: per-band RMS falls in every band (0-1 nits 22.1 -> 15.9, 1-10 nits 7.4 -> 6.6, 1000-10000 nits 7.0
-> 6.8); bias stays within 1 code (at most +0.8). Rendered brightness is unchanged, because the capacity stays 49.26:
whole-frame brightest 0.1% at H = 3.2 is 345 (current), 346 (fix), 344 (Lightroom). Not a regression.

## Trade-offs and open points

- Needs a second source patch on libultrahdr (offsets), on top of the NEON fix. The pipeline's self-test could also
  check that `-P` reports `offsetSdr 0.015625`.
- The pipeline must compute two values per photo: the peak (from the PNG's XMP, or measured) and the 0.01% ratio
  percentile for `-k`.
- Sky q90: the HDR sky-region low-pass error is 1.109 vs 1.029 (+0.08 code). The sky's red channel needs a merged gain
  range of 9.4 stops (vs 8.4). That is the price of correct sky colour while libultrahdr's XMP writer merges min/max
  across channels; q95 is not affected (0.882 vs 0.897). Lightroom keeps per-channel min/max/gamma in XMP; libultrahdr
  could too, but that is a larger patch.
- Night wall mean colour at full headroom moves by about 0.7 dE (b* -15.61 -> -16.32, source -15.74); 0.2 dE at H = 3.2.
  That is within the sub-code bias above.
- The "green cast" is not reproduced by mean-colour measurement in either photo. The measurable sky difference is fixed.
  If the owner still sees a cast, compare against the original Lightroom JPEG (or a reference resized with the ICC
  kept), not the current sky key 1.
- Owner check: `compare-sky.html` keys 5 (fix q90) and 6 (fix q95); `compare.html` key 5 (fix q95).
