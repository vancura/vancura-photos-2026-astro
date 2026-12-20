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
   `manifest.json`. It never deletes anything from R2. Commit `photos/<slug>/photo.yaml` and `manifest.json`, then
   run `pnpm run deploy`.
   The source images (`.png`, `.tif`, `.jpg`) are gitignored and never uploaded.

## Tools needed once per machine

The HDR encoder, `ultrahdr_app`, has to be built from libultrahdr with two patches (the Homebrew version is not
usable, see `docs/spikes/pipeline.md`):

```
brew install cmake jpeg-turbo exiftool
scripts/build-ultrahdr.sh
```

This installs `tools/libultrahdr/bin/ultrahdr_app` (gitignored). Then `pnpm install`.

Node 22.9 or newer is required (`.nvmrc` pins 22; `pnpm run process` uses `--env-file-if-exists`).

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
pnpm run check      # astro check and tsc (site, tests and scripts/)
pnpm run build      # static site into dist/
pnpm run favicons   # regenerate favicon.ico and apple-touch-icon.png from public/favicon.svg
```

## Deploy

```
pnpm run deploy     # astro build && wrangler deploy && prune old images from R2
```

The first deploy needs `wrangler login` once (and the `.env` R2 variables, for the last step). It publishes `dist/` as
the Worker `vancura-photos` (see `wrangler.jsonc`) on a `*.workers.dev` address.

After a successful `wrangler deploy`, `scripts/process/prune.ts` deletes every R2 object that `manifest.json` does not
reference (old renders, drafted photos, leftovers of failed runs) and prints each one. It refuses to run when the
manifest is empty or unreadable. Old images stay in R2 until then, so the live site keeps working between
`pnpm run process` and the deploy. Run it alone with `pnpm exec tsx --env-file-if-exists=.env scripts/process/prune.ts`.

The R2 bucket is owned by the pipeline: the prune step deletes every object the manifest does not reference, so
nothing should be put in the bucket by hand.

`public/_redirects` sends the old Framer pages `/berlin` and `/shining-people` to `/photos` (301).

`public/_headers` gives `/_astro/*` (hashed build files) a one-year immutable cache.

## Switch the domain to the new site

Do these once, after the owner has signed off on the photos and the contact details:

1. In the Cloudflare dashboard, open the Worker `vancura-photos` > Settings > Domains and add `vancura.photos` as a
   custom domain (or put it under `routes` in `wrangler.jsonc` with `custom_domain: true`). Remove the old DNS record
   for the apex first if Cloudflare asks. Check `https://vancura.photos/` and `https://vancura.photos/photos`.
2. Redirect `www.vancura.photos` to `https://vancura.photos/` (a Redirect Rule on the zone, status 301, keeping the
   path).
3. Retire the old Framer site: remove its DNS records and unpublish or cancel the project, so nothing else answers
   for the domain. Old Framer URLs get no redirects.
4. In Google Search Console, add `vancura.photos` and submit `https://vancura.photos/sitemap-index.xml`.
5. Fetch `https://vancura.photos/rss.xml` and check that the item links have no trailing slash.
6. Optionally set `workers_dev` to `false` in `wrangler.jsonc` so the `*.workers.dev` copy stops answering.
