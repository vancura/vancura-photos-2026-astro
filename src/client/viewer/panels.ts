import type { ClientPhoto } from '../../lib/client-photo';
import { formatDate } from '../../lib/date';

/** The localStorage key that remembers whether the info panels are shown. */
export const PANELS_KEY = 'panels-visible';

/**
 * Tailwind classes of the info panels: no background, white text with a shadow; positions never overlap down to 320 px
 * wide. Shared by PhotoView.astro, app.ts and `renderPanels`, which all build this markup.
 */
export const PANEL_CLASS = {
    // Hidden: the title (h1) and grid link stay in the accessibility tree, visually clipped; the panel shows itself when
    // a keyboard user focuses the link.
    title: 'absolute top-0 left-0 box-border max-w-160 p-4 text-shadow-panel in-data-[panels=hidden]:not-has-[a:focus-visible]:sr-only',

    heading: 'm-0 font-serif text-[1.25rem] font-medium',

    // The grid icon goes below the date.
    date: 'block',

    // Moved left by the icon's empty edge: its squares line up with the title and date. ::after is a 44 px touch target
    // for the 24 px icon: right, down and into the gap above, which ends at the date.
    toGrid: 'grid-button relative -left-[3px] mt-2 inline-block leading-0 after:absolute after:inset-[-8px_-20px_-12px_0]',

    // Blurb and camera: side by side, or stacked (camera above the blurb) up to and including 40rem, which max-sm: leaves
    // out. Only the panels take input, the photo stays tappable around them.
    bottom: 'pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between max-[40.01rem]:flex-col-reverse max-[40.01rem]:items-stretch',

    // The viewer root is touch-action: none; a long blurb must still scroll.
    blurb: 'pointer-events-auto max-h-[min(30vh,12rem)] max-w-160 touch-pan-y overflow-y-auto overscroll-contain p-4 text-shadow-panel in-data-[panels=hidden]:invisible',

    // shrink-0: beside a long blurb, the blurb wraps instead. ml-auto: on the right without a blurb too.
    camera: 'pointer-events-auto ml-auto shrink-0 p-4 text-right whitespace-pre-wrap text-shadow-panel in-data-[panels=hidden]:invisible',
};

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

const FADE_MS = 150; // out, and then in: together as long as the slide between two photos

/**
 * Changes the panels with `render` at once, but shows it as the old ones fading out and then the new ones fading in: a
 * copy of the old ones, for the eyes only, stays on top for the first half. Returns a function that ends it early.
 */
export function crossfadePanels(root: HTMLElement, render: () => void): () => void {
    const title = root.querySelector('[data-panel=title]');
    const opacity = title ? getComputedStyle(title).opacity : '0'; // less than 1 if an earlier change is still fading in

    const ghost = document.createElement('div');

    ghost.className = 'panel-ghost';
    ghost.inert = true;
    ghost.ariaHidden = 'true';

    for (const el of root.querySelectorAll(':scope > [data-panel], :scope > [data-bottom]')) {
        ghost.append(el.cloneNode(true));
    }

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

    const out = ghost.animate([{ opacity }, { opacity: 0 }], FADE_MS);

    out.onfinish = () => ghost.remove();

    const fadeIns = [...root.querySelectorAll('[data-panel]')].map((el) =>
        el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FADE_MS, delay: FADE_MS, fill: 'backwards' }),
    );

    return () => {
        ghost.remove();

        for (const a of fadeIns) {
            a.cancel();
        }
    };
}
