# vancura.photos Rebuild Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A static Astro photography site on Cloudflare with an HDR gain-map image pipeline that runs on the owner's
Mac.

**Architecture:** A local Node CLI (`pnpm run process`) turns `photos/<slug>/` folders (HDR PNG + SDR TIFF, or SDR only,
plus `photo.yaml`) into gain-map JPEGs at a fixed width ladder, uploads them to R2, and writes `manifest.json`. The
Astro build joins `photo.yaml` + `manifest.json` into pre-rendered pages plus a `/photos.json` index. One client-side
app (viewer + grid + router) takes over after load and moves between views with the History API.

**Tech Stack:** Astro 5 (static output), TypeScript strict, pnpm, zod, yaml, sharp, libultrahdr (`ultrahdr_app` CLI),
exifr, thumbhash, justified-layout, @aws-sdk/client-s3 (R2), @astrojs/rss, @astrojs/sitemap, Vitest, Playwright,
wrangler (Workers static assets).

**Spec:** `docs/design.md` (approved 2026-12-19). Read it before any task.

## Global Constraints

- Repo location: the owner picks it when execution starts. All paths below are relative to the repo root.
- pnpm only. TypeScript `strict: true`, no `any`, no `!` non-null assertions, `import type` for type-only imports.
- No emoji anywhere. Use a plain hyphen-minus for dashes and ranges, never en or em dashes (also in UI copy).
- Commits: the owner commits manually. Each task's last step stages the files and proposes a conventional commit message
  (`<type>(<scope>): <description>`, lowercase, no period); do not run `git commit`.
- Width ladder: `[480, 960, 1600, 2560, 3840]`; never upscale.
- Output filenames: `<slug>-<w>-<hash8>.jpg`, OG: `<slug>-og-<hash8>.jpg`, `hash8` = first 8 hex chars of sha256 of the
  encoded file. Image origin: `https://img.vancura.photos/`.
- Served files carry only the ICC profile (Display P3) and gain-map metadata: no EXIF, XMP or GPS.
- Source files (`hdr.png`, `sdr.tif`, `sdr.jpg`) are gitignored and never uploaded.
- Fill/fit toggle: 300 ms. `prefers-reduced-motion: reduce` makes every animation instant.
- Edge zones: outer 20% of the viewer width on each side.
- Grid target row height: 240 px when viewport width >= 640 px, else 160 px. Gap: 4 px.
- Dates are `YYYY-MM-DD` strings in YAML and are displayed as `2 March 2024`
  (`Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })`).
- Page title: `<photo title> - vancura.photos`; list pages: `Photos - vancura.photos`, `Contact - vancura.photos`.

## Decisions made while planning (not in the spec)

- No wrap-around: the first and last photo stop navigation; the edge zone on that side does nothing and is not shown.
- Photo-to-grid when the photo was opened from the grid in this session calls `history.back()` instead of pushing, so
  Back never cycles grid -> photo -> grid.
- Fill-mode offset follows CSS `object-position` percent semantics: `x = (viewW - w) * focus[0]`,
  `y = (viewH - h) * focus[1]`. Static HTML uses `object-fit: cover; object-position: <fx*100>% <fy*100>%` and the
  client uses the same math, so nothing jumps when the client takes over.
- The client loads the photo index from a static `/photos.json` endpoint; each page pre-renders only its own photo.
- Same-date photos are ordered by slug ascending as a tie-break, everywhere (grid, viewer order, RSS, homepage).
- For a source narrower than 3840 px the ladder is every width below the source width plus the source width itself.
- Deploy target: Cloudflare Workers static assets (`wrangler deploy`), not Pages.

## Review Focus

1. A photo folder with Finder or Lightroom leftovers (`.DS_Store`, `*.xmp`, `Icon\r`) - expected: ignored, not an error.
   Tested in Task 4.
2. Extreme ratios (a 10:1 panorama, a 1:3 vertical) - expected: grid rows never exceed the container width; fit mode
   letterboxes on the correct axis. Tested in Tasks 9 and 12.
3. A source narrower than some ladder widths (including narrower than 480 px) - expected: no upscaling, ladder ends at
   the source width. Tested in Task 3.
4. YAML written by hand in slightly different shapes (`shutter: 2` as a number, missing optional fields, Czech
   diacritics in titles, `focus` omitted) - expected: accepted and rendered. Tested in Task 1.
5. Two photos with the same date - expected: one stable order everywhere. Tested in Task 1.

---

### Task 1: Project scaffold, content schemas and site loader

**Files:**

- Create: `package.json`, `tsconfig.json`, `astro.config.mjs`, `.gitignore`, `vitest.config.ts`, `albums.yaml` (`[]`),
  `manifest.json` (`{ "version": 1, "photos": [] }`)
- Create: `src/content/schema.ts`, `src/content/load.ts`
- Test: `tests/content/schema.test.ts`, `tests/content/load.test.ts`, fixtures in `tests/fixtures/site/`

**Interfaces:**

- Produces (in `src/content/schema.ts`):
  - `PhotoMetaSchema` (zod, `.strict()`): `title: string(min 1)`, `date: string` matching `/^\d{4}-\d{2}-\d{2}$/`,
    `alt: string` (may be empty here), `blurb?: string`, `focus: [number 0..1, number 0..1]` default `[0.5, 0.5]`,
    `camera?: string`, `lens?: string`, `shutter?: string` (accepts a number and converts it to string),
    `aperture?: number > 0`, `iso?: int > 0`, `exposure_comp?: number`, `draft: boolean` default `false`.
  - `type PhotoMeta = z.infer<typeof PhotoMetaSchema>`
  - `ManifestEntrySchema`: `slug`, `width`, `height`, `hdr: boolean`, `thumbhash: string`,
    `sources: { w: number; url: string }[]`, `og: string`, `inputHash: string`.
  - `ManifestSchema`: `{ version: 1; photos: ManifestEntry[] }`.
  - `AlbumSchema`: `{ slug: string; title: string; cover: string; photos: string[] }`; `AlbumsSchema = AlbumSchema[]`;
    `type Album = z.infer<typeof AlbumSchema>`; `type ManifestEntry`, `type Manifest` likewise.
  - `SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/`
- Produces (in `src/content/load.ts`):
  - `type Photo = Omit<PhotoMeta, 'draft'> & ManifestEntry`
  - `class ContentError extends Error` (message always names the slug or file)
  - `loadSite(paths: { photosDir: string; manifestPath: string; albumsPath: string }): Promise<{ photos: Photo[]; albums: Album[] }>` -
    reads every `photos/*/photo.yaml`, drops drafts, joins with the manifest by slug, sorts by `date` descending then
    slug ascending. Throws `ContentError` for: empty `alt` on a non-draft photo, a non-draft photo with no manifest
    entry, a folder name not matching `SLUG_RE`, an album referencing an unknown or draft slug.
  - `sitePaths(): { photosDir; manifestPath; albumsPath }` - repo defaults, overridable by env `SITE_CONTENT_DIR` (used
    by e2e fixtures).

- [ ] **Step 1: Scaffold.** `pnpm create astro@latest` (empty template, TypeScript strictest), add `vitest`, `zod`,
      `yaml`. `.gitignore`: `node_modules`, `dist`, `.astro`, `.out`, `.env`, `photos/**/*.png`, `photos/**/*.tif`,
      `photos/**/*.tiff`, `photos/**/*.jpg`, `photos/**/*.jpeg`. Scripts: `test` = `vitest run`, `build` =
      `astro build`.

- [ ] **Step 2: Write the failing tests**

```ts
// tests/content/schema.test.ts
test('accepts minimal yaml and fills defaults', () => {
  const m = PhotoMetaSchema.parse({ title: 'Žižkov v mlze', date: '2023-11-02', alt: 'Fog' });
  expect(m.focus).toEqual([0.5, 0.5]);
  expect(m.draft).toBe(false);
});
test('shutter written as a number becomes a string', () => {
  expect(PhotoMetaSchema.parse({ title: 't', date: '2023-01-01', alt: 'a', shutter: 2 }).shutter).toBe('2');
});
test('rejects unknown keys and bad dates', () => {
  expect(() => PhotoMetaSchema.parse({ title: 't', date: '2023-1-1', alt: 'a' })).toThrow();
  expect(() => PhotoMetaSchema.parse({ title: 't', date: '2023-01-01', alt: 'a', gps: 1 })).toThrow();
});

// tests/content/load.test.ts  (fixture dir with photos a-photo, b-photo (same date), c-draft, manifest, albums)
test('drops drafts, sorts by date desc then slug asc', async () => {
  const { photos } = await loadSite(fixturePaths('ok'));
  expect(photos.map((p) => p.slug)).toEqual(['newest', 'a-photo', 'b-photo']);
});
test('empty alt on a published photo fails naming the slug', async () => {
  await expect(loadSite(fixturePaths('empty-alt'))).rejects.toThrow(/no-alt/);
});
test('published photo missing from manifest fails', async () => {
  await expect(loadSite(fixturePaths('not-processed'))).rejects.toThrow(/unprocessed/);
});
test('folder name with uppercase or spaces fails', async () => {
  await expect(loadSite(fixturePaths('bad-slug'))).rejects.toThrow(/Bad Slug/);
});
test('album referencing a draft fails', async () => {
  await expect(loadSite(fixturePaths('album-draft'))).rejects.toThrow(/c-draft/);
});
```

- [ ] **Step 3: Run** `pnpm run test` - expected: FAIL (modules missing).
- [ ] **Step 4: Implement** `schema.ts` and `load.ts` per the Interfaces block (`yaml` package `parse`, default YAML 1.2
      core schema so dates stay strings).
- [ ] **Step 5: Run** `pnpm run test` - expected: PASS.
- [ ] **Step 6: Stage and propose commit** - `feat(content): add photo schemas and site loader`

### Task 2: Pipeline spike (owner involvement, throwaway)

Settles spec spikes 3 and 4. Prerequisite from the owner: one real photo exported from Lightroom three ways - HDR 16-bit
PNG, SDR 16-bit TIFF (Display P3), and Lightroom's own HDR gain-map JPEG of the same photo - placed in
`spikes/pipeline/input/` (gitignored). Pick a photo with a sky or smooth gradient.

**Files:**

- Create: `docs/spikes/pipeline.md` (the outcome; committed)
- Create: `spikes/pipeline/*` (throwaway scripts; gitignored)

- [ ] **Step 1: Build libultrahdr** from https://github.com/google/libultrahdr with CMake, put `ultrahdr_app` on `PATH`.
      Record the exact build commands in `docs/spikes/pipeline.md`.
- [ ] **Step 2: Identify the PNG's encoding.** Record its transfer function and primaries (cICP chunk / ICC, via
      `exiftool -a -G1` and sharp `metadata()`), and whether sharp reads it at 16 bits.
- [ ] **Step 3: Read Lightroom's gain-map parameters** from the reference JPEG (`exiftool -XMP-hdrgm:all`):
      `GainMapMax`, `HDRCapacityMax`, `Gamma`, `BaseRenditionIsHDR`.
- [ ] **Step 4: Encode one width by hand** with `ultrahdr_app` API-1 (raw HDR + raw SDR) from sharp-resized 16-bit data.
      Record: HDR raw format and bit layout (RGBA1010102, P010 or RGBAF16), SDR raw format, gamut and transfer flags,
      quality flags, gain-map scale flag (full resolution), the flags that set peak brightness / max boost to match Step
      3, and the exact command line.
- [ ] **Step 5: Owner check.** Owner compares the result side by side with Lightroom's HDR view and Lightroom's JPEG, in
      Chrome and Safari on their HDR display: brightness matches, no banding. Iterate quality (start at 90) until it
      passes. Record the chosen values and the owner's sign-off.
- [ ] **Step 6: Stage and propose commit** - `docs(spikes): record gain-map pipeline parameters`

### Task 3: Pipeline pure helpers

**Files:**

- Create: `scripts/process/ladder.ts`, `scripts/process/dither.ts`, `scripts/process/pack.ts`,
  `scripts/process/names.ts`
- Test: `tests/process/ladder.test.ts`, `tests/process/dither.test.ts`, `tests/process/pack.test.ts`,
  `tests/process/names.test.ts`

**Interfaces:**

- Produces:
  - `WIDTH_LADDER = [480, 960, 1600, 2560, 3840] as const`
  - `ladderFor(sourceWidth: number): number[]`
  - `quantize16To8(data: Uint16Array, seed: number): Uint8Array` - dithered, deterministic for a seed.
  - `packHdrRaw(rgb16: Uint16Array, width: number, height: number): Buffer` - packs into the HDR raw format recorded in
    `docs/spikes/pipeline.md` (Task 2, Step 4).
  - `outputName(slug: string, width: number | 'og', bytes: Buffer): string` and `hash8(bytes: Buffer): string`.

- [ ] **Step 1: Write the failing tests**

```ts
test('ladder never upscales and ends at the source width', () => {
  expect(ladderFor(8192)).toEqual([480, 960, 1600, 2560, 3840]);
  expect(ladderFor(3000)).toEqual([480, 960, 1600, 2560, 3000]);
  expect(ladderFor(2560)).toEqual([480, 960, 1600, 2560]);
  expect(ladderFor(300)).toEqual([300]);
});

test('dithering keeps local means on a slow ramp (rounding does not)', () => {
  const n = 4096;
  const ramp = Uint16Array.from({ length: n }, (_, i) => Math.round(256 * 100 + (i / n) * 256 * 4)); // 4 levels
  const out = quantize16To8(ramp, 1);
  for (let s = 0; s + 64 <= n; s += 64) {
    const ideal = ramp.slice(s, s + 64).reduce((a, v) => a + v / 257, 0) / 64;
    const got = out.slice(s, s + 64).reduce((a, v) => a + v, 0) / 64;
    expect(Math.abs(got - ideal)).toBeLessThan(0.2);
  }
});
test('dithering is deterministic per seed', () => {
  const d = Uint16Array.from({ length: 256 }, (_, i) => i * 200);
  expect(quantize16To8(d, 7)).toEqual(quantize16To8(d, 7));
});

test('outputName uses the first 8 hex of sha256', () => {
  expect(outputName('a-b', 960, Buffer.from('x'))).toBe('a-b-960-2d711642.jpg');
  expect(outputName('a-b', 'og', Buffer.from('x'))).toBe('a-b-og-2d711642.jpg');
});
```

`pack.test.ts`: one pixel of known 16-bit values packed into the recorded layout, asserted bit by bit (write the
expected bytes from the layout in `docs/spikes/pipeline.md`).

- [ ] **Step 2: Run** `pnpm run test tests/process` - expected: FAIL.
- [ ] **Step 3: Implement.** Dither: any method that passes the mean test (seeded triangular-PDF noise of +-1 LSB before
      rounding is enough); seeded PRNG (mulberry32), no `Math.random`.
- [ ] **Step 4: Run** `pnpm run test tests/process` - expected: PASS.
- [ ] **Step 5: Stage and propose commit** - `feat(process): add ladder, dither, packing and naming helpers`

### Task 4: Scan photo folders and create sidecars

**Files:**

- Create: `scripts/process/scan.ts`, `scripts/process/exif.ts`, `scripts/process/sidecar.ts`
- Test: `tests/process/scan.test.ts`, `tests/process/sidecar.test.ts` (fixture folders built in a temp dir per test)

**Interfaces:**

- Consumes: `PhotoMetaSchema`, `SLUG_RE` (Task 1).
- Produces:
  - `type PhotoSource = { slug: string; dir: string; kind: 'hdr'; hdr: string; sdr: string } | { slug: string; dir: string; kind: 'sdr'; sdr: string }`
  - `scanPhotos(photosDir: string): Promise<{ sources: PhotoSource[]; errors: string[] }>` - valid folders: `hdr.png`
    - `sdr.tif` (kind `hdr`), or `sdr.tif` / `sdr.jpg` alone (kind `sdr`). Ignores dotfiles, `*.xmp`, `photo.yaml`,
      `Icon\r`. Any other combination (e.g. `hdr.png` without `sdr.tif`, both `sdr.tif` and `sdr.jpg`, unknown image
      files) produces an error string containing the slug.
  - `type ExifDefaults = Partial<Pick<PhotoMeta, 'date' | 'camera' | 'lens' | 'shutter' | 'aperture' | 'iso' | 'exposure_comp'>>`
  - `readExifDefaults(file: string): Promise<ExifDefaults>` - exifr with `pick` limited to `Make`, `Model`, `LensModel`,
    `ExposureTime`, `FNumber`, `ISO`, `ExposureCompensation`, `DateTimeOriginal`; never reads GPS. `ExposureTime < 1` ->
    `1/<round(1/t)>`, else `String(t)`. Camera = `Model`, prefixed with `Make` only when `Model` does not already start
    with it (case-insensitive).
  - `sidecarYaml(slug: string, exif: ExifDefaults): string` - `title: <slug>`, `date` (EXIF date or today), `alt: ""`,
    present EXIF fields, `draft: false`; parses with `PhotoMetaSchema`.
  - `ensureSidecar(source: PhotoSource): Promise<'created' | 'kept'>` - writes `photo.yaml` only when missing, reading
    EXIF from `sdr` first, then `hdr`.

- [ ] **Step 1: Write the failing tests**

```ts
test('ignores Finder and Lightroom leftovers', async () => {
  const dir = await makePhotos({ 'a-photo': ['hdr.png', 'sdr.tif', '.DS_Store', 'sdr.tif.xmp', 'Icon\r'] });
  const { sources, errors } = await scanPhotos(dir);
  expect(errors).toEqual([]);
  expect(sources).toMatchObject([{ slug: 'a-photo', kind: 'hdr' }]);
});
test('hdr without sdr is an error naming the folder', async () => {
  const { errors } = await scanPhotos(await makePhotos({ 'lonely-hdr': ['hdr.png'] }));
  expect(errors.join()).toMatch(/lonely-hdr/);
});
test('sdr-only folder is valid', async () => {
  const { sources } = await scanPhotos(await makePhotos({ 'c1-shot': ['sdr.jpg'] }));
  expect(sources).toMatchObject([{ slug: 'c1-shot', kind: 'sdr' }]);
});
test('sidecar never contains GPS and parses', () => {
  const y = sidecarYaml('x', { camera: 'GFX100 II', shutter: '1/250', aperture: 5.6, iso: 100, date: '2024-03-02' });
  expect(y).not.toMatch(/gps|latitude|longitude/i);
  expect(PhotoMetaSchema.parse(parse(y)).alt).toBe('');
});
test('existing photo.yaml is never overwritten', async () => {
  /* write custom yaml, ensureSidecar -> 'kept', bytes unchanged */
});
```

- [ ] **Step 2: Run** `pnpm run test tests/process` - expected: FAIL.
- [ ] **Step 3: Implement** per the Interfaces block (`exifr` package).
- [ ] **Step 4: Run** `pnpm run test tests/process` - expected: PASS.
- [ ] **Step 5: Stage and propose commit** - `feat(process): scan photo folders and create sidecars`

### Task 5: Render images (gain-map JPEGs, SDR JPEGs, OG image, thumbhash)

**Files:**

- Create: `scripts/process/render.ts`, `scripts/process/ultrahdr.ts`, `scripts/process/og.ts`,
  `scripts/process/thumbhash.ts`, `scripts/process/config.ts`
- Test: `tests/process/render.test.ts` (integration; synthetic 16-bit PNG/TIFF fixtures generated with sharp)

**Interfaces:**

- Consumes: `PhotoSource` (Task 4), `ladderFor`, `quantize16To8`, `packHdrRaw`, `outputName` (Task 3), `PhotoMeta` (Task
  1).
- Produces:
  - `config.ts`: `JPEG_QUALITY`, `GAINMAP_QUALITY`, and the peak/boost values and CLI flags recorded in
    `docs/spikes/pipeline.md`, as named constants.
  - `encodeGainMap(input: { hdr: Buffer; sdr: Uint8Array; width: number; height: number }): Promise<Buffer>` - runs
    `ultrahdr_app` with the recorded command line via temp files; throws with the tool's stderr on non-zero exit; fails
    fast with an install hint if `ultrahdr_app` is not on `PATH`.
  - `type RenderedFile = { name: string; width: number | 'og'; bytes: Buffer }`
  - `renderPhoto(source: PhotoSource, meta: PhotoMeta): Promise<{ files: RenderedFile[]; width: number; height: number; thumbhash: string }>` -
    for each `ladderFor(width)`: resize both renditions at 16 bits, `quantize16To8` the SDR (seed = width), HDR kind ->
    `encodeGainMap`, SDR kind -> sharp JPEG at `JPEG_QUALITY`; tag Display P3; strip all other metadata. OG: 1200x630
    SDR JPEG, cover-cropped with the Global Constraints focus math. Thumbhash: from the SDR rendition resized to fit
    100x100, base64.

- [ ] **Step 1: Write the failing tests**

```ts
test('hdr source yields every ladder width with a gain map, P3 ICC, no EXIF', async () => {
  const { files } = await renderPhoto(await fixtureHdrPair(3000, 2000), meta());
  const widths = files.filter((f) => f.width !== 'og').map((f) => f.width);
  expect(widths).toEqual([480, 960, 1600, 2560, 3000]);
  for (const f of files.filter((f) => f.width !== 'og')) {
    const m = await sharp(f.bytes).metadata();
    expect(m.width).toBe(f.width);
    expect(m.exif).toBeUndefined();
    expect(iccDescription(m.icc)).toMatch(/Display P3/);
    expect(f.bytes.includes(Buffer.from('hdrgm'))).toBe(true); // gain-map XMP namespace present
  }
});
test('sdr source yields plain JPEGs without gain map', async () => {
  /* same widths, no 'hdrgm' */
});
test('og is 1200x630 and has no gain map', async () => {
  /* metadata width/height, no 'hdrgm' */
});
test('no GPS bytes in any output', async () => {
  // fixture source carries GPS EXIF; assert no output contains 'GPS' as an EXIF tag (exifr.parse(out, { gps: true }) has no latitude)
});
```

- [ ] **Step 2: Run** `pnpm run test tests/process/render.test.ts` - expected: FAIL.
- [ ] **Step 3: Implement** per the Interfaces block.
- [ ] **Step 4: Run** the test - expected: PASS. Then render the real spike photo (Task 2) to `.out/` and have the owner
      confirm one width in Chrome and Safari still matches the Task 2 sign-off.
- [ ] **Step 5: Stage and propose commit** - `feat(process): render gain-map and sdr images`

### Task 6: Manifest, incremental runs, R2 upload and the CLI

**Files:**

- Create: `scripts/process/manifest.ts`, `scripts/process/upload.ts`, `scripts/process/index.ts`, `.env.example`
- Modify: `package.json` (script `process` = `tsx scripts/process/index.ts`)
- Test: `tests/process/manifest.test.ts`, `tests/process/upload.test.ts`

**Interfaces:**

- Consumes: Tasks 1, 3, 4, 5.
- Produces:
  - `PIPELINE_VERSION = 1` (bump to force a full re-render)
  - `inputHash(source: PhotoSource, meta: PhotoMeta): Promise<string>` - sha256 over source file bytes,
    `JSON.stringify(meta.focus)` and `PIPELINE_VERSION`.
  - `toEntry(slug, rendered, inputHash): ManifestEntry` - URLs = `https://img.vancura.photos/<name>`, `sources` sorted
    by `w`.
  - `staleNames(prev: Manifest, next: Manifest): string[]` - every file name referenced in `prev` and not in `next`.
  - `type ObjectStore = { put(name: string, bytes: Buffer): Promise<void>; remove(names: string[]): Promise<void> }`
  - `r2Store(env: NodeJS.ProcessEnv): ObjectStore` - S3 client on `https://<R2_ACCOUNT_ID>.r2.cloudflarestorage.com`,
    bucket `R2_BUCKET`; `put` sets `ContentType: image/jpeg` and `CacheControl: public, max-age=31536000, immutable`.
    Throws naming every missing variable among `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`.
  - CLI `pnpm run process [--no-upload]`: scan -> report scan errors and exit 1 if any -> `ensureSidecar` (print created
    ones) -> skip drafts -> skip photos whose `inputHash` matches the manifest -> render into `.out/` -> upload new
    files -> write `manifest.json` (photos sorted by slug, 2-space JSON) -> delete `staleNames`. Upload before manifest
    write; deletes last, so an interrupted run never leaves the manifest pointing at missing files.

- [ ] **Step 1: Write the failing tests**

```ts
test('unchanged input is skipped', async () => {
  /* run with a fake ObjectStore twice; second run puts nothing */
});
test('stale files are deleted after the manifest is written', async () => {
  // fake store records call order: ['put...', 'writeManifest', 'remove'] and removed names equal the old ones
});
test('marking a photo draft removes its files and entry', async () => {
  /* ... */
});
test('missing R2 env names every missing variable', () => {
  expect(() => r2Store({})).toThrow(/R2_ACCOUNT_ID.*R2_ACCESS_KEY_ID.*R2_SECRET_ACCESS_KEY.*R2_BUCKET/s);
});
test('staleNames', () => {
  expect(staleNames(m(['a-480-1.jpg', 'a-og-1.jpg']), m(['a-480-2.jpg', 'a-og-1.jpg']))).toEqual(['a-480-1.jpg']);
});
```

For the run-level tests, `index.ts` exports
`run(opts: { photosDir; manifestPath; outDir; store: ObjectStore | null; render?: typeof renderPhoto }): Promise<void>`
so tests inject a fake store and a fake renderer.

- [ ] **Step 2: Run** `pnpm run test tests/process` - expected: FAIL.
- [ ] **Step 3: Implement** per the Interfaces block.
- [ ] **Step 4: Run** `pnpm run test` - expected: PASS. Then `pnpm run process --no-upload` on the spike photo copied
      into `photos/` - expected: `.out/` has 6 files, `manifest.json` has one entry.
- [ ] **Step 5: Stage and propose commit** - `feat(process): add manifest, r2 upload and process cli`

### Task 7: Static pages, layout, RSS, sitemap, contact, 404

**Files:**

- Create: `src/layouts/Base.astro`, `src/pages/index.astro`, `src/pages/photos/index.astro`,
  `src/pages/photos/[slug].astro`, `src/pages/photos.json.ts`, `src/pages/rss.xml.ts`, `src/pages/contact.astro`,
  `src/pages/404.astro`, `src/components/PhotoView.astro`, `src/lib/text.ts`, `src/lib/client-photo.ts`,
  `src/styles/global.css`
- Modify: `astro.config.mjs` (`site: 'https://vancura.photos'`, `@astrojs/sitemap`, `trailingSlash: 'never'`)
- Test: `tests/lib/text.test.ts`, `e2e/pages.spec.ts`, `playwright.config.ts`, e2e fixture content in
  `tests/fixtures/e2e/` (3 photos incl. one panorama, fixture JPEGs served by routing `https://img.vancura.photos/**` in
  Playwright)

**Interfaces:**

- Consumes: `loadSite`, `sitePaths`, `Photo` (Task 1).
- Produces:
  - `src/lib/text.ts`: `formatDate(iso: string): string`; `cameraLines(p: Photo): string[]` (camera, lens, then one
    exposure line `1/250 s   f/5.6   ISO 100   -0.7 EV`, omitting missing parts and a 0 EV comp, empty lines dropped);
    `describe(p: Photo): string` (first sentence of the blurb with Markdown stripped, else `alt`).
  - `src/lib/client-photo.ts`:
    `type ClientPhoto = { slug; title; date; alt; blurbHtml?: string; camera: string[]; width; height; hdr; focus: [number, number]; thumbhash; sources: { w: number; url: string }[] }`
    and `toClientPhoto(p: Photo): ClientPhoto` (blurb rendered as inline Markdown to HTML at build time).
  - `/photos.json`: `ClientPhoto[]` in site order.
  - `PhotoView.astro`: the pre-rendered viewer markup for one photo: `<main data-view="photo" data-slug>` containing
    `<img>` with `srcset` from `sources`, `sizes="100vw"`, `alt`, `object-fit: cover`, `object-position` from focus,
    thumbhash data-URL as the background placeholder (decoded at build time with `thumbhash`'s `thumbHashToDataURL`),
    and the three panels (title + date, blurb, camera lines).
  - Pages: `/` renders `PhotoView` for `photos[0]` plus `<link rel="preload" as="image" imagesrcset imagesizes>`;
    `/photos/<slug>` renders `PhotoView` for that photo; `/photos` renders the grid shell (a minimal header with the
    site name and a Contact link, then tiles as `<a href="/photos/<slug>">` with placeholder sizes - layout comes in
    Task 12); `/contact` renders profile links and a mailto link assembled by a small inline script from data attributes
    (no address in the HTML source); `404` links to `/photos`.
  - `Base.astro` props `{ title: string; description: string; canonicalPath: string; ogImage?: string }`: sets
    `<title>`, meta description, `<link rel="canonical" href="https://vancura.photos<path>">`, Open Graph + Twitter card
    tags, `<link rel="alternate" type="application/rss+xml" href="/rss.xml">`, `color-scheme: dark`, black background.
  - RSS via `@astrojs/rss`: one item per photo, `pubDate` = date, `link` = `/photos/<slug>`, `content` =
    `<img src="<1600 url or largest below>" alt>` + blurb HTML.

- [ ] **Step 1: Write the failing tests**

```ts
// tests/lib/text.test.ts
test('exposure line', () => {
  expect(
    cameraLines(p({ camera: 'GFX100 II', shutter: '1/250', aperture: 5.6, iso: 100, exposure_comp: -0.7 })),
  ).toEqual(['GFX100 II', '1/250 s   f/5.6   ISO 100   -0.7 EV']);
  expect(cameraLines(p({ aperture: 8, exposure_comp: 0 }))).toEqual(['f/8']);
  expect(cameraLines(p({}))).toEqual([]);
});
test('formatDate', () => expect(formatDate('2024-03-02')).toBe('2 March 2024'));
test('describe uses the first blurb sentence, else alt', () => {
  expect(describe(p({ blurb: 'Shot at *dawn*. Cold.', alt: 'x' }))).toBe('Shot at dawn.');
  expect(describe(p({ alt: 'Fog over the river' }))).toBe('Fog over the river');
});
```

```ts
// e2e/pages.spec.ts (runs against `astro build && astro preview` with SITE_CONTENT_DIR=tests/fixtures/e2e)
test('home shows the newest photo with preload and canonical', async ({ page }) => {
  /* img alt, link[rel=preload], canonical = https://vancura.photos/ */
});
test('direct photo URL renders title, date, camera line', async ({ page }) => {
  /* /photos/<slug> */
});
test('unknown photo URL serves the 404 page', async ({ page }) => {
  /* status 404 in preview */
});
test('rss and sitemap exist and list every photo', async ({ request }) => {
  /* /rss.xml items = 3, /sitemap-index.xml ok */
});
test('contact mailto is not in the HTML source', async ({ request, page }) => {
  /* raw HTML lacks '@'; rendered link href starts with mailto: */
});
```

- [ ] **Step 2: Run** `pnpm run test` and `pnpm exec playwright test` - expected: FAIL.
- [ ] **Step 3: Implement** per the Interfaces block. Ask the owner for the profile links and the contact address for
      `contact.astro`; use placeholders marked `TODO(owner)` until given.
- [ ] **Step 4: Run** both - expected: PASS.
- [ ] **Step 5: Stage and propose commit** - `feat(site): add static pages, rss, sitemap and contact`

### Task 8: Client router

**Files:**

- Create: `src/client/router.ts`, `src/client/app.ts`, `src/client/data.ts`
- Modify: `src/layouts/Base.astro` (load `app.ts` as a module script)
- Test: `tests/client/router.test.ts`

**Interfaces:**

- Consumes: `ClientPhoto` (Task 7).
- Produces:
  - `type View = { kind: 'photo'; slug: string } | { kind: 'grid' }`
  - `type HistoryState = { view: View; openedFromGrid: boolean }`
  - `historyStep(from: HistoryState | null, to: View): 'push' | 'replace' | 'back'` - photo -> photo: `replace`; grid ->
    photo: `push`; photo -> grid: `back` when `from.openedFromGrid`, else `push`; same view: `replace`.
  - `urlFor(view: View): string` - `/photos/<slug>` or `/photos`. (`/` is never written by the client: the first
    navigation away from `/` replaces it with `/photos/<slug>`.)
  - `viewFromPath(path: string): View | null`
  - `loadPhotos(): Promise<ClientPhoto[]>` (fetches `/photos.json` once, cached).
  - `app.ts`: `navigate(to: View, opts?: { transition?: boolean }): Promise<void>` and a `popstate` handler that renders
    the view in the state; mounts the viewer (Task 9) or grid (Task 12) on the element pre-rendered by the page.

- [ ] **Step 1: Write the failing tests**

```ts
test('photo to photo replaces', () =>
  expect(historyStep(st('photo', false), { kind: 'photo', slug: 'b' })).toBe('replace'));
test('grid to photo pushes', () => expect(historyStep(st('grid'), { kind: 'photo', slug: 'a' })).toBe('push'));
test('photo opened from grid goes back to grid', () =>
  expect(historyStep(st('photo', true), { kind: 'grid' })).toBe('back'));
test('photo entered directly pushes grid', () =>
  expect(historyStep(st('photo', false), { kind: 'grid' })).toBe('push'));
test('viewFromPath', () => {
  expect(viewFromPath('/photos/a-b')).toEqual({ kind: 'photo', slug: 'a-b' });
  expect(viewFromPath('/photos')).toEqual({ kind: 'grid' });
  expect(viewFromPath('/contact')).toBeNull();
});
```

- [ ] **Step 2: Run** - expected: FAIL. **Step 3: Implement.** **Step 4: Run** - expected: PASS.
- [ ] **Step 5: Stage and propose commit** - `feat(client): add history router`

### Task 9: Viewer core - slots, preloading, keyboard navigation

**Files:**

- Create: `src/client/viewer/nav.ts`, `src/client/viewer/geometry.ts`, `src/client/viewer/viewer.ts`,
  `src/client/viewer/viewer.css`
- Test: `tests/client/nav.test.ts`, `tests/client/geometry.test.ts`, `e2e/viewer-keys.spec.ts`

**Interfaces:**

- Consumes: `navigate`, `View` (Task 8), `ClientPhoto` (Task 7).
- Produces:
  - `navMode(input: { animating: boolean; repeat: boolean; reducedMotion: boolean }): 'animate' | 'jump'` - jump if any
    is true.
  - `neighbours(index: number, length: number): { prev: number | null; next: number | null }` - no wrap.
  - `loadOrder(index: number, direction: 1 | -1, length: number): number[]` -
    `[index, index + direction, index - direction]` within bounds.
  - `pickSource(sources: { w: number }[], cssWidth: number, dpr: number): number` - smallest `w >= cssWidth * dpr`, else
    the largest.
  - `type Rect = { x: number; y: number; width: number; height: number }`
  - `fitRect(img: { width: number; height: number }, view: { width: number; height: number }, mode: 'fill' | 'fit', focus: [number, number]): Rect` -
    fill: scale = max ratio, offset per Global Constraints focus math; fit: scale = min ratio, centred.
  - `mountViewer(root: HTMLElement, photos: ClientPhoto[], startSlug: string): ViewerHandle` with
    `ViewerHandle = { goTo(index: number, mode: 'animate' | 'jump'): void; destroy(): void }`. Three slot elements
    (prev, current, next) on a track moved with `transform: translate3d`. A slot shows a photo only after `img.decode()`
    resolves; until then the thumbhash placeholder. Slots outside prev/current/next have `src` removed. Skipped photos'
    loads are cancelled by removing their `src`. Each change updates the URL through `navigate` and writes the title to
    an `aria-live="polite"` element. Keys: Left/Right (with `navMode`), Esc -> grid.

- [ ] **Step 1: Write the failing tests**

```ts
test('navMode', () => {
  expect(navMode({ animating: false, repeat: false, reducedMotion: false })).toBe('animate');
  expect(navMode({ animating: true, repeat: false, reducedMotion: false })).toBe('jump');
  expect(navMode({ animating: false, repeat: true, reducedMotion: false })).toBe('jump');
});
test('no wrap at the ends', () => {
  expect(neighbours(0, 3)).toEqual({ prev: null, next: 1 });
  expect(neighbours(2, 3)).toEqual({ prev: 1, next: null });
});
test('loadOrder follows direction', () => {
  expect(loadOrder(5, 1, 10)).toEqual([5, 6, 4]);
  expect(loadOrder(0, -1, 10)).toEqual([0, 1]);
});
test('pickSource', () => {
  const s = [480, 960, 1600, 2560, 3840].map((w) => ({ w }));
  expect(pickSource(s, 390, 3)).toBe(1600);
  expect(pickSource(s, 2000, 2)).toBe(3840);
});
test('fitRect fill uses object-position semantics; fit letterboxes a panorama', () => {
  expect(fitRect({ width: 3000, height: 2000 }, { width: 1000, height: 1000 }, 'fill', [1, 0.5])).toEqual({
    x: -500,
    y: 0,
    width: 1500,
    height: 1000,
  });
  expect(fitRect({ width: 10000, height: 1000 }, { width: 1000, height: 800 }, 'fit', [0.5, 0.5])).toEqual({
    x: 0,
    y: 350,
    width: 1000,
    height: 100,
  });
});
```

```ts
// e2e/viewer-keys.spec.ts
test('ArrowRight moves to the next photo and replaces history', async ({ page }) => {
  /* url changes, history.length unchanged */
});
test('held ArrowRight jumps without animating', async ({ page }) => {
  /* press with repeat; no element has the animating class */
});
test('ArrowLeft on the first photo does nothing', async ({ page }) => {
  /* url unchanged */
});
test('Esc opens the grid', async ({ page }) => {
  /* url /photos */
});
test('photo change is announced', async ({ page }) => {
  /* aria-live text = next title */
});
```

- [ ] **Step 2: Run** - expected: FAIL. **Step 3: Implement.** **Step 4: Run** - expected: PASS.
- [ ] **Step 5: Stage and propose commit** - `feat(viewer): add slots, preloading and keyboard navigation`

### Task 10: Viewer gestures and fill/fit toggle

**Files:**

- Create: `src/client/viewer/gestures.ts`, `src/client/viewer/fit-toggle.ts`
- Modify: `src/client/viewer/viewer.ts`, `src/client/viewer/viewer.css`
- Test: `tests/client/gestures.test.ts`, `e2e/viewer-pointer.spec.ts`

**Interfaces:**

- Consumes: `fitRect`, `ViewerHandle`, `navMode` (Task 9).
- Produces:
  - `TAP_MAX_PX = 10`, `TAP_MAX_MS = 500`, `SWIPE_MIN_FRACTION = 0.2`, `FLICK_PX_PER_MS = 0.5`, `EDGE_FRACTION = 0.2`
  - `type Intent = { kind: 'tap'; zone: 'left' | 'centre' | 'right' } | { kind: 'swipe'; dir: 'left' | 'right' | 'up' | 'down' } | { kind: 'none' }`
  - `classifyGesture(g: { startX: number; dx: number; dy: number; dtMs: number; width: number; height: number; pointerType: 'mouse' | 'touch' | 'pen' }): Intent` -
    tap when both deltas < `TAP_MAX_PX` and `dtMs < TAP_MAX_MS`; zone from `startX / width` with `EDGE_FRACTION`;
    otherwise swipe on the dominant axis when distance
    > = `SWIPE_MIN_FRACTION` of that axis' size or speed >= `FLICK_PX_PER_MS`; vertical swipes only for touch/pen; else
    > none.
  - Mapping in `viewer.ts`: tap left/right -> prev/next (ignored at the ends); tap centre -> toggle fill/fit; swipe left
    -> next, right -> prev; swipe down -> grid; swipe up -> show panels. During a horizontal drag the track follows the
    pointer; on release it snaps (animate) or springs back. Viewer root:
    `touch-action: none; overscroll-behavior: none`. Mouse cursor: `w-resize` / `e-resize` over active edge zones,
    default elsewhere.
  - `toggleFit(img: HTMLImageElement, from: Rect, to: Rect, durationMs: 300 | 0): Promise<void>` - FLIP with a transform
    animation (Web Animations API), then sets the final geometry. Space and F also toggle.

- [ ] **Step 1: Write the failing tests**

```ts
const base = { startX: 500, dx: 0, dy: 0, dtMs: 100, width: 1000, height: 800, pointerType: 'touch' as const };
test('tap zones', () => {
  expect(classifyGesture({ ...base, startX: 100 })).toEqual({ kind: 'tap', zone: 'left' });
  expect(classifyGesture({ ...base, startX: 500 })).toEqual({ kind: 'tap', zone: 'centre' });
  expect(classifyGesture({ ...base, startX: 900 })).toEqual({ kind: 'tap', zone: 'right' });
});
test('swipes by distance and by flick', () => {
  expect(classifyGesture({ ...base, dx: -250, dtMs: 600 })).toEqual({ kind: 'swipe', dir: 'left' });
  expect(classifyGesture({ ...base, dx: 60, dtMs: 100 })).toEqual({ kind: 'swipe', dir: 'right' });
  expect(classifyGesture({ ...base, dy: 200, dtMs: 600 })).toEqual({ kind: 'swipe', dir: 'down' });
});
test('mouse vertical drag does nothing', () =>
  expect(classifyGesture({ ...base, pointerType: 'mouse', dy: 300, dtMs: 600 })).toEqual({ kind: 'none' }));
test('slow short drag is none', () =>
  expect(classifyGesture({ ...base, dx: 40, dtMs: 600 })).toEqual({ kind: 'none' }));
```

```ts
// e2e/viewer-pointer.spec.ts
test('click centre toggles fit and back', async ({ page }) => {
  /* data-mode fill -> fit -> fill */
});
test('click right edge goes to next photo', async ({ page }) => {
  /* url changes */
});
test('touch swipe down opens grid', async ({ page }) => {
  /* hasTouch context, dispatch pointer events */
});
test('reduced motion toggles instantly', async ({ page }) => {
  /* emulateMedia reducedMotion; no running animations */
});
```

- [ ] **Step 2: Run** - expected: FAIL. **Step 3: Implement.** **Step 4: Run** - expected: PASS. Then manual check on an
      iPhone (Safari): swipes, no pull-to-refresh, no toolbar collapse fighting the gesture.
- [ ] **Step 5: Stage and propose commit** - `feat(viewer): add gestures and fill-fit toggle`

### Task 11: Browser spike - HDR text and dynamic-range-limit (owner involvement, throwaway)

Settles spec spikes 1 and 2. Needs the owner's HDR display; the implementer cannot judge HDR brightness.

**Files:**

- Create: `spikes/browser/hdr-text.html`, `spikes/browser/range-limit.html` (throwaway, gitignored),
  `public/hdr-white.jpg` (keep if spike 1 passes), `docs/spikes/browser.md` (outcome, committed)

- [ ] **Step 1: Make `hdr-white.jpg`:** a 16x16 gain-map JPEG whose HDR rendition is maximum-boost white, encoded with
      `encodeGainMap` (Task 5).
- [ ] **Step 2: `hdr-text.html`:** white text over a bright HDR photo, once plain, once with
      `background: url(hdr-white.jpg); background-size: cover; background-clip: text; color: transparent`, plus a 1 px
      text shadow.
- [ ] **Step 3: `range-limit.html`:** a grid of gain-map tiles with `dynamic-range-limit: standard` and
      `filter: brightness(0.8)`, switching to `no-limit` and `brightness(1)` on hover/focus with a 200 ms transition.
- [ ] **Step 4: Owner check** in Chrome and Safari on the HDR display: does the clipped text render brighter than SDR
      white; does `dynamic-range-limit` apply, and does it transition or snap. Record results per browser in
      `docs/spikes/browser.md`.
- [ ] **Step 5: Stage and propose commit** - `docs(spikes): record hdr text and range-limit results`

### Task 12: Grid - justified layout, lazy loading, dimming, keyboard, transitions

**Files:**

- Create: `src/client/grid/layout.ts`, `src/client/grid/keys.ts`, `src/client/grid/grid.ts`, `src/client/grid/grid.css`
- Modify: `src/pages/photos/index.astro`, `src/client/app.ts`, `src/client/viewer/viewer.ts` (view-transition names)
- Test: `tests/client/layout.test.ts`, `tests/client/keys.test.ts`, `e2e/grid.spec.ts`

**Interfaces:**

- Consumes: `ClientPhoto`, `navigate`, `historyStep` (Tasks 7-8), `pickSource` (Task 9), `docs/spikes/browser.md`.
- Produces:
  - `type Box = { top: number; left: number; width: number; height: number }`
  - `layoutGrid(ratios: number[], containerWidth: number, viewportWidth: number): { boxes: Box[]; height: number }` -
    `justified-layout` with `targetRowHeight` 240 / 160 per Global Constraints, `boxSpacing: 4`, `containerPadding: 0`.
  - `nextIndex(boxes: Box[], from: number, key: 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown'): number` -
    left/right in reading order (clamped); up/down to the tile in the adjacent row with the nearest horizontal centre;
    unchanged at the edges.
  - `mountGrid(root: HTMLElement, photos: ClientPhoto[], focusSlug?: string): { destroy(): void }` - absolutely
    positioned tiles from `layoutGrid`, recomputed on resize (rAF-throttled); placeholder = thumbhash;
    `<img loading="lazy">` with `pickSource` for tile size; roving tabindex with visible focus outline; Enter or click
    opens the photo (`navigate` with `transition: true`); restores scroll and focuses `focusSlug` on return. Dimming per
    `docs/spikes/browser.md` (HDR: `dynamic-range-limit` if it worked, else the SDR behaviour); `@media (hover: none)`:
    no dimming. Rows virtualised only if the count exceeds 400 (do not build it before then).
  - Transitions: same-document `document.startViewTransition` with `view-transition-name: photo` on the clicked tile
    image and on the viewer's current image; skipped when unsupported or reduced motion.

- [ ] **Step 1: Write the failing tests**

```ts
test('no row is wider than the container, even with a 10:1 panorama', () => {
  const { boxes } = layoutGrid([1.5, 10, 0.33, 1.5, 1.5], 1200, 1200);
  for (const b of boxes) expect(b.left + b.width).toBeLessThanOrEqual(1200.5);
});
test('row height targets 160 below 640 px', () => {
  const { boxes } = layoutGrid([1.5, 1.5, 1.5, 1.5], 400, 400);
  expect(Math.abs((boxes[0]?.height ?? 0) - 160)).toBeLessThan(60);
});
test('ArrowDown picks the nearest centre in the next row', () => {
  const boxes = [b(0, 0, 300), b(0, 304, 300), b(244, 0, 500), b(244, 504, 100)];
  expect(nextIndex(boxes, 0, 'ArrowDown')).toBe(2); // centre 150 -> 250 beats 554
  expect(nextIndex(boxes, 1, 'ArrowDown')).toBe(3); // centre 454 -> 554 beats 250
  expect(nextIndex(boxes, 3, 'ArrowDown')).toBe(3);
  expect(nextIndex(boxes, 0, 'ArrowLeft')).toBe(0);
});
```

```ts
// e2e/grid.spec.ts
test('tiles have placeholders with the right ratio before images load', async ({ page }) => {
  /* block img route, assert tile sizes */
});
test('arrow keys move a visible focus and Enter opens the photo', async ({ page }) => {
  /* url /photos/<slug> */
});
test('Esc from a photo opened in the grid returns with focus on its tile', async ({ page }) => {
  /* document.activeElement slug; history went back */
});
test('touch devices are not dimmed', async ({ page }) => {
  /* hasTouch + no hover: computed filter none */
});
```

- [ ] **Step 2: Run** - expected: FAIL. **Step 3: Implement.** **Step 4: Run** - expected: PASS.
- [ ] **Step 5: Stage and propose commit** - `feat(grid): add justified grid with keyboard and transitions`

### Task 13: Info panels and HDR text

**Files:**

- Create: `src/client/viewer/panels.ts`, `src/client/viewer/panels.css`
- Modify: `src/components/PhotoView.astro`, `src/client/viewer/viewer.ts`
- Test: `tests/client/panels.test.ts`, `e2e/panels.spec.ts`

**Interfaces:**

- Consumes: `cameraLines`, `formatDate` (Task 7), viewer intents (Task 10), `docs/spikes/browser.md`.
- Produces:
  - `PANELS_KEY = 'panels-visible'`; `readPanelsVisible(storage: Pick<Storage, 'getItem'>): boolean` (default `true`,
    also when storage throws); `writePanelsVisible(storage, v: boolean): void` (swallows only the storage-quota /
    private-mode exception, logs it with `console.warn`).
  - Panels: top left title + date, bottom left blurb (omitted when absent), bottom right camera lines (omitted when
    empty). No background. White text with `text-shadow: 0 1px 2px rgb(0 0 0 / 0.6)`. Class `hdr-text` applies the
    `background-clip: text` technique with `/hdr-white.jpg` only if `docs/spikes/browser.md` says it worked, and only
    inside `@media (dynamic-range: high)`. Toggle: I key, swipe up shows, tap on a panel hides. A grid button (icon plus
    `aria-label="All photos"`) sits in the top-left panel.

- [ ] **Step 1: Write the failing tests**

```ts
test('panels default visible and survive storage errors', () => {
  expect(readPanelsVisible({ getItem: () => null })).toBe(true);
  expect(
    readPanelsVisible({
      getItem: () => {
        throw new Error('denied');
      },
    }),
  ).toBe(true);
  expect(readPanelsVisible({ getItem: () => 'false' })).toBe(false);
});
```

```ts
// e2e/panels.spec.ts
test('I toggles panels and the choice persists across reload', async ({ page }) => {
  /* ... */
});
test('photo without blurb or camera data shows only the title panel', async ({ page }) => {
  /* ... */
});
test('grid button opens the grid', async ({ page }) => {
  /* url /photos */
});
```

- [ ] **Step 2: Run** - expected: FAIL. **Step 3: Implement.** **Step 4: Run** - expected: PASS.
- [ ] **Step 5: Stage and propose commit** - `feat(viewer): add info panels`

### Task 14: Accessibility pass, deploy, performance and HDR sign-off

**Files:**

- Create: `wrangler.jsonc`, `README.md` (how to add a photo, run `process`, deploy; libultrahdr install from
  `docs/spikes/pipeline.md`)
- Modify: `package.json` (`deploy` = `astro build && wrangler deploy`)
- Test: `e2e/a11y.spec.ts`

**Interfaces:**

- `wrangler.jsonc`:
  `{ "name": "vancura-photos", "compatibility_date": "2026-12-01", "assets": { "directory": "./dist", "not_found_handling": "404-page" } }`

- [ ] **Step 1: Write the failing a11y test** with `@axe-core/playwright` on `/`, `/photos`, `/photos/<slug>`,
      `/contact`: zero serious or critical violations; focus moves into the viewer on open and back to the tile on close
      (already covered in Task 12 - do not duplicate, only add axe).
- [ ] **Step 2: Run** `pnpm exec playwright test e2e/a11y.spec.ts` - expected: FAIL or PASS; fix every serious or
      critical finding until PASS.
- [ ] **Step 3: Owner action, then stop and ask before continuing:** create the R2 bucket, attach `img.vancura.photos`
      as its custom domain, create an R2 API token, fill `.env`. The implementer does not create Cloudflare resources or
      deploy without the owner's go-ahead.
- [ ] **Step 4:** With the owner's go-ahead: `pnpm run process`, then `pnpm run deploy` to a `*.workers.dev` preview
      first (not the vancura.photos route).
- [ ] **Step 5: Lighthouse** - `pnpm dlx lighthouse <preview-url>/ --form-factor=mobile --only-categories=performance`,
      same for `/photos` and one photo page. Expected: performance >= 90, LCP < 2.5 s. Fix and re-run until met.
- [ ] **Step 6: Owner HDR sign-off** on the preview: MacBook / iPhone in Chrome and Safari (HDR), Firefox (SDR base
      looks as tuned in Lightroom), no banding on the Task 2 photo.
- [ ] **Step 7: Owner switches the domain** (route vancura.photos to the Worker, retire Framer) and submits the sitemap
      in Google Search Console.
- [ ] **Step 8: Stage and propose commit** - `chore(deploy): add wrangler config, a11y checks and readme`
