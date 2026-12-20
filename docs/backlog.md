# Backlog

Known open items as of 2026-12-20, when the site went live. Reviews judged none of the code items worth blocking the
launch.

## Owner

- HDR sign-off on the live site: both photos in Safari and Chrome on the Mac (HDR), Safari on iPhone (HDR), Firefox
  (the SDR base should look as tuned in Lightroom). Look for banding in skies and dark areas, and for a faint
  speckle in pure black or pure white (a side effect of the dither; fix only if visible).
- Real content: titles, `alt` and blurbs in `photos/clean-sky/photo.yaml` and `photos/night-interior/photo.yaml`
  (now test values), then `pnpm run process`, commit `manifest.json` and the sidecars, `pnpm run deploy`.
- Contact email and profile links in `src/lib/contact.ts` (still `TODO(owner)` placeholders).
- A real favicon to replace `public/favicon.svg` (then `pnpm run favicons`).
- Google Search Console: submit `https://vancura.photos/sitemap-index.xml` once there is more content.
- Optional: delete the `_domainconnect` CNAME (Vercel leftover).
- Decide where the branch goes: there is no `main` yet and nothing has been pushed.

## Should fix

- A photo that failed to load and stays inside the viewer's three-slot window is not retried when you return to it.
- The info panels: a flash of the panels on reload when they are stored as hidden; no "Press I" announcement when the
  page loads with panels hidden; the 24 px grid icon is under the 44 px touch target; selecting text in a panel
  hides the panels; pressing I while the grid link has focus drops focus.
- The meta description does not follow client navigation.
- RSS content escapes only quotes in `alt` (`src/pages/rss.xml.ts`); reuse the HTML escaper.
- `manifest.json` is written in place, not via a temp file and rename.
- Key press during a drag leaves a stale drag offset (`src/client/viewer/viewer.ts`); no rubber-band at the ends.
- `peakFromXmp` silently falls back on a compressed or unreadable iTXt chunk (`scripts/process/scaling.ts`); warn.
- Two Playwright web servers build at the same time and share the `.astro/` cache (a possible flake).

## Leave unless it bites

- Schema strictness in machine-written files (manifest widths not checked as positive integers).
- Albums: error wording, duplicate checks and the album UI are phase 2 by spec.
- `ladderFor(481)` produces a near-duplicate 481 px file.
- No timeout on the encoder call; local tool, Ctrl-C works.
- Eager grid images start from a static `sizes` guess; the client may fetch a larger candidate.
- `staleNames` in `scripts/process/` is now unused outside its own tests.
- The `*.workers.dev` preview copy keeps answering (`workers_dev: false` turns it off).
