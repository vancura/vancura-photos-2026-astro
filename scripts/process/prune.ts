import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { ContentError, sitePaths } from '../../src/content/load';
import { ManifestSchema, type Manifest } from '../../src/content/schema';
import { entryNames } from './manifest';
import { r2Store, type ListableStore } from './upload';

/** Deletes every R2 object the manifest.json in the working tree does not reference. Refuses an empty or unreadable manifest. */
export async function prune(store: ListableStore, manifestPath: string): Promise<string[]> {
    let manifest: Manifest;

    try {
        manifest = ManifestSchema.parse(JSON.parse(await readFile(manifestPath, 'utf8')));
    } catch (e) {
        throw new ContentError(
            `${manifestPath}: cannot read manifest, refusing to prune (${e instanceof Error ? e.message : String(e)})`,
            { cause: e },
        );
    }

    if (!manifest.photos.length) {
        throw new ContentError(`${manifestPath}: manifest has no photos, refusing to prune everything`);
    }

    const keep = new Set(manifest.photos.flatMap(entryNames));
    const stale = (await store.list()).filter((k) => !keep.has(k));

    for (const k of stale) {
        console.log(`delete ${k}`);
    }

    if (stale.length) {
        await store.remove(stale);
    }

    console.log(`${stale.length} unreferenced files removed, ${keep.size} kept`);

    return stale;
}

/** The deploy must see the real repo: these variables point the build or the manifest at test content. */
export function assertRealSite(env: NodeJS.ProcessEnv): void {
    const set = ['SITE_CONTENT_DIR', 'SITE_OUT_DIR'].filter((k) => env[k] !== undefined);

    if (set.length) {
        throw new ContentError(
            `${set.join(' and ')} set in the shell, refusing to deploy or prune test content. Unset it.`,
        );
    }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    // `--check-env` is the first deploy step: stop before astro build, not after wrangler deploy.
    try {
        assertRealSite(process.env);
    } catch (e) {
        console.error(e instanceof Error ? e.message : e);
        process.exit(1);
    }

    if (process.argv.includes('--check-env')) {
        process.exit(0);
    }

    prune(r2Store(process.env), sitePaths().manifestPath).catch((e) => {
        console.error(e instanceof Error ? e.message : e);
        process.exit(1);
    });
}
