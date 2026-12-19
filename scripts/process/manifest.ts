import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { Manifest, ManifestEntry, PhotoMeta } from '../../src/content/schema';
import type { RenderedFile } from './render';
import type { PhotoSource } from './scan';

/** Bump to force a full re-render of every photo. */
export const PIPELINE_VERSION = 2; // 2: per-photo -L/-K/-k, 1/64 offsets, quality 90
export const DEFAULT_IMAGE_ORIGIN = 'https://img.vancura.photos/';

/** IMAGE_ORIGIN overrides the default for local previews only (index.ts refuses it together with an upload). */
export function resolveImageOrigin(env: Record<string, string | undefined>): string {
  const v = env['IMAGE_ORIGIN'];
  if (v === undefined) return DEFAULT_IMAGE_ORIGIN;
  let url: URL;
  try {
    url = new URL(v);
  } catch {
    throw new Error(`IMAGE_ORIGIN "${v}" is not a valid URL`);
  }
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || !v.endsWith('/')) {
    throw new Error(`IMAGE_ORIGIN "${v}" must be an http(s) URL ending in "/"`);
  }
  return v;
}

export const IMAGE_ORIGIN = resolveImageOrigin(process.env);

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
  [...e.sources.map((s) => s.url), e.og].map((u) => u.slice(u.lastIndexOf('/') + 1));

/** Every file name referenced in prev and not in next. */
export function staleNames(prev: Manifest, next: Manifest): string[] {
  const keep = new Set(next.photos.flatMap(entryNames));
  return prev.photos.flatMap(entryNames).filter((n) => !keep.has(n));
}
