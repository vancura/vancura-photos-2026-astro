# vancura.photos

A static photography site (Astro) served by Cloudflare Workers static assets. The photos themselves live in a Cloudflare
R2 bucket served from `img.vancura.photos`.

## Add a photo

1. Make a folder `photos/<slug>/`. The slug is the URL: lowercase letters, digits and hyphens (`harbour-dusk`).
2. Export from Lightroom into that folder:
   - `hdr.png` - HDR export: 16-bit PNG, Display P3 colour space, PQ transfer (Lightroom's HDR output).
   - `sdr.tif` - the same photo as a 16-bit TIFF in Display P3 (the SDR look as you tuned it).
   - A photo without HDR needs only `sdr.tif` (or `sdr.jpg`). The details and the reasons are in
     `docs/spikes/pipeline.md`.
3. Run `pnpm run process --no-upload`. This needs no R2 settings. It writes `photos/<slug>/photo.yaml` with defaults
   read from the EXIF data (and renders into `.out/`, with its own `.out/manifest.json`, not the committed one).
4. Edit `photo.yaml`: `title`, `alt` (required, describes the photo for screen readers), and optionally `blurb`,
   `location` (`Berlin`), `date` (`YYYY-MM-DD`, the day taken), `published` (filled in with the day the file was
   created; change it if the photo goes online later, the RSS feed sorts by it), `focus`, `top_panel_black` and
   `bottom_panel_black` (`true` for black text without a shadow, over a bright photo). Set `draft: true` to keep a photo
   off the site.
5. Run `pnpm run process` (needs the `.env` variables below). It renders, uploads to R2 and updates the committed
   `manifest.json`. It never deletes anything from R2. Commit `photos/<slug>/photo.yaml` and `manifest.json` first, then
   run `pnpm run deploy` (it uses the working-tree `manifest.json`, committed or not). The source images (`.png`,
   `.tif`, `.jpg`) are gitignored and never uploaded.

## Tools needed once per machine

The HDR encoder, `ultrahdr_app`, has to be built from libultrahdr with two patches (the Homebrew version is not usable,
see `docs/spikes/pipeline.md`):

```
brew install cmake jpeg-turbo
scripts/build-ultrahdr.sh
```

This installs `tools/libultrahdr/bin/ultrahdr_app` (gitignored). Then `pnpm install`.

Node 22.23.4 or newer is required (Astro's floor; `.nvmrc` pins 22).

## Process photos

```
pnpm run process               # render new or changed photos, upload them to R2, update manifest.json
pnpm run process --no-upload   # render only (files in .out/), nothing is sent to R2
```

Several photos render at the same time, in as many processes as half the machine's cores; uploads go one by one, once
every photo has rendered. If any photo fails, all failures are listed and nothing is uploaded.

Uploading needs these variables in `.env` (copy `.env.example`; never commit it):

- `R2_ACCOUNT_ID`
- `R2_ACCESS_KEY_ID`
- `R2_SECRET_ACCESS_KEY`
- `R2_BUCKET`

`IMAGE_ORIGIN` changes the image URLs written to `.out/manifest.json` and is for local experiments with `--no-upload`
only. `pnpm run process` refuses to upload when it is set.

## Develop and test

```
pnpm run dev        # local site
pnpm run test       # unit tests
pnpm run test:e2e   # browser tests (runs fixture sites on ports 4397 to 4399)
pnpm run check      # astro check and tsc (site, tests and scripts/)
pnpm run build      # static site into dist/
pnpm run favicons   # regenerate favicon.ico and apple-touch-icon.png from public/favicon.svg
pnpm run lint       # Biome (code, JSON, CSS, Astro), Prettier (Markdown, YAML), YAML mistakes
pnpm run format     # fix what lint reports, where it can
pnpm run spell      # cspell over tracked files; add real words to cspell.json
pnpm run knip       # unused files, exports and dependencies
pnpm run test:hooks # node tests for the review gate and remote-guard (scripts/hooks/)
pnpm run preflight  # lint, spell, knip, check, test and test:hooks, all at once - the pre-push hook runs it
```

Git hooks (husky, set up by `pnpm install`): pre-commit refuses a placeholder author identity, then formats and
spell-checks staged files (lint-staged); commit-msg holds messages to Conventional Commits (commitlint); pre-push checks
the pushed commits' authors and runs `pnpm run preflight` (e2e stays in CI).

### Continuous integration

`.github/workflows/test.yml` runs `lint`, `spell`, `knip`, `check`, `test`, `test:hooks` and `test:e2e` on GitHub
Actions on every push to `main` and on every pull request. A push to another branch with no open pull request does not
run it. It uses `macos-latest` so the encoder tests run against a real `ultrahdr_app`, built by
`scripts/build-ultrahdr.sh` and cached until that script or its patches change. Only the esbuild and workerd install
scripts are allowed to run (`pnpm-workspace.yaml`); pnpm 12 fails the install if another dependency asks for one. The
same file holds the supply-chain rules: a release must be a day old, and one that lost its provenance is refused.
Renovate (`renovate.json`) opens dependency pull requests on Monday mornings, for releases at least 7 days old.

Work goes straight to `main`; pull requests are not required, and `main` has no branch protection on purpose. A red run
after a push blocks nothing - it only marks the commit and sends an email. Use a branch and a pull request when you want
the tests green before a change lands: the encoder or its settings, render code (which also means bumping
`PIPELINE_VERSION`), the viewer's drag and navigation code, and dependency upgrades.

Deploys are separate: `pnpm run deploy` runs locally and never looks at CI. Check that the latest run is green first
(`gh run list --limit 1`, or the Actions tab on GitHub).

## Deploy

```
pnpm run deploy     # refuses if SITE_CONTENT_DIR or SITE_OUT_DIR is set; astro build && wrangler deploy && prune old images from R2
```

It publishes the Worker that serves `https://vancura.photos` and prunes R2 afterwards. Read `DEPLOY.md` before the first
run on a machine: `wrangler login`, the `.env` R2 variables, what prune deletes, and how to roll back.

## Hosting and operations

The site went live on `https://vancura.photos` on 2026-12-20. Cloudflare setup, DNS records, how a deploy and the prune
step work, how to check a deploy, rollback and troubleshooting are in `DEPLOY.md`.

## Where the reasoning lives

- `docs/design.md` - the spec: what the site is for and how it behaves.
- `docs/spikes/pipeline.md` - the HDR encoding recipe and why (libultrahdr build, per-photo peak, quality).
- `docs/spikes/browser.md` - per-browser HDR results and the owner's display decisions.
- `docs/spikes/brightness.md` - the HDR brightness cap and colour compared with Lightroom.
- `docs/decisions.md` - every decision taken during the build, with what it costs if it was wrong.

The build plan the site came from is in git history: `git show 32c0312:docs/plan.md`.

Open items are tracked in Linear, project
[vancura.photos](https://linear.app/vancura/project/vancuraphotos-9e1c1e63a9e0) (P-VV-22).

## License

The code is under the [ISC license](LICENSE); feel free to use it as a template for your own site. The photographs are
not in this repository and are not covered by it: they are served from `img.vancura.photos` and remain all rights
reserved.
