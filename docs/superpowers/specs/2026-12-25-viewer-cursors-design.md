# Drawn mouse cursors

Approved by the owner on 2026-12-25, with the "Disc" set.

**Goal.** A new look for the viewer's five mouse cursors: zoom in, zoom out, previous, next and grabbing. What each one
means and when it shows stay the same.

**Added the same day.** A drawn hand over every link, first only over the photos in the grid: plain white with a thin
soft edge, clicking with the fingertip (11, 5). The owner picked it over a hand on a disc. Then a matching arrow (click
point 8, 5) as the plain cursor of the whole site, also at the sides of the first and last photo and over text.

**Not changing.** Touch, and the iPad, which shows its own round pointer whatever a page asks for.

## Approaches

- **Drawn by the browser** (CSS `cursor` with an image; picked). Nothing runs per frame and nothing lags, but a cursor
  is a still image of about 32 px.
- **Drawn by the page** (an element that follows the mouse, as Framer does). Can animate, but lags behind the mouse,
  needs more code, and shows next to the iPad's own pointer.

Of three drawn sets, the owner picked Disc, after trying Line on the site: a black sign on a white disc with a thin dark
edge, so it shows on any photo, and a smaller disc with a dot while grabbing. The others were Viewfinder (corner
brackets) and Line (thin white lines).

## How it works

- Each cursor is 32 x 32 px, the viewer's five with the click point in the middle. The PNGs in `src/client/cursors/`,
  one at 1x and one at 2x for each cursor, are painted by the owner in Photoshop. Not SVG, as Safari blurs SVG cursors.
  A repainted arrow or hand may need its click point moved, in `global.css` and in `e2e/pages.spec.ts`.
- `updateCursor` in `viewer.ts` sets `data-cursor` to a name, and `viewer.css` maps the name to its image. A browser
  that does not take the image shows its own cursor of that name. In `global.css`, the hand is a rule on links and the
  arrow one on the page root, which everything without a cursor of its own inherits. The images are kept in the CSS
  (`?inline`), as one fetched on first use shows the browser's own cursor until it arrives.

## Done when

All seven are sharp and change at the right moments in Safari, Chrome and Firefox on a Mac, and the iPad behaves as
before. Safari, Firefox and the iPad are checked by the owner.
