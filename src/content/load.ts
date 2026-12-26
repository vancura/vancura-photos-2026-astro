import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parse } from 'yaml';
import type { ZodType } from 'zod';
import {
    type Album,
    AlbumsSchema,
    type ManifestEntry,
    ManifestSchema,
    type PhotoMeta,
    PhotoMetaSchema,
    SLUG_RE,
} from './schema';

/** A published photo: what the owner wrote (photo.yaml) merged with what the pipeline produced (manifest.json). */
export type Photo = Omit<PhotoMeta, 'draft'> & ManifestEntry;

/** Something is wrong with the content (a photo folder, photo.yaml, manifest.json, albums.yaml), not with the code. */
export class ContentError extends Error {
    override name = 'ContentError';
}

/** Where the content lives on disk. */
export interface SitePaths {
    photosDir: string;
    manifestPath: string;
    albumsPath: string;
}

/** The content paths in the repo root, or under SITE_CONTENT_DIR when set (the e2e tests point it at fixtures). */
export function sitePaths(): SitePaths {
    const root = process.env['SITE_CONTENT_DIR'] ?? process.cwd(); // not import.meta.url: bundled into dist/ by astro build

    return {
        photosDir: join(root, 'photos'),
        manifestPath: join(root, 'manifest.json'),
        albumsPath: join(root, 'albums.yaml'),
    };
}

/**
 * Reads a file, parses it with `parseText` and checks it against `schema`; any failure is a ContentError naming the
 * file.
 */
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

/**
 * Loads and cross-checks all content, so a mistake stops the build instead of reaching the site.
 *
 * Drafts are left out. The rest come back newest first (same day: by slug), those without a date last. Throws a
 * ContentError for an invalid folder name or file, a published photo without alt text or without a manifest entry, and
 * an album that names a draft or a missing photo.
 */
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

        const { draft, ...meta } = await readParsed(join(paths.photosDir, slug, 'photo.yaml'), PhotoMetaSchema, parse);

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

    photos.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? '') || a.slug.localeCompare(b.slug));

    return { photos, albums };
}
