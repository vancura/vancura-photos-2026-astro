# Browser spikes: HDR text and dynamic-range-limit

Throwaway pages in `spikes/browser/` (deleted on 2026-12-20). `public/hdr-white.jpg` is a 16x16 gain-map JPEG whose HDR
rendition is maximum-boost white (hdrCapacityMax 5.62, peak 10000 nits).

## Questions

1. Spike 1 (`hdr-text.html`): does text clipped from `hdr-white.jpg` (`background-clip: text`) render visibly brighter
   than plain SDR white, and brighter than a bright HDR photo? Does a 1 px text shadow change that?
2. Spike 2 (`range-limit.html`): does `dynamic-range-limit: standard` + `brightness(0.8)` look SDR at rest? On
   hover/focus does `no-limit` + `brightness(1)` apply, and does it transition over 200 ms or snap?

## Results (owner, Pro Display XDR, 2026-12-19/20)

Pages: `hdr-text.html` / `hdr-text-2.html` (padded box, shadow on a layer behind) and `range-limit.html` /
`range-limit-2.html` (rows: A plain, B `dynamic-range-limit` only, C filter only, D limit + `brightness()`, E limit +
`filter: none` on hover).

| Browser            | Clipped HDR text                                   | Shadow                                               | `dynamic-range-limit` only (B) | With `filter` (C, D, E)                    |
| ------------------ | -------------------------------------------------- | ---------------------------------------------------- | ------------------------------ | ------------------------------------------ |
| Vivaldi (Chromium) | Super white, clearly above SDR white               | Fine on a layer behind                               | Perfect, smooth 200 ms fade    | C and E fade glitchy; D overblown on hover |
| Chrome             | Same grey as plain text (no HDR), default settings | -                                                    | Same as Vivaldi (first page)   | D overblown on hover                       |
| Safari             | Brighter than plain white, less than Vivaldi       | Fine on a layer behind                               | Correct, but snaps (no fade)   | Correct; C fades, D and E fade faster      |
| Firefox            | Plain white (no gain-map support)                  | First page: `text-shadow` turned the text near black | SDR, fine                      | SDR, fine                                  |

Findings that were page bugs, not browser limits:

- Descenders ("pp" feet) fell outside the element box, so the clipped background did not cover them. Fix: padding
  `0.15em 0 0.25em` on the clipped element.
- `text-shadow` paints over a `background-clip: text` fill and darkens the glyphs. Fix: the shadow goes on a duplicate,
  `aria-hidden` text layer behind the clipped text.

iPhone (Safari, LAN preview of the real site, Task 10 checklist): works perfectly, no complaints.

## Decision

- HDR text: use it. `background-clip: text` with `/hdr-white.jpg`, padded box, shadow on a layer behind. Browsers
  without HDR show plain white or grey text, which is the accepted fallback.
- Grid HDR highlight: `dynamic-range-limit: standard` at rest, `no-limit` on hover/focus, 200 ms transition, and no CSS
  `filter` on gain-map images (Chromium mis-renders HDR under a filter). Safari snaps instead of fading: accepted. SDR
  displays dim inactive tiles with a black overlay whose opacity transitions, not with `filter`.
- Pinch-zoom: off on every page, including the grid (owner, 2026-12-20). The site's layout breaks when zoomed, and the
  thumbnails are not worth zooming. Browser text-size settings still work.
