import type { ClientPhoto } from '../../lib/client-photo';
import { formatDate } from '../../lib/date';
import { TAP_MAX_PX } from './gestures';

/** The localStorage key that remembers whether the info panels are shown. */
export const PANELS_KEY = 'panels-visible';

/** The small type of the header, the date and the camera panel; each adds its own line height. */
const SMALL_TEXT = 'text-[13px] font-medium tracking-wide antialiased';

/** Tailwind classes of the site header, on the grid page (index.astro, app.ts) and over a photo (`PANEL_CLASS.site`). */
export const HEADER_CLASS = `flex justify-between uppercase select-none *:m-1 *:p-3 *:no-underline ${SMALL_TEXT} leading-4`;

/** What the blurb and camera panels share. */
const BOTTOM_PANEL = 'pointer-events-auto p-4 text-shadow-panel in-data-[panels=hidden]:invisible';

/**
 * Tailwind classes of the info panels: no background, white text with a shadow; positions never overlap down to 320 px
 * wide. Shared by PhotoView.astro, app.ts and `renderPanels`, which all build this markup.
 */
export const PANEL_CLASS = {
    // The grid page's header, over the photo. Only its links take input. Hidden: the links stay in the accessibility
    // tree, visually clipped; the header shows itself when a keyboard user focuses one.
    site: `${HEADER_CLASS} pointer-events-none absolute inset-x-0 top-0 text-shadow-panel *:pointer-events-auto in-data-[panels=hidden]:not-has-[a:focus-visible]:sr-only`,

    // Starts where the header's links end. Hidden: the title (h1) stays in the accessibility tree, visually clipped.
    title: 'absolute top-11 left-0 box-border max-w-160 px-4 pt-3 pb-4 select-none text-shadow-panel in-data-[panels=hidden]:sr-only',

    heading: 'm-0 mb-1 font-serif text-[1.8rem] font-medium',

    // Not inline: it drifts when the photo changes, and `translate` skips inline elements.
    date: `${SMALL_TEXT} block leading-5`,

    // Blurb and camera: side by side, or stacked (camera above the blurb) up to and including 40rem, which max-sm: leaves
    // out. Only the panels take input, the photo stays tappable around them.
    bottom: 'pointer-events-none absolute inset-x-0 bottom-0 mb-0.5 flex items-end justify-between leading-6 select-none max-[40.01rem]:flex-col-reverse max-[40.01rem]:items-stretch',

    // The viewer root is touch-action: none; a long blurb must still scroll.
    blurb: `${BOTTOM_PANEL} max-h-[min(30vh,12rem)] max-w-160 touch-pan-y overflow-y-auto overscroll-contain text-balance`,

    // shrink-0: beside a long blurb, the blurb wraps instead. ml-auto: on the right without a blurb too.
    camera: `${BOTTOM_PANEL} ${SMALL_TEXT} ml-auto shrink-0 text-right leading-5 whitespace-pre-wrap`,
};

/** The links of the `site` panel, the same for every photo: the grid page's own, but the name leads up to the grid. */
export const SITE_LINKS =
    `<a href="/photos"><span class="max-sm:hidden">Václav Vančura Photography</span><span class="sm:hidden">Vančura Photos</span> <span aria-hidden="true">&uarr;</span><span class="sr-only">All photos</span></a>` +
    `<a href="https://vancura.dev" rel="me author">&rarr; <span class="max-sm:hidden">vancura.dev</span><span class="sm:hidden">Dev</span></a>`;

/** Stored choice; visible by default, also when storage is unreadable (private mode, blocked). */
export function readPanelsVisible(storage: Pick<Storage, 'getItem'>): boolean {
    try {
        return storage.getItem(PANELS_KEY) !== 'false';
    } catch {
        return true;
    }
}

/** Remembers the choice; a full or blocked storage only costs the persistence, so it is logged, not thrown. */
export function writePanelsVisible(storage: Pick<Storage, 'setItem'>, visible: boolean): void {
    try {
        storage.setItem(PANELS_KEY, String(visible));
    } catch (e) {
        console.warn('viewer: could not remember the panels choice', e);
    }
}

/**
 * Finds or creates the wrapper after the title panel. Blurb and camera share it so narrow screens can stack them.
 */
function bottom(root: HTMLElement, after: Element): HTMLElement {
    let el = root.querySelector<HTMLElement>('[data-bottom]');

    if (!el) {
        el = document.createElement('div');
        el.dataset['bottom'] = '';
        el.className = PANEL_CLASS.bottom;

        after.after(el);
    }

    return el;
}

/** Finds, creates or removes an optional panel so it matches the photo; blurb goes first, camera last. */
function panel(root: HTMLElement, name: 'blurb' | 'camera', wanted: boolean, title: Element): HTMLElement | null {
    let el = root.querySelector<HTMLElement>(`[data-panel=${name}]`);

    if (!wanted) {
        el?.remove();

        return null;
    }

    if (!el) {
        el = document.createElement('div');
        el.dataset['panel'] = name;
        el.className = PANEL_CLASS[name];

        bottom(root, title)[name === 'blurb' ? 'prepend' : 'append'](el);
    }

    return el;
}

/** Puts the photo's title, date, blurb and camera lines into the panels rendered by PhotoView.astro. */
export function renderPanels(root: HTMLElement, p: ClientPhoto): void {
    const title = root.querySelector('[data-panel=title]');

    if (!title) {
        throw new Error('viewer: no title panel');
    }

    const heading = title.querySelector('h1');

    if (heading) {
        heading.textContent = p.title;
    }

    const time = title.querySelector('time');

    if (time) {
        time.dateTime = p.date;
        time.textContent = formatDate(p.date);
    }

    const blurb = panel(root, 'blurb', p.blurbHtml !== undefined, title);

    if (blurb) {
        blurb.innerHTML = p.blurbHtml ?? '';
    } // pre-escaped by blurbToHtml at build time

    const camera = panel(root, 'camera', p.camera.length > 0, title);

    if (camera) {
        camera.textContent = p.camera.join('\n');
    }
}

/** Shows or hides all panels (CSS keys off the attribute). */
export function setPanelsVisible(root: HTMLElement, visible: boolean): void {
    root.dataset['panels'] = visible ? 'shown' : 'hidden';
}

/** Fades all panels with a drag that leads nowhere: 0 is as usual, 1 is invisible. They fade back in by CSS. */
export function dimPanels(root: HTMLElement, amount: number): void {
    root.toggleAttribute('data-dimmed', amount > 0);

    for (const el of root.querySelectorAll<HTMLElement>('[data-panel]')) {
        el.style.opacity = amount > 0 ? String(1 - amount) : '';
    }
}

/**
 * The two blocks that go with the photo: the title at the top, blurb and camera at the bottom. Not the site header, which
 * is the same for every photo and only moves past the first and last one.
 */
const blocks = (root: HTMLElement): HTMLElement[] => [
    ...root.querySelectorAll<HTMLElement>(':scope > [data-panel=title], :scope > [data-bottom]'),
];

const siteHeader = (root: HTMLElement): HTMLElement | null => root.querySelector('[data-panel=site]');

/** Holds the panels `px` to the side, along with a dragged photo, and the site header `headerPx`; 0 is at rest. */
export function shiftPanels(root: HTMLElement, px: number, headerPx: number): void {
    for (const el of blocks(root)) {
        el.style.translate = px ? `${px}px` : '';
    }

    const header = siteHeader(root);

    if (header) {
        header.style.translate = headerPx ? `${headerPx}px` : '';
    }
}

/** Moves all panels but the site header sideways through `keyframes`, in step with the photo. */
export function slidePanels(root: HTMLElement, keyframes: Keyframe[], ms: number): Animation[] {
    return blocks(root).map((el) => el.animate(keyframes, ms));
}

/** Moves the site header sideways through `keyframes`. */
export function slideHeader(root: HTMLElement, keyframes: Keyframe[], ms: number): Animation[] {
    const header = siteHeader(root);

    return header ? [header.animate(keyframes, ms)] : [];
}

/** How far to the side the site header is now, in px, also in the middle of a slide. */
export function headerShift(root: HTMLElement): number {
    const header = siteHeader(root);

    return header ? parseFloat(getComputedStyle(header).translate) || 0 : 0; // "none" at rest
}

const FADE_MS = 150; // out, and then in: together as long as the slide between two photos
const LATE_MS = 50; // how long the date and the bottom panels trail the title

/** How far the panels drift when the photo changes, and the nudge at the ends of the list. */
export const DRIFT_PX = 24;

/** What moves by itself when the photo changes: title, date, blurb and camera. */
const parts = (el: Element): HTMLElement[] => [
    ...el.querySelectorAll<HTMLElement>('[data-panel=title] > *, [data-bottom] > *'),
];

/** The title leads. */
const delayOf = (el: Element): number => (el.matches('h1') ? 0 : LATE_MS);

/**
 * Changes the panels with `render` at once, but shows it as the old ones fading out and then the new ones fading in,
 * both drifting the way the photo goes (`direction` 1: to the next one, so to the left). A copy of the old ones, for the
 * eyes only, stays on top meanwhile; if a drag left the panels at `offsetPx`, it goes on from there with the old photo.
 * Returns a function that ends it early.
 */
export function crossfadePanels(
    root: HTMLElement,
    direction: 1 | -1,
    offsetPx: number,
    render: () => void,
): () => void {
    const ghost = document.createElement('div');

    ghost.className = 'panel-ghost';
    ghost.inert = true;
    ghost.ariaHidden = 'true';

    for (const el of blocks(root)) {
        const copy = el.cloneNode(true) as HTMLElement;

        copy.style.opacity = getComputedStyle(el).opacity; // less than 1 if it is still fading back in after a drag
        ghost.append(copy);
    }

    // Where the old ones are now: on their way in, if an earlier change is still running.
    const from = parts(root).map((el) => {
        const { opacity, translate } = getComputedStyle(el);

        return { opacity, translate };
    });

    const copies = parts(ghost);
    const blurb = ghost.querySelector('[data-panel=blurb]');
    const scrolled = root.querySelector('[data-panel=blurb]')?.scrollTop ?? 0;

    for (const el of ghost.querySelectorAll('[data-panel], [data-bottom]')) {
        el.removeAttribute('data-panel'); // only the real panels answer to these
        el.removeAttribute('data-bottom');
    }

    render();

    root.append(ghost);

    if (blurb) {
        blurb.scrollTop = scrolled; // a copy starts at the top
    }

    copies.forEach((el, i) => {
        el.animate([from[i] ?? {}, { opacity: 0, translate: `${-direction * DRIFT_PX}px` }], {
            duration: FADE_MS,
            delay: delayOf(el),
            easing: 'ease-in',
            fill: 'both',
        });
    });

    if (offsetPx) {
        // A shaky click leaves an offset too, but is no drag: the panels go back and only drift.
        const to = Math.abs(offsetPx) < TAP_MAX_PX ? 0 : -direction * root.clientWidth;

        for (const el of ghost.children) {
            el.animate([{ translate: `${offsetPx}px` }, { translate: `${to}px` }], {
                duration: 2 * FADE_MS,
                easing: 'ease-out',
            });
        }
    }

    ghost.animate(null, FADE_MS + LATE_MS).onfinish = () => ghost.remove(); // only a timer

    const fadeIns = parts(root).map((el) =>
        el.animate(
            [
                { opacity: 0, translate: `${direction * DRIFT_PX}px` },
                { opacity: 1, translate: '0px' },
            ],
            { duration: FADE_MS, delay: FADE_MS + delayOf(el), easing: 'ease-out', fill: 'backwards' },
        ),
    );

    return () => {
        ghost.remove();

        for (const a of fadeIns) {
            a.cancel();
        }
    };
}
