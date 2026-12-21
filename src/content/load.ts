import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parse } from 'yaml';
import type { ZodType } from 'zod';
import {
  AlbumsSchema,
  ManifestSchema,
  PhotoMetaSchema,
  SLUG_RE,
  type Album,
  type ManifestEntry,
  type PhotoMeta,
} from './schema';

export type Photo = Omit<PhotoMeta, 'draft'> & ManifestEntry;

export class ContentError extends Error {
  override name = 'ContentError';
}

export interface SitePaths {
  photosDir: string;
  manifestPath: string;
  albumsPath: string;
}

export function sitePaths(): SitePaths {
  const root = process.env['SITE_CONTENT_DIR'] ?? process.cwd(); // not import.meta.url: bundled into dist/ by astro build

  return {
    photosDir: join(root, 'photos'),
    manifestPath: join(root, 'manifest.json'),
    albumsPath: join(root, 'albums.yaml'),
  };
}

async function readParsed<T>(file: string, schema: ZodType<T>, parseText: (text: string) => unknown): Promise<T> {
  let data: unknown;

  try {
    data = parseText(await readFile(file, 'utf8'));
  } catch (e) {
    throw new ContentError(`${file}: cannot read or parse (${e instanceof Error ? e.message : String(e)})`, {
      cause: e,
    });
  }
  const result = schema.safeParse(data);

  if (!result.success) {
    throw new ContentError(`${file}: ${result.error.message}`);
  }

  return result.data;
}

export async function loadSite(paths: SitePaths): Promise<{ photos: Photo[]; albums: Album[] }> {
  const manifest = await readParsed(paths.manifestPath, ManifestSchema, (t) => JSON.parse(t));
  const albums = await readParsed(paths.albumsPath, AlbumsSchema, (t) => parse(t) ?? []);
  const entries = new Map(manifest.photos.map((e) => [e.slug, e]));

  let dirents;

  try {
    dirents = await readdir(paths.photosDir, { withFileTypes: true });
  } catch (e) {
    throw new ContentError(`${paths.photosDir}: cannot read photos directory`, { cause: e });
  }

  const dirs = dirents.filter((d) => d.isDirectory());
  const photos: Photo[] = [];
  const draftSlugs = new Set<string>();

  for (const dir of dirs) {
    const slug = dir.name;

    if (!SLUG_RE.test(slug)) {
      throw new ContentError(`photos/${slug}: folder name must match ${SLUG_RE}`);
    }

    const { draft, ...meta } = await readParsed(join(paths.photosDir, slug, 'photo.yaml'), PhotoMetaSchema, (t) =>
      parse(t),
    );

    if (draft) {
      draftSlugs.add(slug);

      continue;
    }

    if (meta.alt.trim() === '') {
      throw new ContentError(`photos/${slug}: alt text is required`);
    }

    const entry = entries.get(slug);

    if (!entry) {
      throw new ContentError(`photos/${slug}: not in manifest.json, run the image pipeline`);
    }

    photos.push({ ...meta, ...entry });
  }

  const known = new Set(photos.map((p) => p.slug));

  for (const album of albums) {
    for (const ref of [album.cover, ...album.photos]) {
      if (!known.has(ref)) {
        const why = draftSlugs.has(ref) ? 'is a draft' : 'does not exist';

        throw new ContentError(`albums.yaml: album "${album.slug}" references "${ref}" which ${why}`);
      }
    }
  }

  photos.sort((a, b) => b.date.localeCompare(a.date) || a.slug.localeCompare(b.slug));

  return { photos, albums };
}
