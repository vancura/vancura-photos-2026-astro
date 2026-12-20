import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { ContentError, sitePaths } from '../../src/content/load';
import { ManifestSchema, type Manifest } from '../../src/content/schema';
import { entryNames } from './manifest';
import { r2Store, type ListableStore } from './upload';

/** Deletes every R2 object the committed manifest does not reference. Refuses an empty or unreadable manifest. */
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
  if (!manifest.photos.length)
    throw new ContentError(`${manifestPath}: manifest has no photos, refusing to prune everything`);
  const keep = new Set(manifest.photos.flatMap(entryNames));
  const stale = (await store.list()).filter((k) => !keep.has(k));
  for (const k of stale) console.log(`delete ${k}`);
  if (stale.length) await store.remove(stale);
  console.log(`${stale.length} unreferenced files removed, ${keep.size} kept`);
  return stale;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  prune(r2Store(process.env), sitePaths().manifestPath).catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
