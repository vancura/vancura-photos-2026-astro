import { loadSite, sitePaths, type Photo } from '../content/load';
import { thumbHashToDataURL } from 'thumbhash';

export const ORIGIN = 'https://vancura.photos';

export async function loadPhotos(): Promise<Photo[]> {
  return (await loadSite(sitePaths())).photos;
}

export const srcset = (sources: { w: number; url: string }[]) => sources.map((s) => `${s.url} ${s.w}w`).join(', ');

export const placeholderUrl = (b64: string) => thumbHashToDataURL(Uint8Array.from(Buffer.from(b64, 'base64')));

/** The largest source not above `w`, else the smallest one. */
export function pickSource(sources: { w: number; url: string }[], w: number) {
  const sorted = [...sources].sort((a, b) => a.w - b.w);
  return sorted.filter((s) => s.w <= w).at(-1) ?? sorted[0];
}
