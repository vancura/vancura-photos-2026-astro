import { thumbHashToDataURL } from 'thumbhash';
import type { ClientPhoto } from '../../lib/client-photo';
import { navigate } from '../app';
import { loadPhotos } from '../data';
import { isHistoryState, urlFor } from '../router';
import { fitRect, pickSource } from './geometry';
import type { Rect } from './geometry';
import { loadOrder, navMode, neighbours } from './nav';
import { renderPanels } from './panels';
import './viewer.css';

export type ViewerHandle = { goTo(index: number, mode: 'animate' | 'jump'): void; destroy(): void };

/** One of the three positioned photo holders; `frame` carries the thumbhash and gets the fill/fit rect. */
export type Slot = { el: HTMLDivElement; frame: HTMLDivElement; img: HTMLImageElement | null; index: number | null };

const SLIDE_MS = 300;

const placeholder = (b64: string): string =>
  b64 ? `url(${thumbHashToDataURL(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)))})` : 'none';

// srcset goes first so the browser does not pick another candidate; removing src cancels an in-flight load.
function dropImage(img: HTMLImageElement): void {
  img.removeAttribute('srcset');
  img.removeAttribute('src');
  img.remove();
}

function makeSlot(): Slot {
  const el = document.createElement('div');
  el.className = 'viewer-slot';
  const frame = document.createElement('div');
  frame.className = 'viewer-frame';
  el.append(frame);
  return { el, frame, img: null, index: null };
}

export function mountViewer(root: HTMLElement, photos: ClientPhoto[], startSlug: string): ViewerHandle {
  let current = photos.findIndex((p) => p.slug === startSlug);
  if (current < 0) throw new Error(`viewer: ${startSlug} is not in /photos.json`);
  const photo = (i: number): ClientPhoto => {
    const p = photos[i];
    if (!p) throw new Error(`viewer: no photo at index ${i}`);
    return p;
  };
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const track = document.createElement('div');
  track.className = 'viewer-track';
  const slots = [makeSlot(), makeSlot(), makeSlot()];
  track.append(...slots.map((s) => s.el));
  const live = document.createElement('p');
  live.className = 'sr-only';
  live.setAttribute('aria-live', 'polite');
  let anim: Animation | null = null;

  function layout(slot: Slot): Rect | null {
    if (slot.index === null) return null;
    const p = photo(slot.index);
    const r = fitRect(p, { width: root.clientWidth, height: root.clientHeight }, 'fill', p.focus);
    Object.assign(slot.frame.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.width}px`, height: `${r.height}px` });
    return r;
  }

  // Points a slot at a photo (or at nothing); the image shows only once decoded, the thumbhash until then.
  function assign(slot: Slot, index: number | null, adopted?: HTMLImageElement | null): void {
    if (slot.img) dropImage(slot.img);
    slot.img = null;
    slot.index = index;
    slot.el.hidden = index === null;
    const rect = layout(slot);
    if (index === null || !rect) {
      slot.frame.style.backgroundImage = 'none';
      return;
    }
    const p = photo(index);
    slot.frame.style.backgroundImage = placeholder(p.thumbhash);
    const img = adopted ?? document.createElement('img');
    slot.img = img;
    slot.frame.append(img);
    if (adopted) return; // the static page's image, already loaded and shown
    img.alt = p.alt;
    img.className = 'pending';
    const w = pickSource(p.sources, rect.width, devicePixelRatio);
    const url = p.sources.find((s) => s.w === w)?.url;
    if (!url) return;
    img.src = url;
    img.decode().then(
      () => {
        if (slot.img === img) img.classList.remove('pending');
      },
      (e: unknown) => {
        if (slot.img === img) console.error(`viewer: could not decode ${url}`, e); // else cancelled on purpose
      },
    );
  }

  // Keeps slots already holding a wanted photo; reuses the rest in load order; empties what is left.
  function render(index: number, direction: 1 | -1): void {
    const wanted = loadOrder(index, direction, photos.length);
    const free = slots.filter((s) => s.index === null || !wanted.includes(s.index));
    for (const i of wanted) {
      if (slots.some((s) => s.index === i)) continue;
      const slot = free.shift();
      if (slot) assign(slot, i);
    }
    for (const s of free) if (s.index !== null) assign(s, null);
    for (const s of slots) s.el.inert = s.index !== index; // off-screen neighbours stay out of the a11y tree
    for (const s of slots) s.el.style.transform = `translate3d(${((s.index ?? index) - index) * 100}%, 0, 0)`;
  }

  function stop(): void {
    anim?.cancel();
    anim = null;
    track.classList.remove('animating');
  }

  function goTo(index: number, mode: 'animate' | 'jump'): void {
    if (index === current || index < 0 || index >= photos.length) return;
    const direction = index > current ? 1 : -1;
    const slide = mode === 'animate' && Math.abs(index - current) === 1;
    stop();
    current = index;
    render(index, direction);
    if (slide) {
      // Slots already sit at their new places: start the track one width back and slide it home.
      track.classList.add('animating');
      anim = track.animate(
        [{ transform: `translate3d(${direction * 100}%, 0, 0)` }, { transform: 'translate3d(0, 0, 0)' }],
        { duration: SLIDE_MS, easing: 'ease-out' },
      );
      anim.onfinish = stop;
    }
    const p = photo(index);
    renderPanels(root, p);
    document.title = `${p.title} - vancura.photos`;
    live.textContent = p.title;
    void navigate({ kind: 'photo', slug: p.slug });
  }

  function onKey(e: KeyboardEvent): void {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      // shortcut: a full load of /photos when not opened from the grid, until the client grid (Task 12) exists.
      if (isHistoryState(history.state) && history.state.openedFromGrid) void navigate({ kind: 'grid' });
      else location.assign('/photos');
      return;
    }
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    const { prev, next } = neighbours(current, photos.length);
    const target = e.key === 'ArrowRight' ? next : prev;
    if (target === null) return;
    goTo(target, navMode({ animating: anim !== null, repeat: e.repeat, reducedMotion: reducedMotion.matches }));
  }

  // shortcut: re-lays out but does not re-pick the source size; fine until a viewport grows past the loaded width.
  const onResize = (): void => slots.forEach(layout);

  const [first] = slots;
  if (!first) throw new Error('viewer: no slots');
  root.prepend(track);
  root.append(live);
  assign(first, current, root.querySelector<HTMLImageElement>(':scope > img'));
  render(current, 1);
  addEventListener('keydown', onKey);
  addEventListener('resize', onResize);

  return {
    goTo,
    destroy() {
      removeEventListener('keydown', onKey);
      removeEventListener('resize', onResize);
      stop();
      for (const s of slots) assign(s, null);
      track.remove();
      live.remove();
    },
  };
}

let ready: Promise<{ handle: ViewerHandle; photos: ClientPhoto[] }> | undefined;

async function start(): Promise<{ handle: ViewerHandle; photos: ClientPhoto[] }> {
  // After load, so /photos.json never competes with the static image (LCP).
  if (document.readyState !== 'complete') await new Promise<void>((r) => addEventListener('load', () => r(), { once: true }));
  const root = document.querySelector<HTMLElement>('main[data-view=photo]');
  const slug = root?.dataset['slug'];
  if (!root || !slug) throw new Error('viewer: no photo markup on this page');
  const photos = await loadPhotos();
  return { handle: mountViewer(root, photos, slug), photos };
}

/** The router's photo mount: shows `slug`, taking over the static photo page on first use. */
export function showPhoto(slug: string): void {
  ready ??= start().catch((e: unknown) => {
    ready = undefined;
    throw e;
  });
  ready
    .then(({ handle, photos }) => {
      const index = photos.findIndex((p) => p.slug === slug);
      if (index < 0) return location.assign(urlFor({ kind: 'photo', slug }));
      handle.goTo(index, 'jump');
    })
    .catch((e: unknown) => console.error('viewer: staying on the static page', e));
}
