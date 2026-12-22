import type { ClientPhoto } from '../../lib/client-photo';
import { formatDate } from '../../lib/date';

/** The localStorage key that remembers whether the info panels are shown. */
export const PANELS_KEY = 'panels-visible';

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
 * Finds or creates the wrapper after the title panel. Blurb and camera share it so narrow screens can stack them
 * (panels.css).
 */
function bottom(root: HTMLElement, after: Element): HTMLElement {
    let el = root.querySelector<HTMLElement>('[data-bottom]');

    if (!el) {
        el = document.createElement('div');
        el.dataset['bottom'] = '';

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

    // Two spans: the shadow layer (aria-hidden) and the HDR-clipped text; see panels.css.
    for (const s of title.querySelectorAll('h1 > span')) {
        s.textContent = p.title;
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
