# vancura.photos rebuild - design

Date: 2026-12-19 Status: approved 2026-12-19

All photos are exported again from Lightroom for this site, as HDR PNG + SDR TIFF pairs (or SDR-only), so no legacy
input formats need support.

## Intent

Replace the current Framer-hosted vancura.photos with a self-built site that:

- shows photos exactly the way the owner (a designer and photographer) imagines, including HDR,
- costs close to nothing to run (Cloudflare, where the owner already hosts other sites),
- is easy to maintain: adding a photo means dropping files in a folder and running one command,
- removes the gradient banding that Framer's HDR conversion sometimes produces.

The owner accepts that HDR shows only where browsers support it (Chromium, WebKit on macOS/iOS/iPadOS). Firefox and SDR
displays get a clean SDR rendition that the owner tuned in Lightroom.

## Goals

- Full-screen photo viewer with fill (cover, cropped around a focal point) and fit (letterboxed) modes.
- Fast, smooth navigation between photos (mouse, touch, keyboard), with preloading.
- Grid of all photos in a justified layout, lazy-loaded, with ratio-correct placeholders.
- HDR via gain-map JPEG, with the SDR base built from the owner's own SDR export.
- Per-photo URLs, working Back button, share previews (Open Graph).
- Accessible: keyboard, screen readers, reduced motion.
- Black theme only.
- Albums ready in the data model from day one (photo can be in several albums, album defines order); album UI in
  phase 2.

## Non-goals (phase 1)

- Album UI (data model and loader only).
- Migrating the current Framer site. The new site launches with freshly exported photos; the old Framer pages `/berlin`
  and `/shining-people` redirect (301) to `/photos` (`public/_redirects`, see decisions.md). Traffic today is
  negligible.
- Light theme.
- Pinch-to-zoom into a photo beyond "fit".
- CMS or browser-based admin. Content is files on disk.
- Contact form. Contact is a link to `https://vancura.dev` in the grid header.
- Server-side or on-request image resizing.
- Download protection. Noise overlays were considered and rejected (see Approaches).

## Anti-goals (a failure even if it works)

- Source files (`hdr.png`, `sdr.tif`) reachable from the web. Served files are re-encoded, metadata-stripped and capped
  at 3840 px; for a source that is 3840 px wide or less, the largest served file is at source resolution, and that is
  accepted (decided while writing this doc).
- GPS or other location data in any served file.
- Visible banding in gradients on HDR or SDR displays.
- Monthly cost that approaches Framer's.
- Navigation that feels slow: animations blocking rapid keyboard browsing, or spinners between neighbouring photos.
- Dark panel backgrounds over photos.

## Constraints

- Browser HDR support: Chromium (Chrome 116+) and WebKit (Safari 18+, iOS/iPadOS 18+) render ISO 21496-1 / Ultra HDR
  gain-map JPEGs. Firefox renders the SDR base only, with no announced date for HDR images.
- AVIF (SDR photos and grid thumbnails) and JPEG XL are not used for HDR: libvips keeps gain maps only for JPEG output,
  and JPEG XL is in Chrome only since 155 (October 2026) and not in Firefox.
- Cloudflare Workers cannot run libvips/libultrahdr. All image processing happens locally on the owner's Mac.
- iOS Safari kills tabs that use too much image memory. A decoded 6000x4000 image is about 96 MB (more in HDR), and
  there is no cross-browser API to read device memory (`navigator.deviceMemory` is Chromium-only).
- Package manager: pnpm. TypeScript strict.

## Approaches considered

### Image pipeline (decided: B)

- **A. One Lightroom gain-map JPEG per photo, resized with libvips `thumbnail`.** Simplest, one export. Rejected as
  primary: the master is 8-bit and every size is compressed twice, so banding already in the export stays.
- **B. HDR PNG + SDR TIFF pair per photo; the pipeline builds the gain map per size with libultrahdr.** Picked. Both
  renditions are resized at 16 bits, quantised once (with dithering), and compressed once. The SDR base is exactly the
  owner's Lightroom SDR rendition. Cost: two exports per photo (two Lightroom export presets in one pass) and more
  pipeline code.
- **C. Lightroom AVIF/JXL gain-map master.** No source banding, but no tooling keeps gain maps through resizing for
  these formats. Rejected as the most fragile.

### Noise overlay (rejected)

A blue-noise tile over the photo (CSS blend mode) to mask banding and block right-click saving. Rejected: blend modes
over HDR content risk forcing SDR compositing or clipping highlights, and it only hides banding that approach B removes
at the source.

### Site framework (decided: Astro)

Static Astro site (the owner has written many Astro sites by hand), with the viewer and grid as client-side TypeScript.
Nothing in this spec needs a server at runtime.

## Content layout

```
site/                                (git repo)
  photos/
    2024-lofoten-dawn/               (folder name = slug = URL)
      hdr.png                        gitignored - Lightroom HDR export, 16-bit PNG (PQ, Display P3; ICC cicp 12/16/0/1)
      sdr.tif                        gitignored - Lightroom SDR export, 16-bit TIFF, Display P3
      photo.yaml                     in git
    2023-prague-fog/
      sdr.tif                        gitignored - SDR-only photo (e.g. from Capture One)
      photo.yaml
  albums.yaml                        in git (phase 1: may be empty)
  manifest.json                      in git, generated by the pipeline
  src/                               Astro site
  scripts/process/                   local image pipeline
```

`.gitignore` excludes `photos/**/*.png`, `photos/**/*.tif`, `photos/**/*.tiff`, `photos/**/*.jpg`, `photos/**/*.jpeg`,
plus the local output directory. Originals never leave the owner's disk; backing them up is the owner's job.

A photo folder is valid with either `hdr.png` + `sdr.tif` (HDR photo) or `sdr.tif` alone (SDR photo). Anything else is a
pipeline error that names the folder. (SDR-only photos may also arrive as a JPEG; the pipeline accepts `sdr.jpg` as an
SDR-only source.)

### photo.yaml

```yaml
title: Dawn over Reine
location: Reine # optional, shown top left, before the date
date: 2024-03-02 # optional, YYYY-MM-DD; shown top left as "March 2, 2024"; also the default sort key
published: 2024-04-10 # optional, YYYY-MM-DD; the day it went online, used only by the RSS feed (`date` without it)
alt: Snow-covered peaks reflected in a still fjord at dawn
blurb: | # optional; RSS and descriptions, not over the photo for now; Markdown links allowed (no bold or italic)
  Shot from the bridge at 6 am ...
focus: [0.62, 0.40] # focal point, fractions of width/height; default [0.5, 0.5]
camera: Fujifilm GFX100 II # all camera fields optional; shown bottom right when present
lens: GF 45mm F2.8 R WR
focal_length: 45 # mm, as set on the lens, not the 35 mm equivalent
shutter: 1/250
aperture: 5.6
iso: 100
exposure_comp: -0.7
top_panel_black: false # true = black text without a shadow at the top (header, title, date), for a bright sky
bottom_panel_black: false # the same at the bottom (blurb, camera)
draft: false # true = skipped by the pipeline and the build: no page, no images, no URL
```

- On first run for a folder with no `photo.yaml`, the pipeline creates one, pre-filled from the source file's EXIF
  (camera fields and date only; no `date` if the EXIF has none) with `title` set to the slug, `published` to the current
  day and `alt` empty. After that the YAML is the owner's and is never overwritten. The YAML always wins over EXIF.
  `CAMERA_NAMES` in `scripts/process/exif.ts` turns product codes (`SONY ILCE-7M3`) into names (`Sony α7 III`); a camera
  not listed there keeps its EXIF make and model. `LENS_NAMES` does the same for lenses; an iPhone's lens is left out,
  as its name only repeats the camera and the exposure. Focal length, aperture and exposure compensation are rounded to
  one decimal.
- Schema-validated (zod) at pipeline time and at site build. `alt` must be non-empty for a photo to be published; an
  empty `alt` fails the build with the folder name.

### albums.yaml (phase 1: data only)

```yaml
- slug: lofoten
  title: Lofoten
  cover: 2024-lofoten-dawn
  photos: [2024-lofoten-dawn, 2024-lofoten-hamnoy] # order inside the album
```

A photo can appear in any number of albums. The "all photos" order is by `date`, newest first; photos without a date
come last, by slug.

## Image pipeline (local, `pnpm run process`)

Runs on the owner's Mac. Incremental: a photo is reprocessed only when a source file or its processing-relevant YAML
fields (`focus`) change (content hash). Photos render in parallel in a few worker processes; a failed photo stops the
run before any upload.

For each photo:

1. Validate the folder and `photo.yaml` (create the YAML if missing, see above).
2. Decode sources at 16 bits per channel. HDR: PQ-encoded Display P3 PNG (reject any other cicp). SDR: Display P3 TIFF.
3. For each width in the ladder (320, 480, 640, 960, 1600, 2560, 3840; never upscale beyond the source width):
   - Resize both renditions at 16 bits.
   - Quantise the SDR rendition to 8 bits with dithering (this is where banding is prevented).
   - HDR photos: encode with libultrahdr (API-1: raw HDR intent + raw SDR intent), SDR base tagged Display P3. The gain
     map is full resolution, or half of it for files up to 1600 px. Up to 1600 px they also get an SDR AVIF for the
     grid, made like those of SDR photos.
   - SDR photos: 10-bit AVIF (from the 16-bit samples, no dithering), and one plain JPEG at 1600 px (or the source width
     if that is smaller) for the RSS feed. Display P3 ICC.
   - No EXIF, XMP or GPS in the output. Only the ICC profile and gain-map metadata.
   - Filename includes a content hash: `<slug>-<w>-<hash>.jpg` (or `.avif`).
4. Generate one Open Graph image: 1200x630 SDR JPEG, cropped around `focus`.
5. Compute a thumbhash from the SDR rendition.
6. Upload new files to R2 (S3-compatible API). `process` never deletes; the prune step after a deploy removes files no
   longer referenced by the manifest.
7. Write `manifest.json`.

Tools: Node script (TypeScript, pnpm), sharp for decoding, resizing, colour conversion and thumbhash input; libultrahdr
(its `ultrahdr_app` CLI or a binding) for gain-map encoding. JPEG quality is 90 for base and gain map, 80 up to 1600 px
and for the feed's JPEG; AVIF quality is 70.

### manifest.json (per photo)

```json
{
  "slug": "2024-lofoten-dawn",
  "width": 8192,
  "height": 5464,
  "hdr": true,
  "thumbhash": "base64...",
  "sources": [{ "w": 480, "url": "https://img.vancura.photos/2024-lofoten-dawn-480-ab12cd.jpg" }],
  "thumbs": [{ "w": 480, "url": "https://img.vancura.photos/2024-lofoten-dawn-480-cd34ef.avif" }],
  "og": "https://img.vancura.photos/2024-lofoten-dawn-og-ab12cd.jpg"
}
```

`thumbs` are the SDR files for the grid. An SDR photo has none: the grid uses its `sources`. It has a `feed` instead,
the URL of its JPEG for the RSS feed.

Metadata from `photo.yaml` is not copied into the manifest; the site build reads both and joins them by slug.

## Hosting

- Site: static Astro build on Cloudflare (Workers static assets). The build reads only YAML and `manifest.json`, so it
  is small and fast.
- DNS for vancura.photos is already on Cloudflare.
- Images: public R2 bucket on a custom domain (`img.vancura.photos`),
  `Cache-Control: public, max-age=31536000, immutable` (safe because filenames are content-hashed). R2 has free egress.
- Expected size: ~300 photos x 5 widths x ~1 MB average, about 1.5-3 GB, within R2's free storage tier (verify current
  limits).

## Routes

| URL                                           | Shows                                                             |
| --------------------------------------------- | ----------------------------------------------------------------- |
| `/`                                           | Viewer, starting at the newest photo (by `date`, drafts excluded) |
| `/photos`                                     | Grid of all photos (album strip on top in phase 2)                |
| `/photos/<slug>`                              | Viewer at that photo                                              |
| `/contact`                                    | Nothing: redirects (301) to `https://vancura.dev`                 |
| `/rss.xml`                                    | RSS feed                                                          |
| `/sitemap-index.xml`                          | Sitemap (`@astrojs/sitemap`)                                      |
| `/albums/<slug>` and `/albums/<slug>/<photo>` | Phase 2                                                           |

The viewer and grid run in one client-side app on top of static pages, so moving between photos and the grid updates the
URL with the History API without a page load. Every URL also works as a direct entry (pre-rendered HTML with the right
image, title, Open Graph tags).

Back button behaviour: moving between photos replaces the history entry (Back does not step through every photo seen);
opening the grid from a photo, or a photo from the grid, pushes an entry.

If `/photos.json` cannot be loaded when a photo is opened from the grid, the client falls back to a full page load of
the photo's static page; a static photo page whose own photo is in its markup just stays.

## Viewer

### Display

- Fill mode (default): `object-fit: cover`, `object-position` from `focus`.
- Fit mode: `object-fit: contain` on black, without the info panels.
- Toggle between them in 300 ms, animated with transforms (FLIP), not by animating `object-fit`. The info panels move
  with it: during the first half of zooming out the top ones drift 24 px up and the bottom ones 24 px down while they
  fade out; during the second half of zooming in they come back the same way.
- `prefers-reduced-motion: reduce`: every animation in the site becomes instant.

### Input

| Action                | Mouse                                                                        | Touch                                                                                          | Keyboard           |
| --------------------- | ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ------------------ |
| Next / previous photo | Click the right / left edge zone (outer 20% of the width); drag horizontally | Swipe horizontally (photo follows the finger, snaps by distance or velocity); tap an edge zone | Right / Left arrow |
| Toggle fill / fit     | Click the centre                                                             | Tap the centre                                                                                 | Space, F or Z      |
| Open grid             | Click the name in the header; drag down                                      | Swipe down                                                                                     | Up arrow or Esc    |
| Toggle info panels    | Drag up (show only); fill mode only                                          | Swipe up (show only); fill mode only                                                           | I; fill mode only  |

- Rapid keyboard navigation: a Left/Right press arriving while a slide is still animating, or with `event.repeat`, jumps
  instantly (no animation), and cancels the in-flight load of photos being skipped.
- The viewer sets `touch-action: none` and `overscroll-behavior: none` so browser pull-to-refresh and toolbars don't
  take the gestures.
- A 16 px black bar separates two photos while they are dragged or slide, by key or click too; at rest it is off the
  screen. The photos move 15% slower than the bar, so they seem to pass behind it. With reduced motion the bar stays and
  the photos move with it.
- A drag down (mouse or touch) pulls the whole viewer, panels included, down with the pointer and uncovers the grid
  behind it. Let go early and it slides back; let go as a swipe and it slides on off the bottom of the screen, leaving
  the grid. A press on the photo or an arrow key during that last slide goes to the grid at once.
- The Up arrow does that last slide from the start, as if the photo had been swiped down.
- A page opened straight on a photo (`/` or a photo's own URL) shows once that the grid is there: 1 s after the page has
  loaded, the photo goes down by 30% of the window's height, at least 220 px, as if dragged, holds for 300 ms and comes
  back (500 ms each way). Only the thumbnails of the first two rows on screen load for it, or of all the rows it
  uncovers where those are more, and it waits until they are there; the rest load when the visitor goes to the grid. The
  grid and its header cannot be used meanwhile. While a link on the photo is pressed, the photo holds still, so that the
  click lands. A press or a key before it starts calls it off; a press on the photo or a key to another photo or the
  grid cuts it short. Not with reduced motion, nor for a photo opened from the grid. A tab opened in the background
  starts the wait when it is first looked at.
- A drag keeps the direction it had after its first 3 px (sideways, or up and down) until it ends. Those 3 px do not
  move the photo. A quick press that stays within 10 px is still a tap; the photo follows it and goes back, and the grid
  stays out of sight.
- Behind the photo the grid starts at 92% of its size and a third visible (the rest black), and comes forward to its
  normal look as the photo goes down. When the photo is let go early, it moves back again together with the photo.
- A 60 px gradient sits on top of the photo and moves with it, from clear to 80% black at the photo's edge, so the grid
  darkens towards the photo.
- A drag up moves the whole viewer over plain black, slowing down like a drag past the last photo, and it springs back:
  nothing is there yet (reserved for a related photos view). It also shows hidden panels, in fill mode.
- A drag that leads nowhere (up, or past the first or last photo) fades the info panels as it slows down; they come back
  when it ends. A slide to another photo fades the old panels out, then the new ones in; a jump and reduced motion do
  not.
- The panels move with the photo's direction. On a slide to another photo the old title drifts 24 px the way the photo
  goes while it fades out, and the new one drifts in from the side the new photo comes from. The date, the blurb and the
  camera settings do the same 50 ms later. The site header stays in place: it is the same for every photo. Only past the
  first or last photo it goes along, with a drag and with the nudge below, and an arrow key to another photo then slides
  it home.
- A location and date line and camera lines that both photos share (say the same place, day, camera and lens) stay in
  place on a slide and during a drag; only what differs moves and fades. Past the first or last photo all of it goes
  along. A shared line that ends up at another height, as on a phone when the blurb below it changes, fades like the
  others.
- The panels go along with a sideways drag, a little faster than the photo (as fast as the bar), and spring back with
  it. Let go as a swipe, the old ones go on with the old photo while they fade out.
- At the first or last photo, an arrow key or a click on the edge nudges the photo, the panels and the site header 24 px
  and back, to show that nothing is there; a held key and reduced motion do not. On any photo the Down arrow nudges the
  whole viewer 24 px up and back in the same way: nothing is below yet. Unlike a drag up, it does not show hidden
  panels.
- The mouse cursor shows what the mouse can do, and follows a change made with a key at once: a left/right arrow over an
  edge zone that leads to another photo, the plain cursor over one that does not, a zoom out (fill) or zoom in (fit) in
  the centre. The info panels let clicks and drags through to the photo, except on their links, and show the same
  cursor. During a drag it is a small disc, over the panels too. These five are drawn: a black sign on a white disc. The
  plain cursor is a drawn white arrow with a thin soft edge, on every page and over text too; every link shows a
  matching hand, the photos in the grid included. An iPad with a trackpad or mouse keeps its own round pointer.

### Loading and memory

- Image size chosen with `srcset`/`sizes` for the current viewport and devicePixelRatio, capped at 3840 px.
- Exactly three slots are decoded: previous, current, next. Load the next photo in the direction of travel first, then
  the one behind. Photos further away have their `src` removed.
- `img.decode()` completes before a slot is revealed or slid in. If the user navigates faster than decoding, show the
  thumbhash placeholder (scaled to the right ratio), never a spinner. A photo that takes longer than half a second to
  load shows a thin white ring in the middle of the screen, which fills up with the download and has the same shadow as
  the panels.
- Homepage photo: `<link rel="preload" as="image" imagesrcset=...>` plus an inline thumbhash placeholder for LCP.

### Info panels

- Top left: title, then location and date on one line (`Reine, March 2, 2024`), or only the one the YAML has. Bottom
  left: blurb (if any), hidden for now (see `decisions.md`). Bottom right: camera settings present in the YAML, with
  `f/2.8` shown as `ƒ/2.8` (the YAML keeps the plain `f/`).
- No backgrounds. Text is plain white with a shadow, on HDR displays too: only photos are HDR. It cannot be selected.
- Text follows the text size set on the visitor's device (`<meta name="text-scale">`, where the browser supports it), up
  to 5.5% of the screen's shorter side, or 16 px if that is more, so that larger text does not push the panels into each
  other. The exception is a screen around 320 px high, where a few photos' panels overlap at any text size.
- Shown in fill mode only. Visible at every page load; a choice made with the I key or a swipe holds while the visitor
  moves between photos and the grid, and is not stored.

## Grid

- Justified layout computed with Flickr's `justified-layout` package from the stored ratios; target row height around
  240 px desktop / 160 px phone (tunable). Recomputed on resize.
- Every tile shows at once as a placeholder of the right size (thumbhash, drawn by the client, or grey if missing).
  Images load lazily (`loading="lazy"`, `srcset` picking 320 to 1600 by tile size and DPR; a file with 80% of the tile's
  pixels is kept). Virtualise rows if the grid grows past a few hundred photos.
- Tiles always show in SDR, at full brightness. No hover effect; keyboard focus shows only the outline.
- Keyboard: one tile in the tab order at a time (roving tabindex), visible focus outline. Left/Right move in reading
  order; Up/Down move to the tile in the row above/below whose horizontal centre is nearest. Enter or Space opens the
  photo. With nothing focused, Left/Right start at the last tile used, or at the first one on screen if that is scrolled
  away, and Up, Down and Space scroll the page.
- The focus outline, on every page, shows only after Tab or an arrow key, and goes away on a click or touch. Other keys,
  such as Esc closing a photo, do not bring it up. While a photo shrinks into its tile the outline is off; it fades in
  over 200 ms once the photo has landed.
- Opening a photo from the grid and returning animate with same-document View Transitions (shared element from tile to
  full screen). Opening takes 300 ms. The info panels wait until the photo fills the screen, then fade in over 200 ms. A
  brightness change at the end of the transition on HDR displays is accepted.
- Returning to the grid restores the scroll position and focuses the tile of the photo just viewed.
- While a photo is open the hidden grid keeps its layout: a resize or a scrollbar change meanwhile does not re-lay it
  out, so it matches what the visitor left. It is laid out again when focus returns to it, or when a drag down uncovers
  it after a window resize. Behind a dragged photo it leaves room for the page's scrollbar, so it does not shift when
  the scrollbar comes back.

## RSS and sitemap

- RSS 2.0 feed at `/rss.xml` via `@astrojs/rss`, linked from every page with `<link rel="alternate">`.
- One item per published photo, newest first: title, `published`, else `date`, as `pubDate` (none without either), link
  to `/photos/<slug>`, a one-sentence description, and content with a 1600 px JPEG (`<img>` with `alt`), the place and
  date as on the photo page, and the blurb. Every link is absolute, to `https://vancura.photos`. Readers without HDR
  support show the SDR base.
- Sitemap lists `/`, `/photos` and every photo page.
- Every page has a `<link rel="canonical">` to its own `https://vancura.photos/...` URL and a unique `<title>` and
  description. Titles use the site name, `Václav Vančura Photography`, after an en dash (the owner's choice):
  `<photo title> – <site name>`, `Photos – <site name>`, `Not found – <site name>`. The home page puts the name first:
  `<site name> – <newest photo's title>`. The feed's title and `og:site_name` are the site name alone. A photo page's
  description is the blurb's first sentence, or the `alt` if there is no blurb.
- The home page and every photo page have an `og:image` with its width, height and alt text (the photo's `alt`).
- Every page lets search engines show large image previews (`<meta name="robots" content="max-image-preview:large">`).
- The owner verifies the site in Google Search Console with a DNS TXT record on Cloudflare (no code) and submits the
  sitemap there.

## Contact

No page of its own: the site header, on the grid and over every photo, links to the owner's site, `https://vancura.dev`.
Below 640 px (40rem, so on wider screens too when the visitor's text is larger) the header is shorter: "Vančura Photos"
and "Dev" instead of "Václav Vančura Photography" and "vancura.dev". Each link can be hit 12 px around its words, and 4
px stay free around that for the focus outline.

## Accessibility

- `alt` required per photo.
- Photo changes in the viewer are announced through an `aria-live="polite"` region (title; a photo that cannot load, now
  or later, adds "This photo could not be loaded.").
- Focus moves into the viewer when it opens and back to the originating tile when it closes.
- All functions reachable by keyboard; touch gestures have a visible equivalent (edge zones, the name in the header).
- Reduced motion respected everywhere.

## Testing and checks

- Unit tests (Vitest) for pure logic: YAML schema, manifest generation, rapid-navigation rule, preload slot choice, grid
  Up/Down nearest-tile choice, history push/replace rules.
- Playwright end-to-end for the critical flows: direct entry to a photo URL, navigate by keyboard, open grid with Esc,
  open a photo from the grid, Back button.
- Lighthouse (mobile) on `/`, `/photos` and one photo page; target performance score 90+ and LCP under 2.5 s on the
  Lighthouse mobile profile.
- Manual HDR check on real hardware (MacBook Pro / iPhone, Chrome and Safari), plus Firefox for the SDR path.
- Pipeline check: a fixture photo pair, asserting outputs have a gain map, Display P3 ICC, no EXIF/GPS, correct widths.

## Spikes before committing to the design details

Done before the build; the results are in `docs/spikes/` and `docs/decisions.md`.

1. HDR text via `background-clip: text` with an HDR white image (Chrome, Safari). Built, then removed on 2026-12-24.
2. `dynamic-range-limit` support and transitions (Chrome, Safari).
3. libultrahdr API-1 from 16-bit sources at each width: confirm gain map, P3 base, no banding on the test set.
4. Lightroom export: confirm the HDR PNG's transfer function and primaries, and that the SDR TIFF uses the Basic panel's
   SDR Rendition settings.

HDR brightness reference for tuning (decided while writing this doc): the photo as Lightroom shows it in HDR on the
owner's HDR Mac display, compared side by side in Chrome and Safari on the same display. libultrahdr's target peak
brightness and maximum gain-map boost are set to match Lightroom's own gain-map JPEG export of the same photo, not
libultrahdr's PQ defaults.

## Left to the builder

- Exact animation easing and snap thresholds for swipes.
- How the client app is structured inside Astro (one island vs. plain script), and routing implementation.
- Exact JPEG quality and dithering method, within the banding goal.
- Thumbhash library choice, R2 upload tool, virtualisation threshold.
- Visual design of the site header (owner reviews).
