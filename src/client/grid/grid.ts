import type { ClientPhoto } from '../../lib/client-photo';
import { navigate } from '../app';
import { urlFor } from '../router';
import { placeholder } from '../viewer/viewer';
import { backY } from './depth';
import type { ArrowKey } from './keys';
import { nextIndex } from './keys';
import type { Box } from './layout';
import { layoutGrid } from './layout';
import './grid.css';

/**
 * Control over a mounted grid. `focus` moves keyboard focus to a photo's tile, scrolling it into view if needed;
 * `reveal` only scrolls, for a grid seen behind a dragged photo. A grid made on a photo page loads no thumbnails until
 * `load`: the rows in the top `depth` pixels of the screen and at least two, for the glimpse, or all (`Infinity`), for a
 * visitor who goes to the grid.
 */
export type GridHandle = {
    focus(slug: string): void;
    reveal(slug: string): void;
    load(depth: number): void;
};

const MIN_ROWS = 2;

/** The share of a tile's pixels that its file must have. */
const SHARP_ENOUGH = 0.8;

const ARROWS: readonly string[] = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'] satisfies ArrowKey[];

const isArrow = (key: string): key is ArrowKey => ARROWS.includes(key);

/**
 * One linked tile: the same markup as the static grid in src/pages/photos/index.astro, for a document that has none.
 */
function tileFor(p: ClientPhoto): HTMLAnchorElement {
    const a = document.createElement('a');

    a.href = urlFor({ kind: 'photo', slug: p.slug });
    a.dataset['slug'] = p.slug;
    a.dataset['later'] = ''; // see `load` in mountGrid
    a.dataset['thumbhash'] = p.thumbhash;

    const img = document.createElement('img');

    img.loading = 'lazy'; // before src, or the first request is eager
    img.alt = p.alt;
    img.width = p.width;
    img.height = p.height;

    const sources = p.thumbs ?? p.sources;

    img.srcset = sources.map((s) => `${s.url} ${s.w}w`).join(', ');

    const smallest = [...sources].sort((x, y) => x.w - y.w)[0];

    if (smallest) {
        img.src = smallest.url;
    }

    a.append(img);

    return a;
}

/**
 * Lets srcset pick the file for a tile `width` CSS pixels wide, unless `img` has one that will do: the static page
 * guesses the tiles' widths, and a slightly better file is not worth a second download.
 */
function fitFile(img: HTMLImageElement, width: number): void {
    if (img.loading === 'eager' && !img.complete) {
        return; // Chrome does not tell which file is on its way; the load event calls again
    }

    const file = img.complete && img.srcset.split(', ').find((s) => s.startsWith(`${img.currentSrc} `));
    const pixels = file ? Number.parseInt(file.slice(img.currentSrc.length), 10) : 0; // "<url> 960w"
    const sizes = `${Math.ceil(width)}px`;

    // Setting the same sizes again would fire another load event, and so on forever
    if (pixels < width * devicePixelRatio * SHARP_ENOUGH && img.sizes !== sizes) {
        img.sizes = sizes;
    }
}

/**
 * Lays the tiles in `root` out as justified, absolutely positioned rows, synchronously. `photos: null` adopts the
 * static grid as it is (same elements, images keep loading); otherwise the tiles are built from `photos` first.
 */
export function mountGrid(root: HTMLElement, photos: ClientPhoto[] | null): GridHandle {
    if (photos) {
        root.replaceChildren(...photos.map(tileFor));
    }

    const tiles = [...root.querySelectorAll<HTMLAnchorElement>(':scope > a[data-slug]')];

    const imgs = tiles.map((a) => {
        const img = a.querySelector('img');

        if (!img) {
            throw new Error(`grid: tile ${a.dataset['slug'] ?? '?'} has no image`);
        }

        img.draggable = false;

        return img;
    });

    // The width/height attributes are the photo's own size (the properties would be the rendered size).
    const ratios = imgs.map((img) => Number(img.getAttribute('width')) / Number(img.getAttribute('height')));

    for (const a of tiles) {
        a.tabIndex = -1;
        a.style.backgroundImage = placeholder(a.dataset['thumbhash'] ?? ''); // 5 KB each: too much for the static page
    }

    let boxes: Box[] = [];

    imgs.forEach((img, i) => {
        img.addEventListener('load', () => {
            const box = boxes[i];

            if (box) {
                fitFile(img, box.width);
            }
        });
    });

    let width = -1;
    let windowWidth = -1;
    let frame = 0;

    /** Lays the grid out if it shows, or if a dragged photo uncovers it for the first time or after a window resize. */
    function layout(): void {
        frame = 0;

        // Under the viewer the page scrollbar goes away and the hidden grid widens; keep its layout (and the scroll
        // position) until it shows again. focus() lays it out for a resize that happened meanwhile, reveal() too: only
        // the window's own width counts there, not the missing scrollbar.
        const { dataset, style } = document.documentElement;

        if (dataset['show'] !== 'photo') {
            return place();
        }

        if (dataset['peek'] === undefined || innerWidth === windowWidth) {
            return;
        }

        // For the width it will have once the photo is gone, or it would shift then: with the page's scrollbar, which
        // may only appear once the tiles are placed.
        style.overflow = 'visible';

        place();
        place();

        style.overflow = '';
    }

    /** Positions every tile for the current width; does nothing if the width is unchanged. */
    function place(): void {
        if (root.clientWidth === width) {
            return;
        } // our own height change also lands here

        width = root.clientWidth;
        windowWidth = innerWidth;

        const result = layoutGrid(ratios, width, innerWidth);

        boxes = result.boxes;

        root.style.height = `${result.height}px`;

        boxes.forEach((b, i) => {
            const a = tiles[i];
            const img = imgs[i];

            if (!a || !img) {
                return;
            }

            Object.assign(a.style, {
                top: `${b.top}px`,
                left: `${b.left}px`,
                width: `${b.width}px`,
                height: `${b.height}px`,
            });

            fitFile(img, b.width);
        });
    }

    // Also catches a scrollbar appearing once the tiles make the page scroll.
    const observer = new ResizeObserver(() => {
        if (!frame) {
            frame = requestAnimationFrame(layout);
        }
    });

    /** The tile an event landed on, if it was one. */
    const tileOf = (t: EventTarget | null): HTMLAnchorElement | undefined => tiles.find((a) => a === t);

    /** Roving tabindex: whichever tile gets focus (keys, click, script) becomes the one in the tab order. */
    function onFocusIn(e: FocusEvent): void {
        const a = tileOf(e.target);

        if (!a) {
            return;
        }

        for (const t of tiles) {
            t.tabIndex = t === a ? 0 : -1;
        }
    }

    /** Whether a tile's middle is on screen, so that focusing it scrolls the page by half a tile at most. */
    function onScreen(a: HTMLAnchorElement): boolean {
        const { top, bottom } = a.getBoundingClientRect();
        const middle = (top + bottom) / 2;

        return middle > 0 && middle < innerHeight;
    }

    /**
     * The arrow keys move focus between tiles; Space opens the focused one, as Enter does by itself. With nothing
     * focused, Left and Right start at one on screen.
     */
    function onKey(e: KeyboardEvent): void {
        if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) {
            return;
        }

        const a = tileOf(e.target);

        if (a && e.key === ' ') {
            e.preventDefault();

            a.click();

            return;
        }

        if (!isArrow(e.key)) {
            return;
        }

        if (!a) {
            const sideways = e.key === 'ArrowLeft' || e.key === 'ArrowRight'; // up and down scroll the page

            if (sideways && e.target === document.body && document.documentElement.dataset['show'] === 'grid') {
                e.preventDefault();

                const last = tiles.find((t) => t.tabIndex === 0);

                (last && onScreen(last) ? last : (tiles.find(onScreen) ?? last))?.focus();
            }

            return;
        }

        e.preventDefault();

        tiles[nextIndex(boxes, tiles.indexOf(a), e.key)]?.focus();
    }

    /**
     * Opens a photo in the viewer. Enter on a focused tile arrives here as a click too. Modified clicks keep the
     * browser's new-tab behaviour.
     */
    function onClick(e: MouseEvent): void {
        const slug =
            e.target instanceof Element ? e.target.closest<HTMLElement>('a[data-slug]')?.dataset['slug'] : undefined;

        if (!slug || e.button !== 0 || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) {
            return;
        }

        e.preventDefault();

        void navigate({ kind: 'photo', slug }, { transition: true });
    }

    const tileWith = (slug: string): HTMLAnchorElement | undefined => tiles.find((a) => a.dataset['slug'] === slug);

    function focus(slug: string): void {
        layout(); // the returning tile must sit where the grid is laid out now, before it scrolls into view

        tileWith(slug)?.focus(); // scrolls only when the tile is out of view
    }

    function reveal(slug: string): void {
        layout();

        tileWith(slug)?.scrollIntoView({ block: 'nearest' });
    }

    /**
     * Lets thumbnails load. `loading="lazy"` alone does not hold them back: browsers load far ahead of the screen, which
     * was every photo of a short grid. Behind the photo the grid is smaller, which brings the end of the row above the
     * screen into view.
     */
    function load(depth: number): void {
        const onScreen = boxes.filter((b) => backY(root.offsetTop + b.top + b.height - scrollY) > 0).map((b) => b.top);
        const rows = [...new Set(onScreen)].filter((top, i) => i < MIN_ROWS || root.offsetTop + top < scrollY + depth);

        tiles.forEach((a, i) => {
            const top = boxes[i]?.top;

            if (depth === Infinity || (top !== undefined && rows.includes(top))) {
                delete a.dataset['later'];
            }
        });
    }

    root.dataset['layout'] = 'justified';

    const start = tiles[0];

    if (start) {
        start.tabIndex = 0;
    }

    layout();

    observer.observe(root);

    root.addEventListener('focusin', onFocusIn);
    document.addEventListener('keydown', onKey); // not on root: with nothing focused, keys go to the body
    root.addEventListener('click', onClick);

    return { focus, reveal, load };
}
