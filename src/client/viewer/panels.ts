import type { ClientPhoto } from '../../lib/client-photo';
import { formatDate } from '../../lib/date';

// Finds, creates (after `after`) or removes an optional panel so it matches the photo.
function panel(root: HTMLElement, name: string, wanted: boolean, after: Element): HTMLElement | null {
  let el = root.querySelector<HTMLElement>(`[data-panel=${name}]`);
  if (!wanted) {
    el?.remove();
    return null;
  }
  if (!el) {
    el = document.createElement('div');
    el.dataset['panel'] = name;
    after.after(el);
  }
  return el;
}

/** Puts the photo's title, date, blurb and camera lines into the panels rendered by PhotoView.astro. */
export function renderPanels(root: HTMLElement, p: ClientPhoto): void {
  const title = root.querySelector('[data-panel=title]');
  if (!title) throw new Error('viewer: no title panel');
  const h1 = title.querySelector('h1');
  const time = title.querySelector('time');
  if (h1) h1.textContent = p.title;
  if (time) {
    time.dateTime = p.date;
    time.textContent = formatDate(p.date);
  }
  const blurb = panel(root, 'blurb', p.blurbHtml !== undefined, title);
  if (blurb) blurb.innerHTML = p.blurbHtml ?? ''; // pre-escaped by blurbToHtml at build time
  const camera = panel(root, 'camera', p.camera.length > 0, blurb ?? title);
  if (camera) camera.textContent = p.camera.join('\n');
}
