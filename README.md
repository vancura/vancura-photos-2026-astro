# vancura.photos

A static photography site (Astro) served by Cloudflare Workers static assets. The photos themselves live in a
Cloudflare R2 bucket served from `img.vancura.photos`.

## Add a photo

1. Make a folder `photos/<slug>/`. The slug is the URL: lowercase letters, digits and hyphens (`harbour-dusk`).
2. Export from Lightroom into that folder:
   - `hdr.png` - HDR export: 16-bit PNG, Display P3 colour space, PQ transfer (Lightroom's HDR output).
   - `sdr.tif` - the same photo as a 16-bit TIFF in Display P3 (the SDR look as you tuned it).
   - A photo without HDR needs only `sdr.tif` (or `sdr.jpg`).
   The details and the reasons are in `docs/spikes/pipeline.md`.
3. Run `pnpm run process --no-upload`. This needs no R2 settings. It writes `photos/<slug>/photo.yaml` with defaults
   read from the EXIF data (and renders into `.out/`, with its own `.out/manifest.json`, not the committed one).
4. Edit `photo.yaml`: `title`, `alt` (required, describes the photo for screen readers), and optionally `blurb`,
   `date`, `focus`. Set `draft: true` to keep a photo off the site.
5. Run `pnpm run process` (needs the `.env` variables below). It renders, uploads to R2 and updates the committed
   `manifest.json`. Commit `photos/<slug>/photo.yaml` and `manifest.json`, then run `pnpm run deploy`.
   The source images (`.png`, `.tif`, `.jpg`) are gitignored and never uploaded.

## Tools needed once per machine

The HDR encoder, `ultrahdr_app`, has to be built from libultrahdr with two patches (the Homebrew version is not
usable, see `docs/spikes/pipeline.md`):

```
brew install cmake jpeg-turbo exiftool
scripts/build-ultrahdr.sh
```

This installs `tools/libultrahdr/bin/ultrahdr_app` (gitignored). Then `pnpm install`.

## Process photos

```
pnpm run process               # render new or changed photos, upload them to R2, update manifest.json
pnpm run process --no-upload   # render only (files in .out/), nothing is sent to R2
```

Uploading needs these variables in `.env` (copy `.env.example`; never commit it):

- `R2_ACCOUNT_ID`
- `R2_ACCESS_KEY_ID`
- `R2_SECRET_ACCESS_KEY`
- `R2_BUCKET`

`IMAGE_ORIGIN` is for local previews only (for example pointing the site at a local file server together with
`--no-upload`). `pnpm run process` refuses to upload when it is set.

## Develop and test

```
pnpm run dev        # local site
pnpm run test       # unit tests
pnpm run test:e2e   # browser tests (builds the site against tests/fixtures/e2e)
pnpm run check      # type check
pnpm run build      # static site into dist/
```

## Deploy

```
pnpm run deploy     # astro build && wrangler deploy
```

The first deploy needs `wrangler login` once. It publishes `dist/` as the Worker `vancura-photos` (see
`wrangler.jsonc`) on a `*.workers.dev` address; routing `vancura.photos` to it is a separate step in the Cloudflare
dashboard.
