import type { ClientPhoto } from '../../lib/client-photo';
import { navigate } from '../app';
import { urlFor } from '../router';
import { pickSource } from '../viewer/geometry';
import { placeholder } from '../viewer/viewer';
import { nextIndex } from './keys';
import type { ArrowKey } from './keys';
import { layoutGrid } from './layout';
import type { Box } from './layout';
import './grid.css';

export type GridHandle = { focus(slug: string): void; destroy(): void };

const ARROWS: readonly string[] = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'] satisfies ArrowKey[];
const isArrow = (key: string): key is ArrowKey => ARROWS.includes(key);

/** Replaces the static flex grid in `root` with justified, absolutely positioned tiles. */
export function mountGrid(root: HTMLElement, photos: ClientPhoto[], focusSlug?: string): GridHandle {
  const tiles = photos.map((p) => {
    const a = document.createElement('a');
    a.href = urlFor({ kind: 'photo', slug: p.slug });
    a.dataset['slug'] = p.slug;
    a.tabIndex = -1;
    a.style.backgroundImage = placeholder(p.thumbhash);
    const img = document.createElement('img');
    img.loading = 'lazy'; // before src, or the first request is eager
    img.alt = p.alt;
    img.draggable = false;
    a.append(img);
    return a;
  });
  let boxes: Box[] = [];
  let width = -1;
  let frame = 0;

  function layout(): void {
    frame = 0;
    if (root.clientWidth === width) return; // our own height change also lands here
    width = root.clientWidth;
    const result = layoutGrid(photos.map((p) => p.width / p.height), width, innerWidth);
    boxes = result.boxes;
    root.style.height = `${result.height}px`;
    boxes.forEach((b, i) => {
      const a = tiles[i];
      const p = photos[i];
      if (!a || !p) return;
      Object.assign(a.style, { top: `${b.top}px`, left: `${b.left}px`, width: `${b.width}px`, height: `${b.height}px` });
      const img = a.firstElementChild;
      // shortcut: picks the size once; a later, much larger tile stays soft until reload. Fine at 240 px rows.
      if (img instanceof HTMLImageElement && !img.src) {
        const w = pickSource(p.sources, b.width, devicePixelRatio);
        const url = p.sources.find((s) => s.w === w)?.url;
        if (url) img.src = url;
      }
    });
  }

  // Also catches a scrollbar appearing once the tiles make the page scroll.
  const observer = new ResizeObserver(() => {
    frame ||= requestAnimationFrame(layout);
  });

  const tileOf = (t: EventTarget | null): HTMLAnchorElement | undefined => tiles.find((a) => a === t);

  // Roving tabindex: whichever tile gets focus (keys, click, script) becomes the one in the tab order.
  function onFocusIn(e: FocusEvent): void {
    const a = tileOf(e.target);
    if (!a) return;
    for (const t of tiles) t.tabIndex = t === a ? 0 : -1;
  }

  function onKey(e: KeyboardEvent): void {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || !isArrow(e.key)) return;
    const a = tileOf(e.target);
    if (!a) return;
    e.preventDefault();
    tiles[nextIndex(boxes, tiles.indexOf(a), e.key)]?.focus();
  }

  // Enter on a focused tile arrives here as a click too. Modified clicks keep the browser's new-tab behaviour.
  function onClick(e: MouseEvent): void {
    const slug = e.target instanceof Element ? e.target.closest<HTMLElement>('a[data-slug]')?.dataset['slug'] : undefined;
    if (!slug || e.button !== 0 || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    void navigate({ kind: 'photo', slug }, { transition: true });
  }

  function focus(slug: string): void {
    tiles.find((a) => a.dataset['slug'] === slug)?.focus(); // scrolls only when the tile is out of view
  }

  root.replaceChildren(...tiles);
  root.dataset['layout'] = 'justified';
  const start = tiles.find((a) => a.dataset['slug'] === focusSlug) ?? tiles[0];
  if (start) start.tabIndex = 0;
  layout();
  observer.observe(root);
  root.addEventListener('focusin', onFocusIn);
  root.addEventListener('keydown', onKey);
  root.addEventListener('click', onClick);
  if (focusSlug) focus(focusSlug);

  return {
    focus,
    destroy() {
      observer.disconnect();
      cancelAnimationFrame(frame);
      root.removeEventListener('focusin', onFocusIn);
      root.removeEventListener('keydown', onKey);
      root.removeEventListener('click', onClick);
      root.replaceChildren();
      root.style.height = '';
      delete root.dataset['layout'];
    },
  };
}
