import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { Manifest, ManifestEntry, PhotoMeta } from '../../src/content/schema';
import type { RenderedFile } from './render';
import type { PhotoSource } from './scan';

/** Bump to force a full re-render of every photo. */
export const PIPELINE_VERSION = 2; // 2: per-photo -L/-K/-k, 1/64 offsets, quality 90
/** Overridable (IMAGE_ORIGIN, with trailing slash) only for local previews; production uses the default. */
export const IMAGE_ORIGIN = process.env['IMAGE_ORIGIN'] ?? 'https://img.vancura.photos/';

export async function inputHash(source: PhotoSource, meta: PhotoMeta): Promise<string> {
  const h = createHash('sha256');
  for (const file of source.kind === 'hdr' ? [source.hdr, source.sdr] : [source.sdr]) h.update(await readFile(file));
  return h.update(JSON.stringify(meta.focus)).update(String(PIPELINE_VERSION)).digest('hex');
}

export function toEntry(
  slug: string,
  rendered: { files: RenderedFile[]; width: number; height: number; thumbhash: string },
  hash: string,
  hdr: boolean,
): ManifestEntry {
  const sources = rendered.files
    .flatMap((f) => (f.width === 'og' ? [] : [{ w: f.width, url: IMAGE_ORIGIN + f.name }]))
    .sort((a, b) => a.w - b.w);
  const og = rendered.files.find((f) => f.width === 'og');
  if (!og) throw new Error(`${slug}: rendering produced no OG image`);
  return {
    slug,
    width: rendered.width,
    height: rendered.height,
    hdr,
    thumbhash: rendered.thumbhash,
    sources,
    og: IMAGE_ORIGIN + og.name,
    inputHash: hash,
  };
}

export const entryNames = (e: ManifestEntry): string[] =>
  [...e.sources.map((s) => s.url), e.og].map((u) => u.slice(IMAGE_ORIGIN.length));

/** Every file name referenced in prev and not in next. */
export function staleNames(prev: Manifest, next: Manifest): string[] {
  const keep = new Set(next.photos.flatMap(entryNames));
  return prev.photos.flatMap(entryNames).filter((n) => !keep.has(n));
}
