import './focus-outline';
import { setCanonical } from './canonical';
import { loadPhotos } from './data';
import { getDescription, setDescription } from './description';
import { clearDepth, setDepth } from './grid/depth';
import type { GridHandle } from './grid/grid';
import { mountGrid } from './grid/grid';
import type { HistoryState, View } from './router';
import { historyStep, initialState, isHistoryState, urlFor, viewFromPath } from './router';
import { HEADER_CLASS, PANEL_CLASS, SITE_LINKS } from './viewer/panels';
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
            `<header data-panel="site" class="${PANEL_CLASS.site}">${SITE_LINKS}</header>` +
            `<header data-panel="title" class="${PANEL_CLASS.title}"><h1 class="${PANEL_CLASS.heading}"></h1><time class="${PANEL_CLASS.date}"></time></header>`;

        document.body.append(root);
    } else {
        root.className = 'grid';

        const header = document.createElement('header');

        header.className = `grid-header ${HEADER_CLASS}`;
        header.innerHTML =
            `<a href="/"><span class="max-sm:hidden">Václav Vančura Photography</span><span class="sm:hidden">Vančura Photos</span></a>` +
            `<a href="https://vancura.dev" rel="me author">&rarr; <span class="max-sm:hidden">vancura.dev</span><span class="sm:hidden">Dev</span></a>`;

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
    const header = document.querySelector<HTMLElement>('.grid-header');

    if (photo) {
        photo.hidden = kind !== 'photo';
    }

    if (header) {
        header.inert = kind !== 'grid'; // it shows behind the photo too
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
 * The grid in `root`, mounted on first use. The static grid on /photos is adopted at once (no /photos.json, before the
 * first paint if the script is in time); a grid made on a photo page is built from /photos.json.
 */
function mountedGrid(root: HTMLElement): Promise<GridHandle> {
    grid ??= root.querySelector('a[data-slug]')
        ? new Promise((resolve) => resolve(mountGrid(root, null)))
        : loadPhotos().then((photos) => mountGrid(root, photos));

    return grid;
}

/** How near the grid behind a dragged photo is (see `setDepth`). */
let nearness = 0;

/**
 * Shows the grid behind the photo while a drag or the glimpse on opening the site (`glimpseGrid` in viewer.ts) moves the
 * viewer up or down, scrolled to the photo's tile, at the depth `near` (see `setDepth`). Only to look at: it stays inert
 * until the drag ends in `navigate`. A drag that only goes up never brings it out. Once out it stays until the drag ends,
 * all black while the viewer is above its place: taking it away and back around zero made the drag stutter.
 */
export function peekGrid(near: number): void {
    const { dataset } = document.documentElement;
    const photo = viewRoot('photo');

    nearness = near;

    if ('peek' in dataset) {
        return setDepth(photo, near);
    }

    if (near <= 0) {
        return;
    }

    dataset['peek'] = '';

    const root = viewRoot('grid');
    const view = current?.view;

    showView('photo'); // a grid made just now is behind the photo too

    mountedGrid(root).then(
        (handle) => {
            if (view?.kind === 'photo') {
                handle.reveal(view.slug); // before the grid is scaled, which would put the tile elsewhere
            }

            if ('peek' in dataset) {
                handle.load(Number(dataset['loadingGrid'] ?? Infinity));

                setDepth(photo, nearness);
            }
        },
        (e: unknown) => {
            grid = undefined; // letting go tries again, and loads the page if that fails too
            console.error('grid: could not mount the grid behind the photo', e);
        },
    );
}

/** Whether the thumbnails for the glimpse have loaded, or failed to. */
export function glimpseLoaded(): boolean {
    const imgs = [...viewRoot('grid').querySelectorAll<HTMLImageElement>('a:not([data-later]) > img')];

    return imgs.length > 0 && imgs.every((img) => img.complete);
}

/** Hides the grid behind the photo again. */
export function hidePeek(): void {
    delete document.documentElement.dataset['peek'];

    clearDepth();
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

        document.title = 'Photos – Václav Vančura Photography';

        setDescription('All photos on vancura.photos.'); // as /photos renders it

        return mountedGrid(root).then(
            (handle) => {
                handle.load(Infinity);

                if (from?.kind === 'photo') {
                    handle.focus(from.slug);

                    // Going back, the browser restores its own scroll position right after popstate: undo that, before
                    // the next paint. A view transition gets here later, so there it changes nothing.
                    requestAnimationFrame(() => handle.reveal(from.slug));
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
 * viewer's photo (view-transition-name: photo on both sides), unless a drag down already shows the grid.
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

    const peeking = 'peek' in document.documentElement.dataset;

    if (
        !animate ||
        !slug ||
        peeking ||
        from?.kind === to.kind ||
        !('startViewTransition' in document) ||
        reducedMotion.matches
    ) {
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

    const { dataset } = document.documentElement;

    if (to.kind === 'photo') {
        lend(true);

        dataset['opening'] = '';
    } else {
        dataset['closing'] = '';
    }

    const t = document.startViewTransition(async () => {
        lend(false);

        await update();

        if (to.kind === 'grid') {
            lend(true);
        }
    });

    void t.finished.finally(() => {
        lend(false);

        // Only its own mark: a photo opened or closed meanwhile has cut this one short.
        delete dataset[to.kind === 'photo' ? 'opening' : 'closing'];
    });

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

/** The view this HTML page was built for, read from its markup; null on pages with neither, such as the 404 page. */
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
