/** A place in the site that the client can show without a page load. */
export type View = { kind: 'photo'; slug: string } | { kind: 'grid' };

/**
 * What is stored with each browser history entry. `openedFromGrid` is true when the entry before this photo is the
 * grid, so closing the photo can simply go back.
 */
export type HistoryState = { view: View; openedFromGrid: boolean };

const sameView = (a: View, b: View): boolean =>
    a.kind === b.kind && (a.kind === 'grid' || (b.kind === 'photo' && a.slug === b.slug));

/**
 * How to get from one view to another in the browser history:
 *
 * - grid to photo: `push`, so Back returns to the grid.
 * - photo to photo: `replace`, so Back leaves the viewer at once instead of stepping through every photo seen.
 * - photo to grid: `back` if the grid is the previous entry, else `push`.
 * - the same view again: `replace`.
 */
export function historyStep(from: HistoryState | null, to: View): 'push' | 'replace' | 'back' {
    if (!from) {
        return 'push';
    }

    if (sameView(from.view, to)) {
        return 'replace';
    }

    if (to.kind === 'photo') {
        return from.view.kind === 'photo' ? 'replace' : 'push';
    }

    return from.openedFromGrid ? 'back' : 'push';
}

/** The path of a view, without a trailing slash. */
export const urlFor = (view: View): string => (view.kind === 'photo' ? `/photos/${view.slug}` : '/photos');

/**
 * The reverse of `urlFor`: the view at a path, or null if there is none (home, /contact). Does not check that the photo
 * exists.
 */
export function viewFromPath(path: string): View | null {
    if (path === '/photos' || path === '/photos/') {
        return { kind: 'grid' };
    }

    const m = /^\/photos\/([^/]+)\/?$/.exec(path);

    if (!m?.[1]) {
        return null;
    }

    try {
        return { kind: 'photo', slug: decodeURIComponent(m[1]) };
    } catch {
        return null; // a malformed escape such as %E0 is no photo
    }
}

/**
 * Checks that `history.state`, which any script or an older version of the site may have written, has this app's shape.
 */
export function isHistoryState(s: unknown): s is HistoryState {
    if (typeof s !== 'object' || s === null) {
        return false;
    }

    const { view, openedFromGrid } = s as Record<string, unknown>;

    if (typeof openedFromGrid !== 'boolean' || typeof view !== 'object' || view === null) {
        return false;
    }

    const { kind, slug } = view as Record<string, unknown>;

    return kind === 'grid' || (kind === 'photo' && typeof slug === 'string');
}

/**
 * The state for a freshly loaded page. Reload keeps the stored state when it describes this page; otherwise start
 * fresh.
 */
export function initialState(existing: unknown, pageView: View): HistoryState {
    return isHistoryState(existing) && sameView(existing.view, pageView)
        ? existing
        : { view: pageView, openedFromGrid: false };
}
