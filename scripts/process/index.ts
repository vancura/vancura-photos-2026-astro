import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { parse } from 'yaml';
import { ContentError, sitePaths } from '../../src/content/load';
import {
    type Manifest,
    type ManifestEntry,
    ManifestSchema,
    type PhotoMeta,
    PhotoMetaSchema,
} from '../../src/content/schema';
import { writeFileAtomic } from './atomic';
import { DEFAULT_IMAGE_ORIGIN, entryNames, IMAGE_ORIGIN, inputHash, renderKey, toEntry } from './manifest';
import { renderPool } from './pool';
import type { renderPhoto } from './render';
import { type PhotoSource, scanPhotos } from './scan';
import { ensureSidecar } from './sidecar';
import { assertUltrahdrHealthy } from './ultrahdr';
import { type ListableStore, r2Store } from './upload';

/** What one run works on. Tests pass their own folders, store and renderer. */
export type RunOptions = {
    photosDir: string;
    manifestPath: string;
    outDir: string;

    /** Where the images are uploaded; null uploads nothing and leaves the repo manifest alone (`--no-upload`). */
    store: ListableStore | null;

    render?: typeof renderPhoto;
};

/** The previous manifest, or an empty one if the file does not exist yet. A damaged one throws. */
async function readManifest(path: string): Promise<Manifest> {
    try {
        return ManifestSchema.parse(JSON.parse(await readFile(path, 'utf8')));
    } catch (e) {
        if (e instanceof Error && 'code' in e && e.code === 'ENOENT') {
            return { version: 1, photos: [] };
        }

        throw new ContentError(`${path}: cannot read manifest (${e instanceof Error ? e.message : String(e)})`, {
            cause: e,
        });
    }
}

/** A photo's photo.yaml, checked; an invalid one throws a ContentError naming the photo. */
async function readMeta(source: PhotoSource): Promise<PhotoMeta> {
    const file = join(source.dir, 'photo.yaml');

    try {
        return PhotoMetaSchema.parse(parse(await readFile(file, 'utf8')));
    } catch (e) {
        throw new ContentError(`${source.slug}: invalid ${file} (${e instanceof Error ? e.message : String(e)})`, {
            cause: e,
        });
    }
}

/** The error's message with the photo's name in front, unless it is there already. */
function withSlug(slug: string, e: unknown): string {
    const message = e instanceof Error ? e.message : String(e);

    return message.startsWith(`${slug}: `) ? message : `${slug}: ${message}`;
}

/**
 * The image pipeline, behind `pnpm run process`:
 *
 * 1. Find the photos and create any missing photo.yaml. A mistake in any of them stops the run before rendering.
 * 2. Keep every photo whose inputs have not changed (and whose files are still in the store); drafts are left out.
 * 3. Render the rest, several at once. If all succeed, write them into `outDir` and, with a store, upload them one by
 *    one.
 * 4. Write the new manifest last, so a run that fails halfway leaves the old one in place.
 */
export async function run(opts: RunOptions): Promise<void> {
    if (opts.store && IMAGE_ORIGIN !== DEFAULT_IMAGE_ORIGIN) {
        throw new Error(`IMAGE_ORIGIN is set to ${IMAGE_ORIGIN}: a non-default origin needs --no-upload`);
    }

    const { sources, errors } = await scanPhotos(opts.photosDir);

    if (errors.length) {
        throw new ContentError(`scan failed:\n${errors.join('\n')}`);
    }

    const prev = await readManifest(opts.manifestPath);
    const prevBySlug = new Map(prev.photos.map((e) => [e.slug, e]));

    // read every sidecar before any render or upload so a bad one stops the run early
    const work: { source: PhotoSource; meta: PhotoMeta }[] = [];

    for (const source of sources) {
        if ((await ensureSidecar(source)) === 'created') {
            console.log(`${source.slug}: created photo.yaml - fill in title and alt`);
        }

        work.push({ source, meta: await readMeta(source) });
    }

    if (opts.store) {
        const bare = work.find(({ meta }) => !meta.draft && !meta.alt.trim());

        if (bare) {
            throw new ContentError(`${bare.source.slug}: alt text is empty; fill it in photo.yaml before uploading`);
        }
    }

    const key = renderKey(await assertUltrahdrHealthy());
    const kept: ManifestEntry[] = [];
    const todo: { source: PhotoSource; meta: PhotoMeta; hash: string }[] = [];

    let inBucket: Set<string> | null = null; // listed once, only when an unchanged photo needs the check

    for (const { source, meta } of work) {
        if (meta.draft) {
            continue;
        }

        const hash = await inputHash(source, meta, key);
        const old = prevBySlug.get(source.slug);

        if (old?.inputHash === hash) {
            // a restored or reverted manifest can name files prune already deleted: render those again
            if (opts.store) {
                inBucket ??= new Set(await opts.store.list());
            }

            if (!inBucket || entryNames(old).every((n) => inBucket?.has(n))) {
                kept.push(old);
                continue;
            }

            console.log(`${source.slug}: files missing from R2, rendering again`);
        }

        todo.push({ source, meta, hash });
    }

    const fresh: ManifestEntry[] = [];

    // half the cores: 8 on the owner's 16-core Mac, where 4 were slower; no process starts before the first render
    const pool = renderPool(Math.ceil(availableParallelism() / 2));
    const render = opts.render ?? pool.render;

    if (todo.length) {
        console.log(`rendering ${todo.map(({ source }) => source.slug).join(', ')}`);
    }

    try {
        // shortcut: every rendered photo stays in memory until its upload (about 20 MB each), write them to disk first
        // if a full render of hundreds of photos runs out of it
        const failed: string[] = [];
        const renders = await Promise.all(
            todo.map(async ({ source, meta, hash }) => {
                try {
                    return [{ source, hash, rendered: await render(source, meta) }];
                } catch (e) {
                    failed.push(withSlug(source.slug, e));

                    return [];
                }
            }),
        );

        // before the first upload, and all at once, so one run shows every photo that needs fixing
        if (failed.length) {
            throw new Error(failed.sort().join('\n'));
        }

        for (const { source, hash, rendered } of renders.flat()) {
            try {
                const dir = join(opts.outDir, source.slug);

                await mkdir(dir, { recursive: true });

                for (const f of [
                    ...rendered.files,
                    ...(rendered.thumbs ?? []),
                    ...(rendered.feed ? [rendered.feed] : []),
                ]) {
                    await writeFile(join(dir, f.name), f.bytes);
                    await opts.store?.put(f.name, f.bytes);
                }

                fresh.push(toEntry(source.slug, rendered, hash, source.kind === 'hdr'));
                console.log(`${source.slug}: done`);
            } catch (e) {
                throw new Error(withSlug(source.slug, e), { cause: e });
            }
        }
    } finally {
        pool.close();
    }

    const next: Manifest = { version: 1, photos: [...kept, ...fresh].sort((a, b) => a.slug.localeCompare(b.slug)) };

    // without a store nothing is uploaded, so the repo manifest must not learn about these files
    const target = opts.store ? opts.manifestPath : join(opts.outDir, 'manifest.json');

    await mkdir(opts.outDir, { recursive: true });
    await writeFileAtomic(target, `${JSON.stringify(next, null, 2)}\n`);

    if (!opts.store) {
        console.log(`no upload: preview manifest written to ${target}, repo manifest untouched`);
    }

    // old files stay in R2 until `pnpm run deploy` has shipped the new manifest (scripts/process/prune.ts)
    console.log(`${fresh.length} rendered, ${kept.length} unchanged`);
}

/** Reads the command line options and starts the run. */
async function main(): Promise<void> {
    const { values } = parseArgs({
        options: {
            'no-upload': { type: 'boolean', default: false },
            photos: { type: 'string' },
            manifest: { type: 'string' },
            out: { type: 'string', default: '.out' },
        },
    });

    const paths = sitePaths();

    await run({
        photosDir: values.photos ?? paths.photosDir,
        manifestPath: values.manifest ?? paths.manifestPath,
        outDir: values.out,
        store: values['no-upload'] ? null : r2Store(process.env),
    });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    main().catch((e) => {
        console.error(e instanceof Error ? e.message : e);
        process.exit(1);
    });
}
