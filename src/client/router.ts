export type View = { kind: 'photo'; slug: string } | { kind: 'grid' };
export type HistoryState = { view: View; openedFromGrid: boolean };

const sameView = (a: View, b: View): boolean =>
  a.kind === b.kind && (a.kind === 'grid' || (b.kind === 'photo' && a.slug === b.slug));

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

export const urlFor = (view: View): string => (view.kind === 'photo' ? `/photos/${view.slug}` : '/photos');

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

// Reload keeps the stored state when it describes this page; otherwise start fresh.
export function initialState(existing: unknown, pageView: View): HistoryState {
  return isHistoryState(existing) && sameView(existing.view, pageView)
    ? existing
    : { view: pageView, openedFromGrid: false };
}
