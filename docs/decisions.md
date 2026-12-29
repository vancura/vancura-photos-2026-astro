# Decisions

Every decision taken while building the site (2026-12-19 to 2026-12-20), grouped by area. "Owner" marks a decision
Vaclav made; the rest were calls made during the build, each with what it costs if it turns out wrong. The spec
(`docs/design.md`) stays the authority; this file records where the build settled something the spec left open or got
wrong.

## Process

- Work happened on branch `feat/site-v1`, one conventional commit per task, merged into `main` on 2026-12-20
  (fast-forward; the first commit `32c0312` holds only the spec and plan). (Owner.)
- Commit trailers name the model that actually wrote the change. Cost if wrong: rewrite trailers on squash.
- TypeScript pinned to ^6 with `@astrojs/check`, because `astro check` rejects TypeScript 7. Cost if wrong: one
  devDependency bump later.

## HDR pipeline

- The HDR source is a Display P3 PNG with PQ transfer (cicp 12/16/0/1), not Rec. 2020; other cicp values are refused
  with an error naming the folder. The spec was corrected. (Owner exports.)
- SDR sources (`sdr.tif`, `sdr.jpg`) must carry a Display P3 ICC profile; anything else is refused, never converted.
  Cost if wrong: an exporter that is not Lightroom needs its P3 setting once.
- The encoder is a self-built libultrahdr v2.0.2 plus the NEON P3 fix (commit 2472ff7a), built with
  `-DUHDR_WRITE_XMP=ON` and the offsets 1/64 patch, pinned by full commit SHAs in `scripts/build-ultrahdr.sh`. The
  Homebrew bottle shifts P3 colours on Apple Silicon and writes no XMP. Every run self-tests the binary first.
- Per-photo gain-map range: `-L` = the HDR PNG's peak luminance (XMP `CCVMaxLuminanceNits`, else the measured peak,
  clamped to 203-10000 nits), `-K` = peak / 203, `-k` = min(0.25, the 0.01% quantile of the HDR/SDR ratio). A fixed
  `-L 10000` capped highlights visibly on a Pro Display XDR compared with Lightroom's own export. (Owner signed off
  visually.)
- JPEG and gain-map quality 90 (owner: "90 works well"), since 2026-12-26 only for HDR files wider than 1600 px and,
  without a gain map, the link preview images.
- Files up to 1600 px are lighter (owner, 2026-12-26; since `PIPELINE_VERSION` 3). SDR photos: 10-bit 4:4:4 AVIF at
  quality 70, about half the size of the quality 90 JPEG at nearly the same SSIM (0.979 against 0.981 at 960 px). HDR
  photos: still gain-map JPEGs, at quality 80 with a half-size gain map, about 45% of the size at 960 px. AVIF is made
  from the 16-bit samples without dithering and smooths the faint grain in skies; no coarse banding showed in three
  skies at 6x contrast. Cost if wrong: change the constants in `config.ts` and render again.
- SDR files above 1600 px are AVIF too, with the same settings (owner, 2026-12-26, after comparing `horizon-22-2` side
  by side; `PIPELINE_VERSION` 5). They were JPEG because AVIF had decoded 6 to 7 times slower at 3840 px on the owner's
  Mac. In Chromium on the same day it was 2.6 times: 52 ms against 20 ms, for 953 KB instead of 2.0 MB and a slightly
  smaller error against the TIFF. Not measured on a phone. Cost if wrong: slower photo-to-photo browsing; make them JPEG
  in `render.ts` and render again.
- The grid shows SDR only (owner, 2026-12-26; `PIPELINE_VERSION` 4). An HDR photo gets extra SDR AVIFs up to 1600 px for
  it, with the same settings as an SDR photo's small files, listed as `thumbs` in the manifest; an SDR photo has none,
  because its small `sources` already are such files. At 960 px, eight HDR photos took 579 KB instead of 1219 KB as
  gain-map JPEGs, each with a higher SSIM. Quality 60 took 377 KB but lost texture (0.904 against 0.941 on
  `tiger-like`). The viewer still gets the HDR files. Cost: five more files per HDR photo in R2.
- No AVIF with a gain map, so none for HDR in the viewer: a Safari bug with AVIF gain maps (WebKit 295354) has no public
  fix, and it needs another encoder.
- The RSS feed shows a 1600 px JPEG, because some feed readers cannot show AVIF: sharp in a reader's column on a 2x
  screen. An HDR photo has one among its `sources`. An SDR photo gets one just for the feed, at quality 80, listed as
  `feed` in the manifest: 16 photos took 8 MB, against 32 MB for the 2560 px files linked before. Cost: one more file
  per SDR photo in R2.
- The RSS feed dates and orders photos by the optional `published` in `photo.yaml`, else by `date`, the day taken
  (owner, 2026-12-26): a reader files a new item dated 2018 under 2018, where nobody sees it. The pipeline writes the
  day it creates `photo.yaml` as `published`; the site itself does not use it. Cost if wrong: a photo that goes online
  much later shows up in the feed under the earlier day, until `published` is edited by hand.
- The re-render key (`inputHash`) covers the source files, `focus`, `PIPELINE_VERSION`, every tuning constant,
  `sharp.versions` and a fingerprint of the encoder: the sha256 of the self-test's probe JPEG. A hash of the binary was
  rejected because Homebrew's libjpeg-turbo is linked dynamically and can change without it. sharp is pinned exactly in
  `package.json`. Cost if wrong: a needless re-render, 2 to 11 s per photo; names are content hashes, so it is safe.
- Photos render in worker processes (`pool.ts`), half as many as the machine has cores: 15 photos took 74 s one by one
  and about 15 s in 8 processes (M4 Max). Several photos at once in one process gained much less, because the per-pixel
  loops block Node's only JavaScript thread. Uploads start once every photo has rendered, one by one: a bad photo then
  fails the run before anything is uploaded, and all bad photos are listed at once. Cost: rendered photos wait in memory
  for their upload.
- Never set `sharp.concurrency`: the number of threads changes the AVIF bytes, and so the file names.
- Dither PRNG is mulberry32 (deterministic output). Cost if wrong: none, outputs regenerate.
- `--no-upload` writes its manifest to `.out/manifest.json` only and never touches the committed `manifest.json`, which
  must never point at files that are not in R2.
- A real upload run refuses a published photo with empty `alt` before rendering anything; `--no-upload` accepts it,
  because the first run writes the sidecar with an empty `alt`.
- `process` never deletes from R2. Deleting happens in the prune step after a successful `wrangler deploy`, so the live
  site never points at deleted images. Cost if wrong: orphans linger if someone deploys with plain `wrangler deploy`.
- A real `process` run lists the bucket once and renders and uploads again any unchanged photo whose files are missing
  (a reverted or restored `manifest.json` after a prune). `--no-upload` does not list, so it cannot spot them.
- R2 checksum options (`WHEN_REQUIRED`) left out, per Cloudflare's aws-sdk-js-v3 page; the first real upload worked
  without them.

## Browser display (owner, see docs/spikes/browser.md)

- No CSS `filter` on gain-map images.
- Grid thumbnails are always SDR, at full brightness, with no rollover. HDR ones did not work well (owner, 2026-12-26).
  Before that they were dimmed (SDR) or held to SDR (HDR) until hovered or focused; removed. (Owner, 2026-12-25.) They
  are separate SDR files, not HDR ones under `dynamic-range-limit`, so no gain map is downloaded.
- Only photos in the viewer are HDR. The photo title was once drawn brighter than SDR white by clipping an HDR image to
  the text; removed as buggy (owner, 2026-12-24). It is plain white text with the panel shadow, like the other panels.
- Panel text has three light stacked shadows that fall down from it, each lower and softer than the last
  (`--text-shadow-panel` in `src/styles/global.css`), and still no background. They replaced dark halos centred on the
  text; the values are set by eye (owner, 2026-12-26). The `overlay` blend mode was tried and dropped: it cannot darken
  white, so the text vanished over the bright windows of `berliner-dom`.
- A photo that is bright behind the panels can have black panel text without a shadow (`top_panel_black`, which includes
  the site header, and `bottom_panel_black` in `photo.yaml`; owner, 2026-12-26). Only while the photo fills the window:
  a fitted photo has black bars, where the header links, shown there on keyboard focus, would vanish in black.
- Pinch-zoom is off on every page, the grid included: `touch-action` on the root, `maximum-scale=1, user-scalable=no` in
  the viewport meta. This fails Lighthouse's meta-viewport audit on purpose, and that axe rule is disabled in
  `e2e/a11y.spec.ts` for this reason only.

## Grid and viewer

- Grid tiles never crop a photo: row height is clamped so a tile is always the photo's own ratio; a lone wide tile may
  leave a ragged row. Cost if wrong: slightly ragged rows.
- The static grid stays invisible until the client layout sets `data-layout` (a `<noscript>` style and a 2 s CSS
  fallback reveal it anyway). Without that, the grid jumped on load (CLS 0.9 with 24 photos). Cost: LCP waits for the
  module script, but on a slow phone the largest image arrives later than the script.
- Only one visible `main` landmark on the page at a time.
- Of the first six grid tiles only the widest loads with `fetchpriority="high"` (owner, 2026-12-27): it is most likely
  the largest image on the first screen. Marking the first tile too, as before, cost 0.5-0.8 s on a desktop over a slow
  link.
- The static grid carries each photo's thumbhash (`data-thumbhash`), not the placeholder image made from it; the client
  draws them when it lays the grid out (owner, 2026-12-27). As images they were 127 of the page's 137 KB with 47 photos,
  2.5 KB more per photo, and they were hidden until the script ran anyway. Cost: without JavaScript the tiles are plain
  until their photos load.
- `/photos` scores 99-100 on mobile Lighthouse with a simulated LCP of 1.8-2.0 s with 47 photos, under the 2.5 s target.
  (A local build, images served locally too, 2026-12-28.) To compare changes, slow the connection itself down, with a
  proxy: Chrome's own throttling shares it equally between files and ignores their priority. Revisit if Search Console's
  real-visitor data shows a slow grid.
- Photos are also rendered at 320 and 640 px, for the grid (owner, 2026-12-27). In Chromium with 47 photos, together
  with the next point, the whole grid went from 1441 to 765 KB on a 1x desktop, 2572 to 2080 KB at iPhone size and 3662
  to 2335 KB on a 2x laptop. A 720 px step alone was estimated to change little: tiles that use the 480 px file would
  move up to it. Cost: 140 more files in R2, 5.4 MB.
- A grid photo keeps the file it has if that has at least 80% of the pixels its tile needs (owner, 2026-12-27). The
  static page guesses each tile's width, and one to four of the first six photos used to load a second time, at another
  size, once the client laid the grid out. A photo still on its way is judged when it arrives: until then Chrome leaves
  `currentSrc` empty.
- With the info panels hidden, the title and the header links stay available to screen readers (visually clipped), and
  hiding announces "Info hidden. Press I to show."
- The focus outline is switched by the site (`src/client/focus-outline.ts`), not left to `:focus-visible` alone, which
  also showed it when Esc closed a photo opened with the mouse. (Owner, 2026-12-25.) An arrow key pressed in the viewer
  counts as keyboard use, so the outline shows back at the grid. Without scripts the browser decides.
- The info panels are on at every page load; hiding them lasts until the page is left or reloaded. (Owner, 2026-12-27.)
  The choice was kept in `localStorage` before, so a visitor who once hid them found them hidden on the next visit too.
- A fitted photo shows no info panels, and the I key and a swipe up do nothing there; zooming in brings back what the
  visitor had. (Owner, 2026-12-27.) The header links still show on keyboard focus. The drift and fade use the values of
  the slide between photos (`DRIFT_PX` and `FADE_MS` in `panels.ts`); the I key still shows and hides them at once.
  Tried the same day and dropped: photos that start fitted, with a click for the panels and a double click for the zoom.
- The grid page's header is on photo pages too, the home page included, in place of a grid icon below the date that the
  owner did not like. (Owner, 2026-12-25.) There the name has an up arrow and leads to the grid; on the grid it leads to
  the home page. It hides with the info panels, but its links stay available to screen readers and show on keyboard
  focus. It is the same for every photo, so it stays in place when the photo changes, and only moves with the photo past
  the first and last one (owner, 2026-12-25). Its markup (`SITE_LINKS` in `panels.ts`) is apart from the grid page's: a
  changed label has to be changed in both.
- Text in the info panels cannot be selected. (Owner, 2026-12-25.) A click, tap or drag on a panel acts on the photo
  under it (owner, 2026-12-27; it did nothing before, which blocked the zoom); only links keep theirs. Only the I key
  hides them now (owner, 2026-12-25), and zooming out (owner, 2026-12-27).
- No blurbs. (Owner, 2026-12-28.) Photos had an optional short text at the bottom left; it was too busy on phones, and
  the owner found blurbs odd in general. `photo.yaml` has no `blurb` any more, and the RSS feed and the page
  descriptions use the `alt`. The nine texts are in git history (`git show 4668eb7:photos/<slug>/photo.yaml`). The
  bottom left stays free for something else, probably related photos by tag, which needs tags first.
- A photo that fails to load shows "This photo could not be loaded." instead of a blank page. Navigating to it requests
  the image again; there is no automatic retry while the visitor stays on it.
- A slow photo shows a ring that fills up with its download, not a spinner. (Owner, 2026-12-26.) An `<img>` cannot tell
  how far it is, so the viewer downloads the file with `fetch` and shows it from a `blob:` URL (`loading.ts`). That
  needs the CORS rule on the R2 bucket (`DEPLOY.md`); without it, or if the download fails, the image loads the plain
  way and there is no ring. Costs: "Save image as" suggests a meaningless file name, and a photo page opened directly
  has no ring for its first photo, which stays a plain `<img>` for speed: it shows the thumbhash meanwhile.
- The photo on screen downloads ahead of its neighbours. One left half way starts again from zero, behind the others: a
  browser cannot change the priority of a running download, and it would hold up the photo now on screen.
- The viewer always loads the file size for fill (cover) mode, so switching fit -> fill is never soft.
- A drag past the first or last photo starts at the speed of the pointer and slows to a stop at a fifth of the screen
  (rubber-band; `resist` in `gestures.ts`). (Owner, 2026-12-25.) A key press during a drag cancels it: the track goes
  back to rest and the rest of that pointer gesture does nothing.
- The panels drift 24 px on a slide instead of crossing the screen with the photo: small enough to read as a detail, and
  it leaves room for the date to trail the title by 50 ms. (24 px is a first guess, `DRIFT_PX` in `panels.ts`, used for
  the nudge too.) During a drag they do follow the pointer, slightly faster than the photo, on every photo and not only
  past the ends. (Owner, 2026-12-25.)
- Camera lines that are the same on both photos hold still on keys, clicks and swipes; only changed lines move. The line
  with the location and date does the same. (Owner, 2026-12-25.) A line is compared as a whole: moving only the ISO
  would shift the values beside it. The title, the date and each line are elements with their own graphics layers, for
  the same reason as the panels below.
- Dates on the site are in the American form, `August 3, 2018`, not the British `3 August 2018`. (Owner, 2026-12-26.)
  The YAML keeps `YYYY-MM-DD`.
- The bar between two photos looks like the one in iOS Photos. (Owner, 2026-12-25; 30% parallax was too much, 15% is
  right.) It is not an element over the photos: the slots stand 16 px apart, so the viewer's black background shows, and
  each photo lags inside its slot, which crops it. Nothing covers an HDR image.
- A drag down shows the real grid behind the photo, like the Windows 11 lock screen, and letting go slides the photo off
  the bottom of the screen; it does not shrink into its tile as with Esc. (Owner, 2026-12-25.) On a page opened straight
  on a photo the grid is built for the glimpse below, or at the first drag down (or Up arrow) if that comes sooner;
  tiles may show their thumbhash for a moment. A press that stays within 10 px may still be a tap, so it moves the photo
  but does not build or show the grid.
- A page opened straight on a photo gives one glimpse of the grid behind it, so that visitors know it is there. (Owner,
  2026-12-27.) It is the drag down played by itself. The grid is built as soon as the page has loaded, a second before
  the photo moves, but only the thumbnails of the first two rows on screen load then, and of a third where the photo
  uncovers one (owner, 2026-12-27): 30-660 KB with 47 photos. The rest wait for a drag, a key or a link to the grid.
  `loading="lazy"` does not do that by itself: browsers load lazy images far below the screen too, which was all 47, 1.3
  MB. Every page load shows the glimpse; nothing is stored.
- While the grid loads for the glimpse it is 1% of its size (`LOADING_SCALE` in `src/client/grid/depth.ts`), or a
  thumbnail behind the photo would count as the page's largest paint (LCP): 0.4-0.7 s instead of 0.15 s on the dev
  server. Chrome counts an image once, at its first painted size. Transparent, or beside the screen, it counted when it
  came into view, which was later still. So the glimpse also waits for the thumbnails it shows.
- The Up arrow opens the grid; Down only nudges, and is kept for later, with a panel at the bottom. (Owner, 2026-12-25.)
  In the grid, Up and Down move between rows, and only Enter and Space open the focused photo; Down opened it for a day,
  which left no key to move down a row. (Owner, 2026-12-26.) In a photo they match a swipe down and up, so Up slides the
  photo off the bottom instead of shrinking it into its tile as Esc does.
- Back at the grid, the photo's tile is scrolled into view once more in the next frame: going back in the history, the
  browser restores its own scroll position right after `popstate`, which is where the visitor opened the first photo.
- The grid behind a dragged photo is dimmed by a black layer between the two (`src/client/grid/depth.ts`), not by
  opacity or a filter on the grid, whose images were HDR then. With reduced motion it only fades and keeps its size.
  Once out, the grid stays up until the drag ends, all black while the photo is above its place: taking it down and up
  again there stuttered on a phone. A drag that only goes up never builds or draws it.
- The info panels keep their own graphics layers (`will-change: opacity`), or fading them with a drag redraws their text
  shadows at every step, which was slow on an iPad.
- A drag up resists and springs back like a drag past the last photo, to show that nothing is there yet. A view of
  related photos will use it later; dragging up also shows hidden panels, with a finger or a mouse (a touchscreen Mac
  may report a finger as a mouse), so that has to be settled then. (Owner, 2026-12-25.)
- Client navigation updates the canonical link, the title and `<meta name="description">` (the photo's `alt`, as on the
  static page; the grid and the entry page's own text are put back by `src/client/app.ts`). The `og:` and `twitter:`
  tags stay as the entry page rendered them.
- **Mouse cursors are images the browser draws** (CSS `cursor`), not an element that follows the mouse, which would lag
  and need code on every move. (Owner, 2026-12-25.)

## Styling (2026-12-20)

- Tailwind CSS v4 (CSS-first, `@tailwindcss/vite`), mixed with plain CSS. (Owner.) Utilities carry page layout, spacing
  and type in the `.astro` markup and in the few elements `app.ts` builds. The grid rules stay plain CSS
  (`src/client/grid/grid.css`, the state rules in `src/styles/global.css`): they are state selectors on attributes the
  client sets on a parent and keyframes, which read worse as variant chains.
- The info panels and the viewer's own elements are utilities too, which overrules the first version of this section.
  (Owner, 2026-12-24.) Three places build the panel markup (`PhotoView.astro`, `app.ts`, `panels.ts`), so its class
  strings live once, in `PANEL_CLASS` (`src/client/viewer/panels.ts`). `viewer.css` keeps the rules for the photo inside
  a frame, which can be the static page's own image, and the touch rule. Computed styles and screenshots were compared
  before and after. Cost if wrong: long class strings.
- No Preflight: only Tailwind's theme and utilities are imported, so browser defaults (heading sizes, list bullets,
  underlined links, content-box sizing) stay as they were. Pixel-identical screenshots of every page before and after
  the switch. Cost if wrong: turning Preflight on later means restyling headings, lists and links by hand.
- The plain CSS is unlayered and utilities sit in a layer, so a plain rule beats a utility on the same property. Class
  names the code and tests use as hooks (`grid`, `grid-header`, `viewer-*`, `pending`, `animating`) stay; `grid` is
  excluded from Tailwind's scan (`@source not inline`) because it is also a utility name.
- Fonts come from `fonts.vancura.dev` (`src/styles/fonts.css`), and only the weights the site uses are declared:
  InnovatorGrotesk Regular (the default text font: the 404 text) and Medium (header, date, camera panel), and SwearDeck
  Medium (`font-serif`: photo titles and the headings of the 404 and "No photos yet" pages). There is no bold and no
  italic, so use neither: the browser would fake both. (Owner, 2026-12-25; before that all nine InnovatorGrotesk weights
  and SwearDeck Bold were declared.) The grid header, site name included, is InnovatorGrotesk Medium in white 13 px
  (0.8125rem) capitals without underlines. (Owner, 2026-12-25.) Its class string is `HEADER_CLASS` in `panels.ts`; the
  date and camera panel share its small type (`SMALL_TEXT`) in normal case. `Base.astro` preloads InnovatorGrotesk
  Medium and SwearDeck Medium, the two on every photo page (the grid page preloads SwearDeck without using it, the 404
  page Medium); a preload must use the same URL as its `@font-face`, or the file downloads twice. Local stand-in fonts
  are scaled to nearly the same width and the same line height, so text hardly moves when the web font arrives. Cost if
  wrong: the preloads compete with the first photo.
- InnovatorGrotesk has no alpha, so the one in `Sony α7 III` comes from a local font (Arial, or Roboto on Android) at a
  fixed size. (Owner, 2026-12-25: it looks good, keep it.)
- Shared colours go in `@theme` (`--color-tile`); Tailwind scans `src/` only.
- `grid.css` uses native CSS nesting (no Sass or PostCSS). (Owner, 2026-12-21.) The build ships it unflattened. Cost if
  wrong: browsers without nesting (before Chrome 112, Safari 16.5, Firefox 117) drop those rules.

## Linting and formatting (2026-12-25)

- **Biome handles whole `.astro` files** through its experimental full support, so the unused-code, `useConst` and
  `useImportType` rules work there and markup is formatted. A Biome update may change that output.
- **`whitespaceSensitivity` stays `css`.** `ignore` gives tidier markup but deletes spaces between words and links.
  After a large re-indent, `pnpm run format` can need a second run to settle.
- **Two rules are off in `.astro`**: `useAnchorContent` (it misses `aria-label`; axe covers it) and `noImportantStyles`
  (the grid's `<noscript>` style needs `!important`).
- **YAML mistakes are caught by `scripts/lint-yaml.ts`**, using the `yaml` package the site already has: duplicate keys,
  undefined aliases and unknown tags, which Prettier lets through.

## Pages, URLs and hosting

- No contact page: the grid header links to the owner's site, `https://vancura.dev`, and `/contact` redirects there
  (301). (Owner, 2026-12-25.) That link, and a `<link>` in the head of every page, carry `rel="me author"`: the same
  person, and the author of these pages. `<meta name="author">` gives the name. A second `<link rel="me">` in the head
  points to `https://mastodon.design/@vancura`: Mastodon verifies the site only through a direct link back to the
  profile.
- URLs never end in a slash: Astro `trailingSlash: 'never'`, Workers `html_handling: drop-trailing-slash`, RSS links and
  GUIDs without a slash (fixed before anyone subscribed, since changing GUIDs later re-announces every item).
- `astro dev` gets a small Vite plugin (`devServer` in `astro.config.mjs`) so that it matches the built site: it
  redirects a trailing slash (Astro alone answers 404), and it clears Astro's cached photo list when a `photo.yaml` or
  `manifest.json` changes, so a photo added while the server runs has its own page at once. The cache clear sends
  `astro:content-changed`, an internal Astro event; `e2e/dev-server.spec.ts` fails if an update drops it.
- Old Framer pages `/berlin` and `/shining-people` redirect (301) to `/photos`. Cost if wrong: they could land on
  specific photos instead.
- The production route (`vancura.photos` custom domain) is attached in the Cloudflare dashboard, not in
  `wrangler.jsonc`, so a deploy could not take over the domain before the owner switched it. Cost: the config is not the
  source of truth for the route.
- Analytics is Plausible. (Owner, 2026-12-25.) Its script counts `pushState` but not `replaceState`, which photo to
  photo uses, so `navigate` in `app.ts` sends that pageview itself. Cost: holding an arrow key counts every photo it
  passes. Goals are listed in `DEPLOY.md`.
- No favicon until the owner redesigns it; the placeholder and its generator script were removed. (Owner, 2026-12-27.)
  Cost: browsers show their default icon, and their own request for `/favicon.ico` gets a 404.
- Domain switched from Framer on 2026-12-20, www redirected to the apex, Always Use HTTPS on. (Owner.)
