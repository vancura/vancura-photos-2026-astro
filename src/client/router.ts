export type View = { kind: 'photo'; slug: string } | { kind: 'grid' };
export type HistoryState = { view: View; openedFromGrid: boolean };

const sameView = (a: View, b: View): boolean =>
  a.kind === b.kind && (a.kind === 'grid' || (b.kind === 'photo' && a.slug === b.slug));

export function historyStep(from: HistoryState | null, to: View): 'push' | 'replace' | 'back' {
  if (!from) return 'push';
  if (sameView(from.view, to)) return 'replace';
  if (to.kind === 'photo') return from.view.kind === 'photo' ? 'replace' : 'push';
  return from.openedFromGrid ? 'back' : 'push';
}

export const urlFor = (view: View): string => (view.kind === 'photo' ? `/photos/${view.slug}` : '/photos');

export function viewFromPath(path: string): View | null {
  if (path === '/photos' || path === '/photos/') return { kind: 'grid' };
  const m = /^\/photos\/([^/]+)\/?$/.exec(path);
  return m?.[1] ? { kind: 'photo', slug: decodeURIComponent(m[1]) } : null;
}
