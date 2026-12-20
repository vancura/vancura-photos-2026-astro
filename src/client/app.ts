import { loadPhotos } from './data';
import { mountGrid } from './grid/grid';
import type { GridHandle } from './grid/grid';
import { historyStep, initialState, isHistoryState as isState, urlFor, viewFromPath } from './router';
import type { HistoryState, View } from './router';
import { hidePhoto, showPhoto } from './viewer/viewer';

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

// A view's root: the page's own markup, or made on first use, so either page can show both views.
function viewRoot(kind: View['kind']): HTMLElement {
  const found = document.querySelector<HTMLElement>(`main[data-view=${kind}]`);
  if (found) return found;
  const root = document.createElement('main');
  root.dataset['view'] = kind;
  if (kind === 'photo') {
    // The panels PhotoView.astro renders; the viewer fills them in.
    root.innerHTML = '<header data-panel="title"><h1></h1><time></time><nav><a href="/photos">Photos</a></nav></header>';
    document.body.append(root);
  } else {
    root.className = 'grid';
    const header = document.createElement('header');
    header.className = 'grid-header';
    header.innerHTML = '<a href="/">vancura.photos</a><a href="/contact">Contact</a>';
    document.body.prepend(header, root);
  }
  return root;
}

let grid: Promise<GridHandle> | undefined;

// The grid stays mounted (hidden, scroll kept) while a photo is open; the viewer is torn down when it closes.
export const mount: { [K in View['kind']]: (view: Extract<View, { kind: K }>, from?: View) => Promise<void> } = {
  photo: (view, from) => {
    const root = viewRoot('photo');
    document.documentElement.dataset['show'] = 'photo';
    const shown = showPhoto(view.slug);
    if (from?.kind === 'grid') {
      root.tabIndex = -1;
      root.focus({ preventScroll: true }); // focus moves into the viewer
    }
    return shown;
  },
  grid: (_view, from) => {
    hidePhoto();
    const root = viewRoot('grid');
    document.documentElement.dataset['show'] = 'grid';
    document.title = 'Photos - vancura.photos';
    grid ??= loadPhotos().then((photos) => mountGrid(root, photos));
    return grid.then(
      (handle) => {
        if (from?.kind === 'photo') handle.focus(from.slug);
      },
      (e: unknown) => {
        grid = undefined;
        console.error('grid: could not mount the client grid', e);
        if (!root.querySelector('a')) location.assign(urlFor({ kind: 'grid' })); // no static grid here to fall back on
      },
    );
  },
};

let current: HistoryState | null = null;

// Grid <-> photo morphs the tile image into the viewer's photo (view-transition-name: photo on both sides).
function show(state: HistoryState, animate: boolean): Promise<void> {
  const from = current?.view;
  const to = state.view;
  current = state;
  const update = (): Promise<void> => (to.kind === 'photo' ? mount.photo(to, from) : mount.grid(to, from));
  const slug = to.kind === 'photo' ? to.slug : from?.kind === 'photo' ? from.slug : null;
  if (!animate || !slug || from?.kind === to.kind || !('startViewTransition' in document) || reducedMotion.matches) {
    return update();
  }
  // The tile only borrows the name: it must not clash with the viewer's frame while both are in the DOM.
  const lend = (on: boolean): void => {
    const img = document.querySelector<HTMLElement>(`main[data-view=grid] a[data-slug="${CSS.escape(slug)}"] > img`);
    if (img) img.style.viewTransitionName = on ? 'photo' : '';
  };
  if (to.kind === 'photo') lend(true);
  const t = document.startViewTransition(async () => {
    lend(false);
    await update();
    if (to.kind === 'grid') lend(true);
  });
  void t.finished.finally(() => lend(false));
  return t.updateCallbackDone;
}

export async function navigate(to: View, opts: { transition?: boolean } = {}): Promise<void> {
  const step = historyStep(current, to);
  if (step === 'back') return history.back(); // popstate renders it
  const state: HistoryState = {
    view: to,
    openedFromGrid: current?.view.kind === 'grid' && to.kind === 'photo' ? true : step === 'replace' && (current?.openedFromGrid ?? false),
  };
  history[step === 'push' ? 'pushState' : 'replaceState'](state, '', urlFor(to));
  return show(state, opts.transition ?? false);
}

window.addEventListener('popstate', (e) => {
  const view = isState(e.state) ? e.state.view : viewFromPath(location.pathname);
  if (view) void show(isState(e.state) ? e.state : { view, openedFromGrid: false }, true);
});

const pageView = (): View | null => {
  const el = document.querySelector<HTMLElement>('main[data-view]');
  if (el?.dataset['view'] === 'grid') return { kind: 'grid' };
  const slug = el?.dataset['slug'];
  return slug ? { kind: 'photo', slug } : null;
};

const initial = pageView();
if (initial) {
  const state = initialState(history.state, initial);
  if (state !== history.state) history.replaceState(state, ''); // tag the entry so Back to it (even at "/") knows its view
  void show(state, false);
}
