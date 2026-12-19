# Browser spikes: HDR text and dynamic-range-limit

Throwaway pages in `spikes/browser/` (gitignored). `public/hdr-white.jpg` is a 16x16 gain-map JPEG whose HDR
rendition is maximum-boost white (hdrCapacityMax 5.62, peak 10000 nits).

## Questions

1. Spike 1 (`hdr-text.html`): does text clipped from `hdr-white.jpg` (`background-clip: text`) render visibly brighter
   than plain SDR white, and brighter than a bright HDR photo? Does a 1 px text shadow change that?
2. Spike 2 (`range-limit.html`): does `dynamic-range-limit: standard` + `brightness(0.8)` look SDR at rest? On
   hover/focus does `no-limit` + `brightness(1)` apply, and does it transition over 200 ms or snap?

## Results (owner, Pro Display XDR)

| Browser | Q1 clipped text brighter than SDR white | Q1 shadow effect | Q2 limit applies | Q2 transition or snap |
| ------- | --------------------------------------- | ---------------- | ---------------- | --------------------- |
| Chrome  |                                         |                  |                  |                       |
| Safari  |                                         |                  |                  |                       |

## Decision

(to fill in)
