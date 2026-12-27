import { thumbHashToDataURL } from 'thumbhash';
import type { ClientPhoto } from '../../lib/client-photo';
import { glimpseLoaded, hidePeek, navigate, peekGrid } from '../app';
import { loadPhotos } from '../data';
import { setDescription } from '../description';
import { slideDepth } from '../grid/depth';
import { FIT_TOGGLE_MS, setRect, toggleFit } from './fit-toggle';
import type { Rect } from './geometry';
import { fitRect, pickSource } from './geometry';
import type { Axis, Intent, PointerKind } from './gestures';
import { AXIS_MIN_PX, classifyGesture, RESIST_FRACTION, resist, TAP_MAX_PX, zoneAt } from './gestures';
import { download, progressRing } from './loading';
import { loadOrder, navMode, neighbours } from './nav';
import {
    crossfadePanels,
    DRIFT_PX,
    dimPanels,
    headerShift,
    renderPanels,
    setPanelsVisible,
    shiftPanels,
    slideHeader,
    slidePanels,
    zoomPanels,
} from './panels';
import './viewer.css';

/**
 * Control over a mounted viewer. `goTo` shows the photo at an index, sliding if it is a direct neighbour and `animate`
 * is asked for; `destroy` stops the viewer and removes its photos, but leaves the panels in the page.
 */
export type ViewerHandle = { goTo(index: number, mode: 'animate' | 'jump'): void; destroy(): void };

/**
 * One of the three positioned photo holders; `frame` carries the thumbhash and gets the fill/fit rect, `load` cancels the
 * photo's download, `urgent` is true while that download goes ahead of the others.
 */
export type Slot = {
    el: HTMLDivElement;
    frame: HTMLDivElement;
    img: HTMLImageElement | null;
    index: number | null;
    load: AbortController | null;
    urgent: boolean;
};

const SLIDE_MS = 300;
const BAR_PX = 16; // the black bar between two photos: the viewer's background, seen between their slots
const PARALLAX = 0.15; // how much slower than the bar a photo moves, so that it seems to pass behind it
const GRADIENT_PX = 60; // the gradient on top of the photo, see global.css

const FAILED_TEXT = 'This photo could not be loaded.';
const HIDDEN_TEXT = 'Info hidden. Press I to show.';
const RING_DELAY_MS = 500; // a photo that loads faster never shows the ring
const HINT_DELAY_MS = 500; // screen readers skip text that is in a live region from the start

const GLIMPSE_DELAY_MS = 1000; // after the page has loaded
const GLIMPSE_RETRY_MS = 200; // while the thumbnails are not there yet
const GLIMPSE_DEPTH = 0.3; // how far down the photo goes, of the window's height
const GLIMPSE_MIN_PX = 220; // but at least this, or a phone held sideways shows little more than the grid's header
const GLIMPSE_TIMING = { duration: 500, easing: 'ease-in-out' }; // each way
const GLIMPSE_HOLD_MS = 300;

/** Fired on the viewer root by a swipe up; it shows the panels, unless the photo is fitted. */
export const SHOW_PANELS_EVENT = 'viewer:show-panels';

// Pointer input on these belongs to them, not to the photo. The info panels are not among them: a press goes through.
const NOT_VIEWER = 'a, button, input, textarea, select';

/** The visitor's choice. It outlives the viewer, but is not stored: every page load starts with the panels on. */
let panelsVisible = true;

/** True for an element the visitor can type into, where keys must not control the viewer. */
const editable = (t: Element | null): boolean =>
    t !== null && (t.closest('input, textarea, select') !== null || (t instanceof HTMLElement && t.isContentEditable));

const pointerKind = (t: string): PointerKind => (t === 'touch' || t === 'pen' ? t : 'mouse');

/** CSS background-image value for a thumbhash (base64), or `none`. */
export const placeholder = (b64: string): string =>
    b64 ? `url(${thumbHashToDataURL(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)))})` : 'none';

/**
 * Removes an image and cancels its download. srcset goes first so the browser does not pick another candidate; removing
 * src cancels an in-flight load.
 */
function dropImage(img: HTMLImageElement): void {
    URL.revokeObjectURL(img.src); // frees a downloaded file; does nothing for other URLs

    img.removeAttribute('srcset');
    img.removeAttribute('src');
    img.remove();
}

/** An empty photo holder, not yet in the page. */
function makeSlot(): Slot {
    const el = document.createElement('div');

    el.className = 'viewer-slot absolute inset-0 overflow-hidden';

    const frame = document.createElement('div');

    frame.className = 'viewer-frame absolute bg-size-[100%_100%]';

    el.append(frame);

    return { el, frame, img: null, index: null, load: null, urgent: false };
}

/**
 * Builds the full-screen viewer inside `root`, starting at `startSlug`, and connects its keys and gestures.
 *
 * Three slots hold the current photo and its two neighbours, side by side on a track, so the next photo is already
 * loaded when the visitor moves. Moving on re-uses the slots rather than making new ones. The image already on the
 * static page is taken over as it is, so it neither reloads nor flashes. Throws if `startSlug` is not in `photos`.
 */
export function mountViewer(root: HTMLElement, photos: ClientPhoto[], startSlug: string): ViewerHandle {
    let current = photos.findIndex((p) => p.slug === startSlug);

    if (current < 0) {
        throw new Error(`viewer: ${startSlug} is not in /photos.json`);
    }

    /** The photo at an index; throws instead of returning undefined. */
    const photo = (i: number): ClientPhoto => {
        const p = photos[i];

        if (!p) {
            throw new Error(`viewer: no photo at index ${i}`);
        }

        return p;
    };

    const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    const track = document.createElement('div');

    track.className = 'viewer-track absolute inset-0 select-none';

    const slots = [makeSlot(), makeSlot(), makeSlot()];

    track.append(...slots.map((s) => s.el));

    // Keeps the photos beside this one out of sight. Not the root's job: the gradient above it has to show.
    const stage = document.createElement('div');

    stage.className = 'absolute inset-0 overflow-hidden';
    stage.append(track);

    const live = document.createElement('p');

    live.className = 'sr-only';
    live.setAttribute('aria-live', 'polite');

    let anim: Animation | null = null;
    let lags: Animation[] = []; // what the photos and panels do during a sideways slide, in step with `anim`
    let nudging = false; // `anim` is only the nudge at an end of the list: a key the other way still slides
    let mode: 'fill' | 'fit' = 'fill';
    let fitting = false;

    let drag: {
        id: number;
        x: number;
        y: number;
        t: number;
        type: PointerKind;
        axis: Axis | null;
        maybeTap: boolean;
        start: number;
        offset: number;
        pulled: number;
    } | null = null;

    let leaving = false; // the photo is sliding away to the grid
    let endCrossfade = (): void => {};
    let endPanelZoom = (): void => {};
    let cancelGlimpse = (): void => {};
    let mouseX: number | null = null; // where the mouse was last seen; null until it moves

    /** Where a photo sits on screen in the given mode, for the current window size. */
    const rectFor = (index: number, m: 'fill' | 'fit'): Rect => {
        const p = photo(index);

        return fitRect(p, { width: root.clientWidth, height: root.clientHeight }, m, p.focus);
    };

    /** Positions a slot's photo for the current mode and window size. Returns null for an empty slot. */
    function layout(slot: Slot): Rect | null {
        if (slot.index === null) {
            return null;
        }

        for (const a of slot.frame.getAnimations()) {
            a.cancel();
        } // a running fit toggle gives way to the new geometry

        const r = rectFor(slot.index, mode);

        setRect(slot.frame, r);

        return r;
    }

    /**
     * Points a slot at a photo (or at nothing); the image shows only once decoded, the thumbhash until then. `adopted` is
     * the static page's image, used instead of loading a new one.
     */
    function assign(slot: Slot, index: number | null, adopted?: HTMLImageElement | null): void {
        if (slot.img) {
            dropImage(slot.img);
        }

        slot.load?.abort();
        slot.load = null;
        slot.urgent = false;
        slot.el.querySelector('.viewer-error')?.remove();
        slot.img = null;
        slot.index = index;
        slot.el.hidden = index === null;

        const rect = layout(slot);

        if (index === null || !rect) {
            slot.frame.style.backgroundImage = 'none';

            return;
        }

        const p = photo(index);

        slot.frame.style.backgroundImage = placeholder(p.thumbhash);

        const img = adopted ?? document.createElement('img');

        img.draggable = false; // a mouse drag swipes; it must not start a native image drag

        slot.img = img;
        slot.frame.append(img);

        if (adopted) {
            // the static page's image, already loaded and shown, unless it failed to load
            if (adopted.complete && adopted.naturalWidth === 0) {
                fail(slot, adopted, adopted.currentSrc, new Error('the entry image did not load'), FAILED_TEXT);
            }

            return;
        }

        img.alt = p.alt;
        img.className = 'pending';

        // Always the file for fill: it is never smaller than fit, so toggling to fill later is not soft.
        const w = pickSource(p.sources, rectFor(index, 'fill').width, devicePixelRatio);
        const url = p.sources.find((s) => s.w === w)?.url;

        if (!url) {
            return;
        }

        slot.load = new AbortController();

        show(slot, img, url, slot.load.signal).then(
            () => {
                if (slot.img === img) {
                    img.classList.remove('pending');
                }
            },
            (e: unknown) => {
                // reached by navigation: the title goTo announced stays with the message
                if (slot.img === img) {
                    fail(slot, img, url, e, `${p.title}. ${FAILED_TEXT}`);
                } // else cancelled on purpose
            },
        );
    }

    /**
     * Downloads and decodes a photo, with a ring that shows how far the download is once it takes a while. If the
     * download fails, the image loads the plain way, without the ring; it rejects if that fails too, or if the slot was
     * given another photo.
     */
    async function show(slot: Slot, img: HTMLImageElement, url: string, signal: AbortSignal): Promise<void> {
        const ring = progressRing();
        const timer = setTimeout(() => slot.el.append(ring.el), RING_DELAY_MS);

        const removeRing = (): void => {
            clearTimeout(timer);
            ring.el.remove();
        };

        // Not left to `finally`: Chrome may never settle `decode()` of an image that lost its file.
        signal.addEventListener('abort', removeRing);

        try {
            // The neighbours must not slow down the photo on screen.
            slot.urgent = slot.index === current;

            const priority = slot.urgent ? 'high' : 'low';

            const file = await download(url, { signal, priority }, ring.set).catch((e: unknown) => {
                if (!signal.aborted) {
                    console.warn(`viewer: no loading progress for ${url}`, e);
                }

                return null;
            });

            signal.throwIfAborted();

            if (!file) {
                removeRing(); // the browser does not tell how far a plain load is
            }

            img.src = file ? URL.createObjectURL(file) : url;

            await img.decode();
        } finally {
            removeRing();

            if (slot.img === img) {
                slot.urgent = false;
            }
        }
    }

    /**
     * A photo that cannot load shows a message instead of a blank slot; navigation keeps working. `announce` is what
     * screen readers hear, if the photo is the current one.
     */
    function fail(slot: Slot, img: HTMLImageElement, url: string, e: unknown, announce: string): void {
        console.error(`viewer: could not load ${url}`, e);

        img.classList.add('pending');

        const msg = document.createElement('p');

        msg.className =
            'viewer-error pointer-events-none absolute inset-x-0 bottom-1/2 m-0 px-6 text-center text-shadow-[0_1px_6px_#000]';
        msg.textContent = FAILED_TEXT;

        slot.el.append(msg);

        if (slot.index === current) {
            live.textContent = announce;
        }
    }

    /**
     * Loads the photo at `index` and its neighbours. Keeps slots already holding a wanted photo; reuses the rest in load
     * order; empties what is left.
     */
    function render(index: number, direction: 1 | -1): void {
        // A photo left half way would go on ahead of this one, and a running download cannot be moved back: load it anew.
        for (const s of slots) {
            if (s.urgent && s.index !== index) {
                assign(s, null);
            }
        }

        const wanted = loadOrder(index, direction, photos.length);
        const free = slots.filter((s) => s.index === null || !wanted.includes(s.index));

        for (const i of wanted) {
            if (slots.some((s) => s.index === i)) {
                continue;
            }

            const slot = free.shift();

            if (slot) {
                assign(slot, i);
            }
        }

        for (const s of free) {
            if (s.index !== null) {
                assign(s, null);
            }
        }

        for (const s of slots) {
            s.el.inert = s.index !== index;
        } // off-screen neighbours stay out of the a11y tree

        // The shared element of the grid <-> photo view transition (app.ts); only one element may carry the name.
        for (const s of slots) {
            s.frame.style.viewTransitionName = s.index === index ? 'photo' : '';
        }

        for (const s of slots) {
            s.el.style.transform = `translate3d(calc(${(s.index ?? index) - index} * (100% + ${BAR_PX}px)), 0, 0)`;
        }
    }

    /**
     * Moves the whole viewer, panels included, down by `px` to uncover the grid, or up (negative) with nothing behind it.
     * Without `peek` the grid stays out: a press that may still be a tap must not build it. `putBack` ends it.
     */
    function pull(px: number, peek: boolean): void {
        root.style.transform = `translate3d(0, ${px}px, 0)`;

        if (peek) {
            peekGrid(px / root.clientHeight);
        }
    }

    /** Puts a pulled viewer back over the grid, at once. */
    function putBack(): void {
        leaving = false;

        root.style.transform = '';

        hidePeek();
    }

    /** Ends a running slide at once, with the photo in its final place, and calls off a glimpse still to come. */
    function stop(): void {
        cancelGlimpse();

        anim?.cancel();
        anim = null;

        for (const a of lags) {
            a.cancel();
        }

        lags = [];
        nudging = false;

        track.classList.remove('animating');

        putBack();
    }

    /**
     * How far a photo is behind its slot while the track is at `px`, as a CSS `translate`: that leaves `transform` to the
     * fill <-> fit toggle. Nothing under reduced motion.
     */
    function lag(slot: Slot, px: number): string {
        if (reducedMotion.matches) {
            return '';
        }

        const slotX = ((slot.index ?? current) - current) * (root.clientWidth + BAR_PX) + px;

        return `${-PARALLAX * slotX}px`;
    }

    /** Whether the track at `px` is pulled past the first or the last photo. */
    function pastEnd(px: number): boolean {
        const { prev, next } = neighbours(current, photos.length);

        return (px > 0 && prev === null) || (px < 0 && next === null);
    }

    /** The photo the track at `px` is pulled towards; none past the ends. */
    const towards = (px: number): ClientPhoto | undefined => photos[current - Math.sign(px)];

    /** Where the site header is while the track is at `px`: it goes along only past the first or the last photo. */
    const headerX = (px: number): number => (pastEnd(px) ? px : 0);

    /** Puts the track and the panels at `px`, with the photos lagging behind them; 0 is at rest. */
    function moveTrack(px: number): void {
        track.style.transform = px ? `translate3d(${px}px, 0, 0)` : '';

        for (const s of slots) {
            s.frame.style.translate = px ? lag(s, px) : '';
        }

        shiftPanels(root, px, headerX(px), towards(px));
    }

    /**
     * Slides the track from the first position in `path` through any others and back home; no-op under reduced motion. The
     * panels go along, unless `withPanels` is false: the photo changes, and so do they (`crossfadePanels`). The site header
     * has a path of its own, as long as `path`.
     */
    function slideHome(path: number[], withPanels = true, headerPath = path.map(headerX)): void {
        if (reducedMotion.matches) {
            return;
        }

        track.classList.add('animating');

        // Slows down into each position, and starts gently from one it stopped at.
        const home = (from: number[]) => [...from, 0].map((px, i) => ({ px, easing: i ? 'ease-in-out' : 'ease-out' }));
        const steps = home(path);

        anim = track.animate(
            steps.map(({ px, easing }) => ({ transform: `translate3d(${px}px, 0, 0)`, easing })),
            SLIDE_MS,
        );

        lags = slots.map((s) =>
            s.frame.animate(
                steps.map(({ px, easing }) => ({ translate: lag(s, px), easing })),
                SLIDE_MS,
            ),
        );

        if (withPanels) {
            lags.push(
                ...slidePanels(
                    root,
                    steps.map(({ px, easing }) => ({ translate: `${px}px`, easing })),
                    SLIDE_MS,
                    towards(path.at(-1) ?? 0),
                ),
            );
        }

        lags.push(
            ...slideHeader(
                root,
                home(headerPath).map(({ px, easing }) => ({ translate: `${px}px`, easing })),
                SLIDE_MS,
            ),
        );

        anim.onfinish = stop;
    }

    /**
     * There is no photo that way (1: after the last, -1: before the first): the photo and panels give a little and come
     * back. `offsetPx` is where a shaky tap left the track.
     */
    function nudge(direction: 1 | -1, offsetPx = 0): void {
        stop();

        nudging = true;

        slideHome([offsetPx, -direction * DRIFT_PX]);
    }

    /** Nothing is below the photo yet: the whole viewer gives a little upwards, as with a drag up, and comes back. */
    function nudgeUp(): void {
        if (reducedMotion.matches) {
            return;
        }

        nudging = true;

        // The same easing as `slideHome`.
        anim = root.animate(
            [
                { transform: 'translate3d(0, 0, 0)', easing: 'ease-out' },
                { transform: `translate3d(0, ${-DRIFT_PX}px, 0)`, easing: 'ease-in-out' },
                { transform: 'translate3d(0, 0, 0)' },
            ],
            SLIDE_MS,
        );

        anim.onfinish = stop;
    }

    /**
     * Slides a pulled viewer from `fromPx` to `toPx`, and the grid behind it if it shows, then calls `done`; at once under
     * reduced motion. A slide that is cut short does not call it.
     */
    function slideViewer(
        fromPx: number,
        toPx: number,
        done: () => void,
        timing: KeyframeAnimationOptions = { duration: SLIDE_MS, easing: 'ease-out' },
    ): void {
        if (reducedMotion.matches) {
            return done();
        }

        anim = root.animate(
            [{ transform: `translate3d(0, ${fromPx}px, 0)` }, { transform: `translate3d(0, ${toPx}px, 0)` }],
            timing,
        );

        anim.onfinish = done;

        if (fromPx > 0) {
            slideDepth(fromPx / root.clientHeight, toPx / root.clientHeight, timing);
        }
    }

    /** Slides a pulled-down viewer off the bottom of the screen, which leaves the grid behind it. */
    function slideAway(fromPx: number): void {
        const out = root.clientHeight + GRADIENT_PX;

        leaving = true;

        pull(out, true); // it stays there until the grid takes over: going back in the history is not instant

        slideViewer(fromPx, out, toGrid);
    }

    /**
     * Shows that there is a grid: once the page has loaded and the visitor has done nothing for a moment, the photo goes
     * down a little as if dragged, and comes back by itself. Any press or key before that calls it off.
     */
    function glimpseGrid(): void {
        if (reducedMotion.matches) {
            return;
        }

        const waiting = new AbortController();
        const { signal } = waiting;
        const { dataset } = document.documentElement;

        const depth = (): number => Math.max(root.clientHeight * GLIMPSE_DEPTH, GLIMPSE_MIN_PX);

        let timer = 0;

        const play = (): void => {
            if (!glimpseLoaded()) {
                timer = window.setTimeout(play, GLIMPSE_RETRY_MS);

                return;
            }

            waiting.abort();

            const px = depth();

            nudging = true;

            pull(px, true); // it stays there between the two slides

            slideViewer(
                1,
                px,
                () => slideViewer(px, 0, stop, { ...GLIMPSE_TIMING, delay: GLIMPSE_HOLD_MS }),
                GLIMPSE_TIMING,
            );
        };

        const prepare = (): void => {
            // A tab opened in the background waits until it is looked at.
            if (document.hidden) {
                document.addEventListener('visibilitychange', prepare, { once: true, signal });

                return;
            }

            dataset['loadingGrid'] = String(depth()); // which thumbnails to load, see `peekGrid`

            peekGrid(1 / root.clientHeight); // still covered by the photo: its images load during the wait

            timer = window.setTimeout(play, GLIMPSE_DELAY_MS);

            signal.addEventListener('abort', () => {
                clearTimeout(timer);

                delete dataset['loadingGrid'];
            });
        };

        cancelGlimpse = () => waiting.abort();

        addEventListener('pointerdown', stop, { capture: true, signal });
        addEventListener('keydown', stop, { capture: true, signal });

        if (document.readyState === 'complete') {
            prepare();
        } else {
            addEventListener('load', prepare, { once: true, signal });
        }
    }

    /**
     * Shows another photo and updates the panels, the title and the URL. Does nothing at the current photo or past the
     * ends. `offsetPx`: where a drag left the track, so the slide continues from under the finger.
     */
    function goTo(index: number, how: 'animate' | 'jump', offsetPx = 0): void {
        if (index === current || index < 0 || index >= photos.length) {
            return;
        }

        const direction = index > current ? 1 : -1;
        const slide = how === 'animate' && Math.abs(index - current) === 1;
        const headerPx = headerX(offsetPx) || headerShift(root); // pulled past an end by a drag, or by a nudge

        stop();
        endPanelZoom();

        current = index;

        updateCursor();

        // Ask again for a photo that failed earlier; if it fails once more, fail() shows and announces the message anew.
        const failed = slots.find((s) => s.index === index && s.el.querySelector('.viewer-error'));

        if (failed) {
            assign(failed, index);
        }

        render(index, direction);

        // Slots already sit at their new places: start the track one photo and bar back and slide it home.
        if (slide) {
            slideHome([direction * (root.clientWidth + BAR_PX) + offsetPx], false, [headerPx]);
        }

        const p = photo(index);
        const endPrevious = endCrossfade;

        if (slide && !reducedMotion.matches) {
            endCrossfade = crossfadePanels(root, p, direction, offsetPx, () => showInfo(p));
        } else {
            endCrossfade = () => {};

            showInfo(p);
        }

        endPrevious();

        live.textContent = p.title;

        void navigate({ kind: 'photo', slug: p.slug });
    }

    /** Puts a photo's details into the panels, the page title and the meta description. */
    function showInfo(p: ClientPhoto): void {
        rescueFocus();

        renderPanels(root, p);

        document.title = `${p.title} – Václav Vančura Photography`;

        setDescription(p.description);
    }

    /**
     * Moves focus from a blurb link to the photo view, before the link is hidden or replaced and the focus lost. The header
     * links need no help: they stay in the page and focusable (panels.ts).
     */
    function rescueFocus(): void {
        if (root.querySelector('[data-bottom]')?.contains(document.activeElement)) {
            root.tabIndex = -1;
            root.focus({ preventScroll: true });
        }
    }

    /** Shows the info panels if the visitor wants them, but never on a fitted photo; animated if it is `zooming`. */
    function updatePanels(zooming = false): void {
        const visible = panelsVisible && mode === 'fill';

        if (!visible) {
            rescueFocus();
        }

        endPanelZoom();
        endPanelZoom = () => {};

        if (zooming && panelsVisible && !reducedMotion.matches) {
            endPanelZoom = zoomPanels(root, visible);
        } else {
            setPanelsVisible(root, visible);
        }
    }

    /**
     * Shows or hides the info panels, keeps the choice for the next photo and tells screen readers. Does nothing on a
     * fitted photo, which has none.
     */
    function showPanels(visible: boolean): void {
        if (mode === 'fit') {
            return;
        }

        panelsVisible = visible;

        updatePanels();

        live.textContent = visible ? '' : HIDDEN_TEXT;
    }

    /** A link to the grid is a real one for no-JS and new tabs; a plain click takes the same path as Esc and swipe down. */
    function onClick(e: MouseEvent): void {
        const t = e.target instanceof Element ? e.target : null;

        const plain = e.button === 0 && !(e.metaKey || e.ctrlKey || e.shiftKey || e.altKey);

        if (plain && t?.closest('a[href="/photos"]')) {
            e.preventDefault();

            toGrid();
        }
    }

    /** Esc and swipe down. The router goes back when the photo was opened from the grid, else pushes /photos. */
    function toGrid(): void {
        if (leaving) {
            anim?.cancel(); // or its end would go to the grid again, one step too far back
            anim = null;
        } else {
            stop(); // a photo still springing back closes from its place, not from where it was let go
        }

        void navigate({ kind: 'grid' }, { transition: true });
    }

    /** Fill <-> fit for the current photo (animated); the panels, the other slots and later photos follow the mode. */
    function toggleMode(): void {
        const slot = slots.find((s) => s.index === current);

        if (fitting || !slot) {
            return;
        }

        const from = rectFor(current, mode);

        mode = mode === 'fill' ? 'fit' : 'fill';

        root.dataset['mode'] = mode;

        updateCursor();
        updatePanels(true);

        live.textContent = mode === 'fit' ? 'Fit' : 'Fill';

        for (const s of slots) {
            if (s !== slot) {
                layout(s);
            }
        }

        fitting = true;

        toggleFit(slot.frame, from, rectFor(current, mode), reducedMotion.matches ? 0 : FIT_TOGGLE_MS)
            .catch((e: unknown) => console.error('viewer: fill/fit toggle failed', e))
            .finally(() => (fitting = false));
    }

    /**
     * Carries out a gesture:
     *
     * - tap at the left or right edge, or a sideways swipe: previous or next photo; a tap nudges if there is none.
     * - tap in the centre: fill <-> fit.
     * - swipe up: show the panels, unless the photo is fitted.
     *
     * A swipe down is `slideAway`, not handled here.
     *
     * `offsetPx` is where the drag left the track; if the photo does not change, it springs back.
     */
    function act(intent: Intent, offsetPx: number): void {
        const { prev, next } = neighbours(current, photos.length);

        let target: number | null = null;

        if (intent.kind === 'tap' && intent.zone !== 'centre') {
            target = intent.zone === 'left' ? prev : next;
        }

        if (intent.kind === 'swipe' && intent.dir === 'left') {
            target = next;
        }

        if (intent.kind === 'swipe' && intent.dir === 'right') {
            target = prev;
        }

        if (target !== null) {
            return goTo(target, 'animate', offsetPx);
        }

        if (intent.kind === 'tap' && intent.zone !== 'centre') {
            return nudge(intent.zone === 'left' ? -1 : 1, offsetPx);
        }

        if (offsetPx !== 0) {
            slideHome([offsetPx]);
        } // spring back

        if (intent.kind === 'tap' && intent.zone === 'centre') {
            toggleMode();
        }

        if (intent.kind === 'swipe' && intent.dir === 'up') {
            root.dispatchEvent(new CustomEvent(SHOW_PANELS_EVENT));
        }
    }

    /**
     * Shows what the mouse can do where it is: a small disc during a drag, an arrow over an edge that leads to another
     * photo, nothing special over one that does not, else a zoom for the fill <-> fit click. Called on every change of
     * these, as the browser sends no move when a key makes it. The root is fixed at inset 0, so mouseX is already a
     * position within it.
     */
    function updateCursor(): void {
        const { prev, next } = neighbours(current, photos.length);
        const zone = mouseX === null ? 'centre' : zoneAt(mouseX / root.clientWidth);
        const dragging = drag?.axis ? 'grabbing' : '';

        const idle = {
            left: prev === null ? '' : 'w-resize',
            centre: mode === 'fill' ? 'zoom-out' : 'zoom-in',
            right: next === null ? '' : 'e-resize',
        };

        // Drawn in viewer.css. On the root, so that the panels show it too.
        root.dataset['cursor'] = dragging || idle[zone];
    }

    /**
     * Holds a moving photo, and the grid behind it, while a link on it is pressed: a link that slides away before the
     * release gets no click. By the speed, not `pause`: `play` would start a slide at its very end all over again.
     */
    function holdStill(): void {
        const moving = document.getAnimations();

        const setSpeed = (rate: number): void => {
            for (const a of moving) {
                a.playbackRate = rate;
            }
        };

        const released = new AbortController();

        setSpeed(0);

        for (const type of ['pointerup', 'pointercancel', 'contextmenu']) {
            addEventListener(
                type,
                () => {
                    released.abort();
                    setSpeed(1);
                },
                { signal: released.signal },
            );
        }
    }

    /** Starts a drag, unless the press is on a link or a button, or is not the main button or first finger. */
    function onPointerDown(e: PointerEvent): void {
        if (!e.isPrimary || e.button !== 0) {
            return;
        }

        if (e.target instanceof Element && e.target.closest(NOT_VIEWER)) {
            if (anim) {
                holdStill();
            }

            return;
        }

        // On the scrollbar of a long blurb, where it takes up space.
        if (
            e.target instanceof Element &&
            e.target.matches('[data-panel=blurb]') &&
            e.offsetX >= e.target.clientWidth
        ) {
            return;
        }

        if (leaving) {
            anim?.finish(); // on to the grid now: `stop` would bring the photo back

            return;
        }

        stop();

        root.setPointerCapture(e.pointerId); // keep getting the moves and the release outside the window

        drag = {
            id: e.pointerId,
            x: e.clientX,
            y: e.clientY,
            t: e.timeStamp,
            type: pointerKind(e.pointerType),
            axis: null,
            maybeTap: true,
            start: 0,
            offset: 0,
            pulled: 0,
        };
    }

    /**
     * Moves the photo along with a sideways drag, or the whole viewer with a drag down or up; the direction a drag starts
     * in stays until it ends. Without a drag, only updates the mouse cursor.
     */
    function onPointerMove(e: PointerEvent): void {
        if (e.pointerType === 'mouse') {
            mouseX = e.clientX;
        }

        if (!drag) {
            updateCursor();

            return;
        }

        if (e.pointerId !== drag.id) {
            return;
        }

        const dx = e.clientX - drag.x;
        const dy = e.clientY - drag.y;
        const far = Math.max(Math.abs(dx), Math.abs(dy));

        if (far >= TAP_MAX_PX) {
            drag.maybeTap = false; // for good, even if it comes back
        }

        if (!drag.axis && far >= AXIS_MIN_PX) {
            drag.axis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y';
            drag.start = AXIS_MIN_PX * Math.sign(drag.axis === 'x' ? dx : dy);

            updateCursor();
        }

        if (!drag.axis) {
            return;
        }

        // Measured from where the axis was set, so the photo does not jump there, nor stop when the drag turns back past it.
        const moved = (drag.axis === 'x' ? dx : dy) - drag.start;

        if (drag.axis === 'x') {
            // sideways, the photo resists past the first and last photo
            const atEnd = pastEnd(moved);

            drag.offset = atEnd ? resist(moved, root.clientWidth) : moved;

            moveTrack(drag.offset);

            dimPanels(root, atEnd ? Math.abs(drag.offset) / (root.clientWidth * RESIST_FRACTION) : 0);
        } else {
            // Down uncovers the grid; up leads nowhere yet, so it resists the same way.
            drag.pulled = moved < 0 ? resist(moved, root.clientHeight) : moved;

            pull(drag.pulled, !drag.maybeTap);

            dimPanels(root, Math.max(0, -drag.pulled) / (root.clientHeight * RESIST_FRACTION));
        }
    }

    /**
     * A key acted, maybe mid-drag: the drag is over, so the later moves and the release do nothing. Returns where it left
     * the track.
     */
    function cancelDrag(): number {
        if (!drag) {
            return 0;
        }

        const { offset } = drag;

        drag = null;

        updateCursor();

        moveTrack(0);

        putBack();

        dimPanels(root, 0);

        return offset;
    }

    /** Ends the drag and acts on it. A drag the browser cancelled only springs back. */
    function onPointerEnd(e: PointerEvent): void {
        if (!drag || e.pointerId !== drag.id) {
            return;
        }

        const d = drag;

        drag = null;

        if (d.type === 'mouse') {
            mouseX = e.clientX;
        }

        updateCursor();

        moveTrack(0);

        dimPanels(root, 0);

        if (e.type === 'pointercancel') {
            if (d.offset !== 0) {
                slideHome([d.offset]);
            }

            if (d.axis === 'y') {
                slideViewer(d.pulled, 0, stop);
            }

            return;
        }

        const g = { startX: d.x, dx: e.clientX - d.x, dy: e.clientY - d.y, dtMs: e.timeStamp - d.t };

        const intent = classifyGesture({
            ...g,
            width: root.clientWidth,
            height: root.clientHeight,
            pointerType: d.type,
            axis: d.maybeTap ? null : d.axis,
        });

        if (intent.kind === 'swipe' && intent.dir === 'down') {
            slideAway(d.pulled);
        } else {
            if (d.axis === 'y') {
                slideViewer(d.pulled, 0, stop);
            }

            act(intent, d.offset);
        }
    }

    /**
     * Keyboard: Left and Right change the photo, Up slides it away to the grid, Down only nudges it, Space, F or Z
     * toggles fill and fit, I toggles the panels (in fill), Esc returns to the grid.
     */
    function onKey(e: KeyboardEvent): void {
        if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) {
            return;
        }

        const target = e.target instanceof Element ? e.target : null;

        if (editable(target)) {
            return;
        }

        if (e.key === 'Escape') {
            e.preventDefault();

            cancelDrag();
            toGrid();

            return;
        }

        if (e.key === 'i' || e.key === 'I') {
            if (!e.repeat) {
                showPanels(!panelsVisible);
            }

            return;
        }

        if ([' ', 'f', 'F', 'z', 'Z'].includes(e.key)) {
            if (target?.closest('a, button')) {
                return;
            } // Space activates them

            e.preventDefault();

            const offset = cancelDrag();

            if (offset !== 0) {
                slideHome([offset]);
            }

            if (!e.repeat) {
                toggleMode();
            }

            return;
        }

        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
            return;
        }

        e.preventDefault();

        if (leaving) {
            anim?.finish(); // as in onPointerDown

            return;
        }

        if (e.key === 'ArrowUp') {
            cancelDrag();
            stop();

            leaving = true;

            // Starts like a drag down: the grid has to be scrolled to the tile before the slide scales it.
            pull(1, true);

            requestAnimationFrame(() => {
                // unless the viewer went away in the meantime
                if (leaving) {
                    slideAway(1);
                }
            });

            return;
        }

        if (e.key === 'ArrowDown') {
            if (!e.repeat && !anim && !drag) {
                nudgeUp();
            }

            return;
        }

        const { prev, next } = neighbours(current, photos.length);
        const to = e.key === 'ArrowRight' ? next : prev;

        if (to === null) {
            if (!e.repeat && !anim && !drag) {
                nudge(e.key === 'ArrowRight' ? 1 : -1);
            }

            return;
        }

        const how = navMode({
            animating: anim !== null && !nudging,
            repeat: e.repeat,
            reducedMotion: reducedMotion.matches,
        });

        goTo(to, how, cancelDrag());
    }

    /**
     * Fits every slot to the new window size. shortcut: re-lays out but does not re-pick the source size; fine until a
     * viewport grows past the loaded width.
     */
    const onResize = (): void => slots.forEach(layout);

    const [first] = slots;

    if (!first) {
        throw new Error('viewer: no slots');
    }

    root.prepend(stage);
    root.append(live);

    // The static page's image, unless it shows another photo (or was dropped by an earlier viewer).
    const entryImg = root.dataset['slug'] === startSlug ? root.querySelector<HTMLImageElement>(':scope > img') : null;

    assign(first, current, entryImg);

    // One that was not adopted shows another photo: its page was left before a viewer mounted. It would cover the track.
    root.querySelector(':scope > img')?.remove();

    render(current, 1);

    showInfo(photo(current)); // a root made by app.ts starts with empty panels

    root.dataset['mode'] = mode;

    updateCursor();

    updatePanels();

    setTimeout(() => {
        // Only if still hidden, and never over a title, a mode or a failure announced meanwhile.
        if (root.dataset['panels'] === 'hidden' && !live.textContent) {
            live.textContent = HIDDEN_TEXT;
        }
    }, HINT_DELAY_MS);

    const onShowPanels = (): void => showPanels(true);

    root.addEventListener(SHOW_PANELS_EVENT, onShowPanels);
    root.addEventListener('click', onClick);

    addEventListener('keydown', onKey);
    addEventListener('resize', onResize);

    root.addEventListener('pointerdown', onPointerDown);
    root.addEventListener('pointermove', onPointerMove);
    root.addEventListener('pointerup', onPointerEnd);
    root.addEventListener('pointercancel', onPointerEnd);

    // Only on a page opened straight on a photo: a visitor from the grid knows it.
    if (entryImg) {
        glimpseGrid();
    }

    return {
        goTo,
        destroy() {
            removeEventListener('keydown', onKey);
            removeEventListener('resize', onResize);

            root.removeEventListener('pointerdown', onPointerDown);
            root.removeEventListener('pointermove', onPointerMove);
            root.removeEventListener('pointerup', onPointerEnd);
            root.removeEventListener('pointercancel', onPointerEnd);
            root.removeEventListener(SHOW_PANELS_EVENT, onShowPanels);
            root.removeEventListener('click', onClick);

            endPanelZoom(); // it sets data-panels

            delete root.dataset['mode'];
            delete root.dataset['panels'];

            delete root.dataset['cursor'];

            stop();
            endCrossfade();

            moveTrack(0); // left mid-drag: the panels stay in the page
            dimPanels(root, 0);

            for (const s of slots) {
                assign(s, null);
            }

            stage.remove();
            live.remove();
        },
    };
}

type Mounted = { handle: ViewerHandle; photos: ClientPhoto[] };

/** The viewer, mounted or still mounting; unset while there is none. */
let ready: Promise<Mounted | null> | undefined;
let hides = 0; // a start that sees this change was hidden while it waited, and owns neither the root nor `ready`

/** Mounts the viewer. Resolves null, leaving the root alone, when hidePhoto ran before the viewer could mount. */
async function start(slug: string): Promise<Mounted | null> {
    const startedAt = hides;
    const root = document.querySelector<HTMLElement>('main[data-view=photo]');

    if (!root) {
        throw new Error('viewer: no photo markup on this page');
    }

    // Once the entry image has decoded, so /photos.json never competes with it (LCP); a failed one must not block the viewer.
    const entry = root.querySelector<HTMLImageElement>(':scope > img');

    await entry
        ?.decode()
        .catch((e: unknown) => console.error('viewer: the entry image did not load, mounting anyway', e));

    const photos = await loadPhotos();

    if (hides !== startedAt) {
        return null;
    }

    if (!photos.some((p) => p.slug === slug)) {
        throw new Error(`viewer: ${slug} is not in /photos.json`);
    }

    return { handle: mountViewer(root, photos, slug), photos };
}

/** The router's photo mount: shows `slug`, mounting the viewer on first use; resolves true once it is shown, false if it failed or was hidden first. */
export function showPhoto(slug: string): Promise<boolean> {
    const startedAt = hides;

    ready ??= start(slug).catch((e: unknown) => {
        if (hides === startedAt) {
            ready = undefined;
        }

        throw e;
    });

    return ready
        .then((mounted) => {
            if (!mounted) {
                return false;
            }

            const { handle, photos } = mounted;
            const index = photos.findIndex((p) => p.slug === slug);

            if (index < 0) {
                throw new Error(`viewer: ${slug} is not in /photos.json`);
            }

            handle.goTo(index, 'jump');

            return true;
        })
        .catch((e: unknown) => {
            console.error(
                'viewer: could not show the photo, staying on the static page (or loading it when there is none)',
                e,
            );

            return false;
        });
}

/** The router's grid mount: tears the viewer down; the next showPhoto mounts a fresh one. */
export function hidePhoto(): void {
    const r = ready;

    ready = undefined;

    hides++;

    void r?.then(
        (mounted) => mounted?.handle.destroy(),
        () => {}, // a failed start is already logged by showPhoto
    );
}
