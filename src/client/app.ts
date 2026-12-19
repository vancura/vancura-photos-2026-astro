import { historyStep, initialState, isHistoryState as isState, urlFor, viewFromPath } from './router';
import type { HistoryState, View } from './router';
import { showPhoto } from './viewer/viewer';

// grid is filled in by Task 12.
export const mount: Record<View['kind'], (view: View) => void> = {
  photo: (view) => {
    if (view.kind === 'photo') showPhoto(view.slug);
  },
  grid: () => {},
};

const pageView = (): View | null => {
  const el = document.querySelector<HTMLElement>('main[data-view]');
  if (el?.dataset['view'] === 'grid') return { kind: 'grid' };
  const slug = el?.dataset['slug'];
  return slug ? { kind: 'photo', slug } : null;
};

let current: HistoryState | null = null;

function show(state: HistoryState): void {
  current = state;
  mount[state.view.kind](state.view);
}

export async function navigate(to: View, _opts: { transition?: boolean } = {}): Promise<void> {
  const step = historyStep(current, to);
  if (step === 'back') return history.back(); // popstate renders it
  const state: HistoryState = {
    view: to,
    openedFromGrid: current?.view.kind === 'grid' && to.kind === 'photo' ? true : step === 'replace' && (current?.openedFromGrid ?? false),
  };
  history[step === 'push' ? 'pushState' : 'replaceState'](state, '', urlFor(to));
  show(state);
}

window.addEventListener('popstate', (e) => {
  const view = isState(e.state) ? e.state.view : viewFromPath(location.pathname);
  if (!view) return;
  const page = pageView();
  // Target markup is not on this page yet (until Tasks 9/12 render it): load it.
  if (page?.kind !== view.kind) return location.assign(location.href);
  show(isState(e.state) ? e.state : { view, openedFromGrid: false });
});

const initial = pageView();
if (initial) {
  const state = initialState(history.state, initial);
  if (state !== history.state) history.replaceState(state, ''); // tag the entry so Back to it (even at "/") knows its view
  show(state);
}
