import type { ClientPhoto } from '../../lib/client-photo';
import { placeAndDate } from '../../lib/date';
import { TAP_MAX_PX } from './gestures';

/** The small type of the header, the date and the camera panel; each adds its own line height. */
const SMALL_TEXT = 'text-[0.8125rem] font-medium tracking-wide antialiased';

/** Tailwind classes of the site header, on the grid page (index.astro, app.ts) and over a photo (`PANEL_CLASS.site`). */
export const HEADER_CLASS = `flex justify-between uppercase select-none *:m-1 *:p-3 *:no-underline ${SMALL_TEXT} leading-4`;

/** What the blurb and camera panels share. */
const BOTTOM_PANEL = 'pointer-events-auto p-4 text-shadow-panel in-data-[panels=hidden]:invisible';

/**
 * Tailwind classes of the info panels: no background, white text with a shadow (`panel-black` in global.css: black,
 * without one); positions never overlap down to 320 px
 * wide. Shared by PhotoView.astro, app.ts and `renderPanels`, which all build this markup.
 */
export const PANEL_CLASS = {
    // The grid page's header, over the photo. Only its links take input. Hidden: the links stay in the accessibility
    // tree, visually clipped; the header shows itself when a keyboard user focuses one.
    site: `${HEADER_CLASS} pointer-events-none absolute inset-x-0 top-0 text-shadow-panel *:pointer-events-auto in-data-[panels=hidden]:not-has-[a:focus-visible]:sr-only`,

    // Starts where the header's links end. Hidden: the title (h1) stays in the accessibility tree, visually clipped.
    title: 'absolute top-11 left-0 box-border max-w-160 px-4 pt-3 pb-4 select-none text-shadow-panel in-data-[panels=hidden]:sr-only',

    // The heading, the date and the camera lines have layers of their own: each can move without the rest of its panel,
    // and redrawing their shadows at every step is slow.
    heading: 'm-0 mb-2 font-serif text-[1.8rem] font-medium will-change-[translate] leading-7 text-balance',

    // Not inline: it drifts when the photo changes, and `translate` skips inline elements.
    date: `${SMALL_TEXT} block leading-5 will-change-[translate]`,

    // Blurb and camera: side by side, or stacked (camera above the blurb) up to and including 640 px. In px: rem would
    // stack them on a phone held sideways with large text, where the stack reaches the title. The gaps take no
    // input: a press there lands on the photo itself. One on a panel acts on the photo too (viewer.ts), but can scroll.
    bottom: 'pointer-events-none absolute inset-x-0 bottom-0 mb-0.5 flex items-end justify-between leading-6 select-none max-[640.1px]:flex-col-reverse max-[640.1px]:items-stretch',

    // `hidden`: not shown until it has a better look (docs/decisions.md); remove the class to bring it back.
    // The viewer root is touch-action: none; a long blurb must still scroll.
    blurb: `${BOTTOM_PANEL} hidden max-h-[min(30vh,12rem)] max-w-160 touch-pan-y overflow-y-auto overscroll-contain text-balance`,

    // shrink-0: beside a long blurb, the blurb wraps instead. ml-auto: on the right without a blurb too.
    camera: `${BOTTOM_PANEL} ${SMALL_TEXT} ml-auto shrink-0 text-right leading-5`,

    // One line of the camera panel.
    line: 'whitespace-pre-wrap text-balance will-change-[translate]',
};

/** The links of the `site` panel, the same for every photo: the grid page's own, but the name leads up to the grid. */
export const SITE_LINKS =
    `<a href="/photos"><span class="max-sm:hidden">Václav Vančura Photography</span><span class="sm:hidden">Vančura Photos</span> <span aria-hidden="true">&uarr;</span><span class="sr-only">All photos</span></a>` +
    `<a href="https://vancura.dev" rel="me author">&rarr; <span class="max-sm:hidden">vancura.dev</span><span class="sm:hidden">Dev</span></a>`;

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

/** The site header and the title are at the top of the screen, blurb and camera at the bottom. */
const isTop = (el: Element): boolean => el.matches('[data-panel=site], [data-panel=title]');

/** Puts the photo's title, location and date, blurb and camera lines into the panels rendered by PhotoView.astro. */
export function renderPanels(root: HTMLElement, p: ClientPhoto): void {
    const title = root.querySelector('[data-panel=title]');

    if (!title) {
        throw new Error('viewer: no title panel');
    }

    const heading = title.querySelector('h1');

    if (heading) {
        heading.textContent = p.title;
    }

    // Always there, also when empty: `candidates` counts on it.
    const dateLine = document.createElement(p.date ? 'time' : 'span');

    dateLine.className = PANEL_CLASS.date;
    dateLine.textContent = placeAndDate(p);

    if (p.date) {
        dateLine.setAttribute('datetime', p.date);
    }

    heading?.nextElementSibling?.replaceWith(dateLine);

    const blurb = panel(root, 'blurb', p.blurbHtml !== undefined, title);

    if (blurb) {
        blurb.innerHTML = p.blurbHtml ?? '';
    } // pre-escaped by blurbToHtml at build time

    const camera = panel(root, 'camera', p.camera.length > 0, title);

    if (camera) {
        camera.replaceChildren(
            ...p.camera.map((text) => {
                const line = document.createElement('div');

                line.className = PANEL_CLASS.line;
                line.textContent = text;

                return line;
            }),
        );
    }

    for (const el of root.querySelectorAll('[data-panel]')) {
        el.classList.toggle('panel-black', isTop(el) ? p.top_panel_black : p.bottom_panel_black);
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

const all = (el: Element, selector: string): HTMLElement[] => [...el.querySelectorAll<HTMLElement>(selector)];

/** The two blocks that go with the photo: the title at the top, blurb and camera at the bottom. */
const BLOCKS = '[data-panel=title], [data-bottom]';

const LINES = '[data-panel=camera] > *';

/** What a block falls apart into when some of it stays put. */
const PIECES = `[data-panel=title] > *, [data-panel=blurb], ${LINES}`;

/**
 * What can stay put when the photo changes: the location and date, then the camera lines from the bottom up, where they
 * are anchored.
 */
const candidates = (el: Element): HTMLElement[] => [
    ...all(el, '[data-panel=title] > :not(h1)'),
    ...all(el, LINES).reverse(),
];

/** What stays put on the way to `next`: it shows the same there. Nothing past the ends, where there is no `next`. */
function sameParts(el: Element, next: ClientPhoto | undefined): HTMLElement[] {
    const texts = next ? [placeAndDate(next), ...[...next.camera].reverse()] : [];

    return candidates(el).filter((part, i) => part.textContent === texts[i]);
}

/** The parts of all blocks that change by themselves; the camera is one of them, unless some of its lines are in `same`. */
const parts = (el: Element, same: HTMLElement[]): HTMLElement[] =>
    all(el, BLOCKS).flatMap((block) => all(block, same.some((s) => block.contains(s)) ? PIECES : ':scope > *'));

/**
 * What goes with the photo on the way to `next`: the blocks, or only the parts of them that do not stay. Not the site
 * header, which is the same for every photo and only moves past the first and last one.
 */
function movers(el: Element, next: ClientPhoto | undefined): HTMLElement[] {
    const same = sameParts(el, next);

    return all(el, BLOCKS).flatMap((block) =>
        same.some((s) => block.contains(s)) ? all(block, PIECES).filter((piece) => !same.includes(piece)) : [block],
    );
}

const siteHeader = (root: HTMLElement): HTMLElement | null => root.querySelector('[data-panel=site]');

/**
 * Holds the panels `px` to the side, along with a photo dragged towards `next`, and the site header `headerPx`; 0 is at
 * rest.
 */
export function shiftPanels(root: HTMLElement, px: number, headerPx: number, next: ClientPhoto | undefined): void {
    const moving = movers(root, next);

    // All that ever moves: a drag that turns back past its start can move others than before.
    for (const el of all(root, `${BLOCKS}, ${PIECES}`)) {
        el.style.translate = px && moving.includes(el) ? `${px}px` : '';
    }

    const header = siteHeader(root);

    if (header) {
        header.style.translate = headerPx ? `${headerPx}px` : '';
    }
}

/** Moves what `shiftPanels` moves, but not the site header, sideways through `keyframes`, in step with the photo. */
export function slidePanels(
    root: HTMLElement,
    keyframes: Keyframe[],
    ms: number,
    next: ClientPhoto | undefined,
): Animation[] {
    return movers(root, next).map((el) => el.animate(keyframes, ms));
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

/** How far the panels drift when the photo changes or zooms, and the nudge at the ends of the list. */
export const DRIFT_PX = 24;

/**
 * Shows or hides the panels while the photo zooms: on the way out they drift towards the edges of the screen as they
 * fade, on the way in they come back from there, once the photo is half way. Returns a function that ends it early.
 */
export function zoomPanels(root: HTMLElement, visible: boolean): () => void {
    setPanelsVisible(root, true); // on the way out, until they have faded

    const fades = all(root, '[data-panel]').map((el) =>
        el.animate(
            // Not `translate`, which a drag sets.
            { opacity: [0, 1], transform: [`translateY(${isTop(el) ? -DRIFT_PX : DRIFT_PX}px)`, 'none'] },
            {
                duration: FADE_MS,
                delay: visible ? FADE_MS : 0,
                easing: 'ease-out',
                direction: visible ? 'normal' : 'reverse',
                fill: 'both',
            },
        ),
    );

    const end = (): void => {
        setPanelsVisible(root, visible);

        for (const a of fades) {
            a.cancel();
        }
    };

    const [first] = fades; // they all end together

    if (first) {
        first.onfinish = end;
    }

    return end;
}

/** The title leads. */
const delayOf = (el: Element): number => (el.matches('h1') ? 0 : LATE_MS);

/**
 * Changes the panels to those of `next` with `render` at once, but shows it as the old ones fading out and then the new
 * ones fading in, both drifting the way the photo goes (`direction` 1: to the next one, so to the left). A date and
 * camera lines that both photos have at the same place just stay. A copy of the old ones, for the eyes only, stays on
 * top meanwhile; if a drag left the panels at `offsetPx`, it goes on from there with the old photo. Returns a function
 * that ends it early.
 */
export function crossfadePanels(
    root: HTMLElement,
    next: ClientPhoto,
    direction: 1 | -1,
    offsetPx: number,
    render: () => void,
): () => void {
    const ghost = document.createElement('div');

    ghost.className = 'panel-ghost';
    ghost.inert = true;
    ghost.ariaHidden = 'true';
    ghost.append(...all(root, BLOCKS).map((el) => el.cloneNode(true)));

    // The copies start where the old ones are now: on their way in, if an earlier change is still running, or still
    // fading back in after a drag.
    const ANY = `${BLOCKS}, [data-bottom] > *, ${PIECES}`;
    const ghosts = all(ghost, ANY);

    all(root, ANY).forEach((el, i) => {
        const { opacity, translate } = getComputedStyle(el);

        Object.assign(ghosts[i]?.style ?? {}, { opacity, translate });
    });

    const before = candidates(root);

    const same = sameParts(root, next).map((part) => ({
        index: before.indexOf(part),
        top: part.getBoundingClientRect().top,
        // Not on its way in from an earlier change, which ends here. The CSS transition after a drag just goes on.
        shown: [part, part.parentElement].every((el) => el?.getAnimations().every((a) => a instanceof CSSTransition)),
    }));

    const oldParts = candidates(ghost);
    const copies = parts(ghost, sameParts(ghost, next));
    const moving = movers(ghost, next);
    const blurb = ghost.querySelector('[data-panel=blurb]');
    const scrolled = root.querySelector('[data-panel=blurb]')?.scrollTop ?? 0;

    for (const el of ghost.querySelectorAll('[data-panel], [data-bottom]')) {
        el.removeAttribute('data-panel'); // only the real panels answer to these
        el.removeAttribute('data-bottom');
    }

    render();

    // The same text can still be at another height: on a phone the camera is above the blurb. Then it changes too.
    const staying = same.flatMap(({ index, top, shown }) => {
        const part = candidates(root)[index];
        const copy = oldParts[index];

        if (!part || !copy || !shown || Math.abs(part.getBoundingClientRect().top - top) >= 1) {
            return [];
        }

        copy.style.visibility = 'hidden'; // the real one is there

        return [part];
    });

    root.append(ghost);

    if (blurb) {
        blurb.scrollTop = scrolled; // a copy starts at the top
    }

    for (const el of copies) {
        el.animate(
            { opacity: 0, translate: `${-direction * DRIFT_PX}px` },
            { duration: FADE_MS, delay: delayOf(el), easing: 'ease-in', fill: 'both' },
        );
    }

    if (offsetPx) {
        // A shaky click leaves an offset too, but is no drag: the panels go back and only drift.
        const to = Math.abs(offsetPx) < TAP_MAX_PX ? 0 : -direction * root.clientWidth;

        for (const el of moving) {
            el.animate([{ translate: `${offsetPx}px` }, { translate: `${to}px` }], {
                duration: 2 * FADE_MS,
                easing: 'ease-out',
                composite: 'add', // on top of the drift, where both move the same element
            });
        }
    }

    ghost.animate(null, FADE_MS + LATE_MS).onfinish = () => ghost.remove(); // only a timer

    const fadeIns = parts(root, staying)
        .filter((el) => !staying.includes(el))
        .map((el) =>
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
