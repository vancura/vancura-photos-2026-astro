import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { SLUG_RE } from '../../src/content/schema';

/**
 * A photo folder and its source files (full paths): an HDR photo has an SDR version next to it, an SDR photo has only
 * that.
 */
export type PhotoSource =
    | { slug: string; dir: string; kind: 'hdr'; hdr: string; sdr: string }
    | { slug: string; dir: string; kind: 'sdr'; sdr: string };

/**
 * Files that may sit in a photo folder without being a source: hidden files, XMP sidecars, photo.yaml, Finder icons.
 */
const ignored = (n: string) => n.startsWith('.') || n.endsWith('.xmp') || n === 'photo.yaml' || n === 'Icon\r';

/**
 * Finds every photo folder and works out its kind from the files in it. Problems are collected in `errors`, not thrown,
 * so one run reports them all.
 */
export async function scanPhotos(photosDir: string): Promise<{ sources: PhotoSource[]; errors: string[] }> {
    const sources: PhotoSource[] = [];
    const errors: string[] = [];

    const entries = (await readdir(photosDir, { withFileTypes: true })).filter(
        (e) => e.isDirectory() && !ignored(e.name),
    );

    for (const { name: slug } of entries.sort((a, b) => a.name.localeCompare(b.name))) {
        if (!SLUG_RE.test(slug)) {
            errors.push(`${slug}: folder name is not a valid slug (lowercase letters, digits, hyphens)`);

            continue;
        }

        const dir = join(photosDir, slug);
        const files = new Set((await readdir(dir)).filter((n) => !ignored(n)));
        const has = (n: string) => files.has(n);
        const key = [...files].sort().join(',');

        if (key === 'hdr.png,sdr.tif') {
            sources.push({ slug, dir, kind: 'hdr', hdr: join(dir, 'hdr.png'), sdr: join(dir, 'sdr.tif') });
        } else if (key === 'sdr.tif' || key === 'sdr.jpg') {
            sources.push({ slug, dir, kind: 'sdr', sdr: join(dir, has('sdr.tif') ? 'sdr.tif' : 'sdr.jpg') });
        } else {
            errors.push(
                `${slug}: expected hdr.png + sdr.tif, sdr.tif alone, or sdr.jpg alone; found ${key || 'no source files'}`,
            );
        }
    }

    return { sources, errors };
}
