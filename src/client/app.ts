import { setCanonical } from './canonical';
import { loadPhotos } from './data';
import { getDescription, setDescription } from './description';
import type { GridHandle } from './grid/grid';
import { mountGrid } from './grid/grid';
import type { HistoryState, View } from './router';
import { historyStep, initialState, isHistoryState, urlFor, viewFromPath } from './router';
import { PANEL_CLASS } from './viewer/panels';
import { hidePhoto, showPhoto } from './viewer/viewer';

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

/** A view's root: the page's own markup, or made on first use, so either page can show both views. */
function viewRoot(kind: View['kind']): HTMLElement {
    const found = document.querySelector<HTMLElement>(`main[data-view=${kind}]`);

    if (found) {
        return found;
    }

    const root = document.createElement('main');

    root.dataset['view'] = kind;

    if (kind === 'photo') {
        // The panels PhotoView.astro renders; the viewer fills them in.
        root.innerHTML =
            `<header data-panel="title" class="${PANEL_CLASS.title}"><h1 class="${PANEL_CLASS.heading}"></h1><time class="${PANEL_CLASS.date}"></time>` +
            `<a class="${PANEL_CLASS.toGrid}" href="/photos" aria-label="All photos"><svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false"><path fill="currentColor" d="M3 3h8v8H3zm10 0h8v8h-8zM3 13h8v8H3zm10 0h8v8h-8z"/></svg></a></header>`;

        document.body.append(root);
    } else {
        root.className = 'grid';

        const header = document.createElement('header');

        header.className = 'grid-header flex justify-between p-4'; // as on the grid page
        header.innerHTML =
            '<a class="font-serif font-medium" href="/">vancura.photos</a><a href="/contact">Contact</a>';

        document.body.prepend(header, root);
    }
    return root;
}

/** The mounted grid, kept for the life of the page; unset until first shown, and again after a failed mount. */
let grid: Promise<GridHandle> | undefined;

/**
 * Exactly one view's <main> is exposed. The grid stays laid out under the viewer (scroll kept), so it is made inert and
 * aria-hidden rather than hidden; the photo root is simply hidden.
 */
function showView(kind: View['kind']): void {
    document.documentElement.dataset['show'] = kind;

    const photo = document.querySelector<HTMLElement>('main[data-view=photo]');
    const grid = document.querySelector<HTMLElement>('main[data-view=grid]');

    if (photo) {
        photo.hidden = kind !== 'photo';
    }

    if (grid) {
        grid.inert = kind !== 'grid';

        if (kind === 'grid') {
            grid.removeAttribute('aria-hidden');
        } else {
            grid.setAttribute('aria-hidden', 'true');
        }
    }
}

/**
 * Puts a view on screen, one function per kind; `from` is the view being left, if any. The grid stays mounted (hidden,
 * scroll kept) while a photo is open; the viewer is torn down when it closes.
 */
export const mount: { [K in View['kind']]: (view: Extract<View, { kind: K }>, from?: View) => Promise<void> } = {
    photo: (view, from) => {
        const root = viewRoot('photo');

        // The viewer drops the static image on mount, and data-slug stays the entry photo's: both are read before it runs.
        const hasStatic = root.dataset['slug'] === view.slug && root.querySelector(':scope > img') !== null;

        showView('photo');

        const shown = showPhoto(view.slug).then((ok) => {
            // No static photo to fall back on: load the page. Not if the visitor has moved on, even to this photo again.
            if (!ok && !hasStatic && current?.view === view) {
                location.assign(urlFor(view));
            }
        });

        if (from?.kind === 'grid') {
            root.tabIndex = -1;
            root.focus({ preventScroll: true }); // focus moves into the viewer
        }

        return shown;
    },
    grid: (view, from) => {
        hidePhoto();

        const root = viewRoot('grid');

        showView('grid');

        document.title = 'Photos - vancura.photos';

        setDescription('All photos on vancura.photos.'); // as /photos renders it

        // The static grid on /photos is adopted at once (no /photos.json, before the first paint if the script is in
        // time); a grid made on a photo page is built from /photos.json.
        grid ??= root.querySelector('a[data-slug]')
            ? new Promise((resolve) => resolve(mountGrid(root, null)))
            : loadPhotos().then((photos) => mountGrid(root, photos));

        return grid.then(
            (handle) => {
                if (from?.kind === 'photo') {
                    handle.focus(from.slug);
                }

                // Fetched while idle so opening the first photo does not wait on it inside the view transition.
                const prefetch = (): void =>
                    void loadPhotos().catch((e: unknown) => console.error('grid: prefetching /photos.json failed', e));

                if ('requestIdleCallback' in window) {
                    requestIdleCallback(prefetch);
                } else {
                    setTimeout(prefetch, 200);
                }
            },
            (e: unknown) => {
                grid = undefined;
                console.error('grid: could not mount the client grid', e);

                // No static grid here to fall back on: load the page. Not if the visitor has moved on, even to the grid again.
                if (!root.querySelector('a') && current?.view === view) {
                    location.assign(urlFor({ kind: 'grid' }));
                }
            },
        );
    },
};

/** What is on screen now; null only until the first `show`. */
let current: HistoryState | null = null;

/**
 * The page's own title and description (home has its own, unlike its newest photo) come back whenever the URL returns
 * to the entry URL.
 */
const entry = { path: location.pathname, title: document.title, description: getDescription() };

/**
 * Renders `state` without touching the history. When `animate` is set, grid <-> photo morphs the tile image into the
 * viewer's photo (view-transition-name: photo on both sides).
 */
function show(state: HistoryState, animate: boolean): Promise<void> {
    const from = current?.view;
    const to = state.view;

    current = state;

    if (from) {
        setCanonical(location.pathname);
    } // the entry page keeps its own canonical (home is "/")

    const update = async (): Promise<void> => {
        await (to.kind === 'photo' ? mount.photo(to, from) : mount.grid(to, from));

        if (location.pathname === entry.path) {
            document.title = entry.title;
            setDescription(entry.description);
        }
    };

    const slug = to.kind === 'photo' ? to.slug : from?.kind === 'photo' ? from.slug : null;

    if (!animate || !slug || from?.kind === to.kind || !('startViewTransition' in document) || reducedMotion.matches) {
        return update();
    }

    // The tile only borrows the name: it must not clash with the viewer's frame while both are in the DOM.
    const lend = (on: boolean): void => {
        const img = document.querySelector<HTMLElement>(
            `main[data-view=grid] a[data-slug="${CSS.escape(slug)}"] > img`,
        );

        if (img) {
            img.style.viewTransitionName = on ? 'photo' : '';
        }
    };

    if (to.kind === 'photo') {
        lend(true);
    }

    const t = document.startViewTransition(async () => {
        lend(false);

        await update();

        if (to.kind === 'grid') {
            lend(true);
        }
    });

    void t.finished.finally(() => lend(false));

    return t.updateCallbackDone;
}

/**
 * Goes to a view without a page load: updates the browser history and URL (see `historyStep`), then shows it.
 * `transition` asks for the grid <-> photo morph. The browser's own Back and Forward go through `popstate` below.
 */
export async function navigate(to: View, opts: { transition?: boolean } = {}): Promise<void> {
    const step = historyStep(current, to);

    if (step === 'back') {
        return history.back();
    } // popstate renders it

    const state: HistoryState = {
        view: to,
        openedFromGrid:
            current?.view.kind === 'grid' && to.kind === 'photo'
                ? true
                : step === 'replace' && (current?.openedFromGrid ?? false),
    };

    history[step === 'push' ? 'pushState' : 'replaceState'](state, '', urlFor(to));

    // Plausible counts pushState and popstate by itself, but not replaceState: photo to photo.
    if (step === 'replace') {
        plausible('pageview');
    }

    return show(state, opts.transition ?? false);
}

window.addEventListener('popstate', (e) => {
    const state = isHistoryState(e.state) ? e.state : null;
    const view = state?.view ?? viewFromPath(location.pathname);

    if (view) {
        void show(state ?? { view, openedFromGrid: false }, true);
    }
});

/** The view this HTML page was built for, read from its markup; null on pages with neither, such as /contact. */
const pageView = (): View | null => {
    const el = document.querySelector<HTMLElement>('main[data-view]');

    if (el?.dataset['view'] === 'grid') {
        return { kind: 'grid' };
    }

    const slug = el?.dataset['slug'];

    return slug ? { kind: 'photo', slug } : null;
};

const initial = pageView();

if (initial) {
    const state = initialState(history.state, initial);

    if (state !== history.state) {
        history.replaceState(state, '');
    } // tag the entry so Back to it (even at "/") knows its view

    void show(state, false);
}
